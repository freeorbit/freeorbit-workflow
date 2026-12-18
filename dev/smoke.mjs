#!/usr/bin/env node
// A new project's first hour on this computer, end to end, with the kit from
// this checkout: init, the docs check and the doctor, the branch hooks, the
// tracks, a question sheet, the web driver against a small page, and wf try. CI runs
// it on Linux, macOS, and Windows, so a green run means a team member's machine works.
//
//   node dev/smoke.mjs             every step, each reported; fails if any breaks
//   WF_SMOKE_RUNNER=process node dev/smoke.mjs   the web driver without systemd, as on macOS
//
// It uses only synthetic names and example.com addresses, in a throwaway folder.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WF = join(KIT, "bin", "wf.mjs");
// One folder for the whole run, the temp of everything it starts, so a run that passes leaves nothing there. wf app's own
// state folder, <temp>/wfsmoke-agent on Linux and macOS, keeps its fixed name, and an app systemd starts uses /tmp.
const space = mkdtempSync(join(tmpdir(), "wf-smoke-"));
for (const name of ["TMPDIR", "TEMP", "TMP"]) process.env[name] = space;
const root = mkdtempSync(join(space, "wf smoke "));
// An empty Claude Code config folder, so the doctor reads no plugins this machine happens to have.
const claudeHome = mkdtempSync(join(space, "claude-"));
let failed = 0;

// A command that hangs fails its step, so the run says which, rather than the CI job timing out.
const STEP_MS = 180_000;

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: root, encoding: "utf8", timeout: STEP_MS, env: { ...process.env, WF_ASK_NO_SERVER: "1", WF_STATE_DIR: join(claudeHome, "wf-state"), CLAUDE_CONFIG_DIR: claudeHome, GIT_AUTHOR_NAME: "Smoke", GIT_AUTHOR_EMAIL: "smoke@example.com", GIT_COMMITTER_NAME: "Smoke", GIT_COMMITTER_EMAIL: "smoke@example.com" }, ...opts });
}
const wf = (...args) => run(process.execPath, [WF, ...args]);

async function step(name, fn) {
  try {
    const note = await fn();
    console.log(`ok   ${name}${note ? `: ${note}` : ""}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error.message}`);
  }
}
const expect = (result, what) => {
  if (result.error?.code === "ETIMEDOUT") throw new Error(`${what} took over ${STEP_MS / 1000} s\n${(result.stdout ?? "") + (result.stderr ?? "")}`.trim());
  if (result.status !== 0) throw new Error(`${what} exited ${result.status}\n${(result.stdout ?? "") + (result.stderr ?? "")}`.trim());
  return result;
};
const has = (name) => spawnSync("sh", ["-c", `command -v ${name}`]).status === 0;

