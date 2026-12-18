import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const GUARD = fileURLToPath(new URL("../guard.mjs", import.meta.url));

// Loaded before the guard, it makes every function of node:fs, its promises, and node:child_process throw, so any file
// read, stat, listing, or process start fails the hook with the name of what it touched. Node's module loader, which
// resolves the guard's imports with fs.realpathSync, still gets the real one.
const TRAP = `
import fs from "node:fs";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
let loading = 0;
const wrap = (real, label) => {
  const wrapped = function (...args) {
    // The caller is the frame after this one. A call straight from the loader passes, with what node:fs calls for it.
    const caller = new Error().stack.split("\\n")[2] ?? "";
    if (!loading && !caller.includes("node:internal/modules/")) throw new Error(\`it touched \${label}\`);
    loading += 1;
    try {
      return real.apply(this, args);
    } finally {
      loading -= 1;
    }
  };
  // realpathSync.native, which the guard uses, is a function on the function.
  for (const key of Object.keys(real)) if (typeof real[key] === "function") wrapped[key] = wrap(real[key], \`\${label}.\${key}\`);
  return wrapped;
};
const trap = (mod, label) => {
  for (const key of Object.keys(mod)) if (typeof mod[key] === "function" && !/^[A-Z]/.test(key)) mod[key] = wrap(mod[key], \`\${label}.\${key}\`);
};
trap(fs, "fs");
trap(fs.promises, "fs.promises");
trap(childProcess, "child_process");
syncBuiltinESMExports();
`;

/**
 * The hook's hot path (docs/performance/hot-paths.md): Claude Code starts it for every matching tool call in every session,
 * and most calls are not a guarded agent's. Those it lets through from stdin alone, before any file is read.
 */
test("an unguarded call is decided from stdin alone: no file read, listed, or stat'd, and no process started", (t) => {
  const root = mkdtempSync(join(tmpdir(), "wf-guard-unguarded-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow", "config.json"), "{}\n");
  const trap = join(root, "trap.mjs");
  writeFileSync(trap, TRAP);
  const run = (input) =>
    spawnSync(process.execPath, ["--import", pathToFileURL(trap).href, GUARD], {
      input: JSON.stringify({ cwd: root, tool_name: "Read", tool_input: { file_path: join(root, "src", "a.mjs") }, ...input }),
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
  for (const input of [{}, { agent_type: "Explore" }, { agent_type: "wf:general-purpose" }, { tool_name: "Grep", tool_input: { pattern: "x", path: root } }]) {
    const passed = run(input);
    assert.equal(passed.stderr, "", JSON.stringify(input));
    assert.equal(passed.status, 0, JSON.stringify(input));
    assert.equal(passed.stdout, "", JSON.stringify(input));
  }
  // The trap works: a guarded agent's call reads the config, so it fails on the first file it touches.
  const guarded = run({ agent_type: "wf:code-reviewer" });
  assert.equal(guarded.status, 2);
  assert.match(guarded.stderr, /it touched fs\.\w+/);
});