await step("git and the project folder", () => {
  expect(run("git", ["init", "-q", "-b", "main"]), "git init");
  // The hooks run the kit from the project's own install, as a package manager would link it.
  const bin = join(root, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  if (process.platform === "win32") {
    // On Windows npm writes shims, not a link: wf for sh, and wf.cmd for npx and cmd.exe. Without them, npx wf would
    // look for a package named wf on the registry, which is another project's.
    const slashed = (path) => path.replaceAll("\\", "/");
    writeFileSync(join(bin, "wf"), `#!/bin/sh\nexec "${slashed(process.execPath)}" "${slashed(WF)}" "$@"\n`);
    writeFileSync(join(bin, "wf.cmd"), `@"${process.execPath}" "${WF}" %*\r\n`);
  } else symlinkSync(WF, join(bin, "wf"));
  return root;
});

await step("wf init", () => {
  writeFileSync(
    join(root, "answers.json"),
    JSON.stringify({
      project: "Smoke",
      team: "team",
      people: [
        { name: "Ana Owner", handle: "ana-owner", email: "ana@example.com", roles: ["owner", "designer", "developer", "reviewer"] },
        { name: "Fen Front", handle: "fen-front", email: "fen@example.com", roles: ["developer:frontend"] },
      ],
      areas: [{ id: "app", prefix: "APP", docs: "docs/app" }],
      plugins: ["core", "review", "design", "stack-web"],
      kit: { tag: "v0.0.0" },
      config: { design: { source: "png" }, ai: { tools: ["claude"] } },
    }),
  );
  expect(wf("init", "answers.json"), "wf init");
});

await step("wf doc:check", () => expect(wf("doc:check"), "doc:check").stdout.trim().split("\n").at(-1));

await step("wf doctor runs", () => {
  const out = wf("doctor").stdout;
  // The kit is not installed from a tag here, and there is no GitHub remote; the rest must pass.
  const unexpected = out.split("\n").filter((line) => line.startsWith("FAIL") && !/installed kit|GitHub|required tools/.test(line));
  if (unexpected.length) throw new Error(unexpected.join("; "));
  return `${out.split("\n").filter((line) => line.startsWith("OK")).length} OK`;
});

await step("the hooks refuse a commit on main and let one through on a branch", () => {
  run("git", ["add", "-A"]);
  const onMain = run("git", ["commit", "-qm", "start"]);
  if (onMain.status === 0) throw new Error("a commit on main went through");
  if (!/Branch rules/.test(onMain.stderr)) throw new Error(`the refusal did not come from the hooks: ${onMain.stderr}`);
  expect(run("git", ["switch", "-q", "-c", "workflow/smoke"]), "git switch");
  expect(run("git", ["commit", "-qm", "workflow: set up"]), "commit on a branch");
});

await step("wf ready and wf done for the quick track", () => {
  expect(wf("ready", "quick"), "wf ready quick");
  const done = wf("done", "quick");
  if (done.error) throw new Error(`wf done quick: ${done.error.message}\n${done.stdout ?? ""}`);
  // No base branch exists to compare with in a fresh clone, so the paths check may fail; nothing else may.
  const bad = done.stdout.split("\n").filter((line) => line.startsWith("FAIL") && !/merge base/.test(line));
  if (bad.length) throw new Error(bad.join("; "));
});

await step("wf tools", () => wf("tools").stdout.trim().split("\n").at(-1));

await step("a question sheet", () => {
  if (!has("magick")) return "skipped: no ImageMagick";
  expect(run("magick", ["-size", "640x400", "xc:#e8eef3", "in.png"]), "magick");
  writeFileSync(join(root, "spec.json"), JSON.stringify({ out: ".cache/view/smoke/sheet.png", pictures: [{ label: "A", name: "a picture", image: "in.png", boxes: [{ n: 1, kind: "look", rect: [20, 20, 200, 80] }] }] }));
  const out = expect(wf("design", "annotate", "spec.json"), "annotate").stdout;
  if (!/127\.0\.0\.1:8765\/[a-z0-9-]+\/smoke\/sheet\.html/.test(out)) throw new Error(`no sheet address in: ${out}`);
});

await step("the web driver against a small page", async () => {
  const site = join(root, "site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>Sign in</h1><button onclick="this.textContent=\'Signed in\'">Sign in now</button></body></html>');
  // The page's server is Node, which every machine running the kit has, named as a project names its own: by a bare name, found on the PATH.
  writeFileSync(join(site, "server.mjs"), 'import { readFileSync } from "node:fs";\nimport { createServer } from "node:http";\ncreateServer((req, res) => res.writeHead(200, { "content-type": "text/html" }).end(readFileSync("index.html"))).listen(8799, "127.0.0.1");\n');
  const config = JSON.parse(readFileSync(join(root, ".workflow/config.json"), "utf8"));
  // GitHub's Ubuntu runners forbid Chromium's sandbox; a person's machine keeps it.
  const sandbox = !(process.env.CI && process.platform === "linux");
  config.app = { kind: "web", name: "wfsmoke", runner: process.env.WF_SMOKE_RUNNER || "auto", web: { sandbox, url: "http://127.0.0.1:8799/", servers: [{ name: "site", cwd: "site", command: ["node", "server.mjs"], url: "http://127.0.0.1:8799/" }] } };
  writeFileSync(join(root, ".workflow/config.json"), `${JSON.stringify(config, null, 2)}\n`);
  try {
    expect(wf("app", "start", "--fresh"), "wf app start");
    // A shot is a .png in .cache/e2e or the state folder (SEC-079); the root's path holds a space, so it is relative.
    mkdirSync(join(root, ".cache", "e2e"), { recursive: true });
    const steps = expect(wf("app", "run", 'click "Sign in now"', 'expect "Signed in"', "shot .cache/e2e/shot.png", "size mobile", "eval innerWidth"), "wf app run").stdout;
    if (!/innerWidth: 390/.test(steps)) throw new Error(`the mobile size did not hold:\n${steps}`);
    if (!existsSync(join(root, ".cache", "e2e", "shot.png"))) throw new Error(`the shot was not saved:\n${steps}`);
    return wf("app", "status").stdout.split("\n").find((line) => line.includes("memory"));
  } finally {
    wf("app", "stop");
  }
});

await step("wf try lists the project's scenarios and plans one", () => {
  writeFileSync(
    join(root, "hooks.mjs"),
    [
      'export const scenarios = () => [{ id: "signed-out", about: "the sign-in page", group: "Sign in" }];',
      "export const prepare = () => ({});",
      'export const plan = (scenario) => [`seed ${scenario.id}`];',
    ].join("\n"),
  );
  const config = JSON.parse(readFileSync(join(root, ".workflow/config.json"), "utf8"));
  config.app.hooks = "hooks.mjs";
  config.app.try = { home: join(root, "try") };
  writeFileSync(join(root, ".workflow/config.json"), `${JSON.stringify(config, null, 2)}\n`);
  const list = expect(wf("try"), "wf try").stdout;
  if (!/Sign in[\s\S]*signed-out\s+the sign-in page/.test(list)) throw new Error(`no scenario listed:\n${list}`);
  const dry = expect(wf("try", "signed-out", "--dry-run"), "wf try --dry-run").stdout;
  if (!/seed signed-out/.test(dry) || !/user-data-dir=.*signed-out/.test(dry)) throw new Error(`no plan:\n${dry}`);
});

// Chromium's helpers can still be writing as they exit, so the removal waits them out, and one that still fails is said.
if (!failed) {
  try {
    rmSync(space, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.log(`The run's folder ${space} could not be removed (${error.code ?? error.message}); remove it by hand.`);
  }
}
console.log(failed ? `${failed} steps failed; the project is in ${root}` : "The smoke run passed.");
process.exit(failed ? 1 : 0);
