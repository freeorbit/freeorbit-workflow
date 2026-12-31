import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import path from "node:path";

import { agentName, decide, e2eCommand, inside, isSecret, rootOf } from "../guard.mjs";

const ROOT = "/p";
const CONFIG = {
  areas: [{ id: "uplink", prefix: "GM", docs: "docs/plugins/uplink" }],
  e2e: { reads: ["docs/app/app-testing.md"] },
  testdata: { reads: ["docs/app/personas.md"] },
};
const call = (agent, tool, input) => decide({ agent_type: agent, tool_name: tool, tool_input: input }, ROOT, CONFIG);

test("the main session and unguarded agents pass, and a plugin prefix is dropped", () => {
  assert.equal(decide({ tool_name: "Read", tool_input: { file_path: "/p/src/a.rs" } }, ROOT, CONFIG), null);
  assert.equal(call("Explore", "Read", { file_path: "/p/src/a.rs" }), null);
  assert.equal(agentName({ agent_type: "e2e:e2e-tester" }), "e2e-tester");
  assert.equal(decide({ agent_type: "e2e-tester", tool_name: "Read", tool_input: { file_path: "/p/src/a.rs" } }, ROOT, { ...CONFIG, hooks: { blindness: false } }), null);
});

test("the e2e tester reads its area's docs, the docs the config names, and the app's files, nothing else", () => {
  for (const path of ["docs/plugins/uplink/user-stories.md", "docs/plugins/uplink/test-data/core.md", "docs/app/app-testing.md", ".cache/e2e/run/out.csv"]) {
    assert.equal(call("e2e:e2e-tester", "Read", { file_path: `/p/${path}` }), null, path);
  }
  for (const path of ["apps/desktop/src/main.tsx", "docs/plugins/uplink/architecture.md", "docs/log/review-findings.md", "/etc/passwd", ".env"]) {
    assert.match(call("e2e:e2e-tester", "Read", { file_path: path }), /blind \(W-08\)/, path);
  }
  assert.equal(call("e2e:e2e-tester", "Grep", { pattern: "### D1", path: "/p/docs/plugins/uplink/test-data" }), null);
  assert.match(call("e2e:e2e-tester", "Grep", { pattern: "invoke" }), /search only in/);
  assert.match(call("e2e:e2e-tester", "Edit", { file_path: "/p/docs/plugins/uplink/user-stories.md" }), /never edits/);
});

test("the e2e tester runs only the app driver, the config, and looks at the app's files", () => {
  for (const command of ["npx wf config", "npx wf app start --fresh --scenario gmail-fresh --size 800x560", `npx wf app run 'click "I added it"' 'expect Done'`, "ls -la .cache/e2e/run", "head .cache/e2e/run/requests.csv"]) {
    assert.equal(e2eCommand(command, ROOT), null, command);
  }
  for (const command of ["npx wf app db app", "npx wf app logs", "npx wf app start --real", "cat src/main.rs", "npx wf app text; cat src/main.rs", "ls src", "npx wf app run \"eval $(cat x)\"", "npx wf app run eval $(cat x)", "npx wf app text > out.txt", "npx wf app text; cat x", "npx wf app text 'a'; cat x", "npx wf app text 'a\nb'"]) {
    assert.notEqual(e2eCommand(command, ROOT), null, command);
  }
  // Inside single quotes the shell reads nothing, so an app step's JavaScript may hold =>, <, |, or ;, as the e2e skill's clock step does.
  for (const command of [`npx wf app eval 'fetch("/api/dev/clock", { method: "POST", body: JSON.stringify({ seconds: 86400 }) }).then((r) => r.json())'`, "npx wf app eval 'a < b && c | d; e'", `npx wf app run "click > Next"`]) {
    assert.equal(e2eCommand(command, ROOT), null, command);
  }
  assert.match(call("e2e-tester", "WebFetch", { url: "https://example.com" }), /fetches nothing/);
  assert.match(call("e2e-tester", "WebSearch", { query: "freeorbit source" }), /searches nothing/);
  assert.equal(e2eCommand("ls .cache/e2e", ROOT), null);
  assert.equal(call("e2e-tester", "Glob", { pattern: "*.csv", path: "/p/.cache/e2e/run" }), null);
  assert.equal(call("e2e-tester", "Bash", { command: `grep -n "### D15." docs/plugins/uplink/test-data` }), null);
  assert.equal(call("e2e-tester", "Bash", { command: "grep -rn invoke /p/docs/plugins/uplink/test-data/core.md" }), null);
  assert.match(call("e2e-tester", "Bash", { command: "grep -rn invoke apps" }), /grep may search only/);
  assert.match(call("e2e-tester", "Bash", { command: "grep -rn invoke" }), /needs a pattern and a path/);
  assert.match(call("e2e-tester", "Bash", { command: "grep -rn invoke docs/plugins/uplink/test-data ../../etc" }), /grep may search only/);
});

test("the tester's commands cannot reach past their folders through expansion, flags, or quoting (SEC-077, SEC-078)", () => {
  const refused = [
    // SEC-077: the shell expands what the guard read as plain text.
    "head .cache/e2e/..$Z/..$Z/..$Z/..$Z/etc/passwd",
    "head .cache/e2e/${Z}x",
    "ls ~",
    "head .cache/e2e/*",
    "head .cache/e2e/{a,../../../etc/passwd}",
    "head .cache/e2e/?",
    // SEC-077: flags that take a file.
    "grep -f ~/.ssh/id_rsa .cache/e2e/x",
    "grep -f /etc/passwd .cache/e2e/x",
    "grep -rf /etc/passwd .cache/e2e/x",
    "grep --file=/etc/passwd x .cache/e2e/x",
    "grep --exclude-from=/etc/passwd x .cache/e2e",
    "wc --files0-from=/etc/passwd .cache/e2e/x",
    "file -f /etc/passwd",
    "file -m /etc/passwd .cache/e2e/x",
    "grep -R x .cache/e2e",
    // SEC-077: a secret's name inside the tester's own folders.
    "head .cache/e2e/.env",
    "grep x .cache/e2e/id_rsa",
    // SEC-078: quoting hides --real and the commands a user has not got.
    `npx wf app start "--real"`,
    `npx wf app start --re""al`,
    `npx wf app start --re\\al`,
    "npx wf app start '--real'",
    "npx wf app start --real=1",
    `npx wf app "db" x`,
    `npx wf app d''b x`,
    `npx wf app "logs"`,
    `npx wf app r\\eset`,
    `n"px" wf app db x`,
    // An unbalanced quote is not a command we can read.
    `npx wf app run 'click "Save"`,
    "head \\",
  ];
  for (const command of refused) assert.notEqual(e2eCommand(command, ROOT), null, command);
  const allowed = [
    `npx wf app run 'click "I added it"' 'expect Done'`,
    `npx wf app run "type \\"New address\\" me@example.com"`,
    "npx wf app start --fresh --scenario gmail-fresh",
    `grep -rn "### D15." docs/plugins/uplink/test-data`,
    `grep -n 'a.*b' .cache/e2e/run/out.csv`,
    "grep -inE 'x.y' .cache/e2e",
    "head -20 .cache/e2e/run/requests.csv",
    "wc -l .cache/e2e/run/requests.csv",
    "file -b .cache/e2e/run/a.png",
    "ls -la .cache/e2e/run",
    "ls '.cache/e2e/run one'",
  ];
  for (const command of allowed) assert.equal(e2eCommand(command, ROOT, [".cache/e2e", "docs/plugins/uplink/test-data"]), null, command);
});

test("the tester's paths are checked where they lead, and the designer's agents cannot search outside (SEC-082)", { skip: process.platform === "win32" && "Windows makes no symbolic link without the right to, and Git for Windows checks one out as a plain file" }, () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wf-guard-links-")));
  mkdirSync(join(root, ".cache/e2e/run"), { recursive: true });
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.rs"), "fn main() {}\n");
  writeFileSync(join(root, ".cache/e2e/run/out.csv"), "a\n");
  symlinkSync(join(root, "src/a.rs"), join(root, ".cache/e2e/run/link.csv"));
  symlinkSync("/etc", join(root, ".cache/e2e/etc"));
  const at = (agent, tool, input) => decide({ agent_type: agent, tool_name: tool, tool_input: input }, root, CONFIG);
  assert.equal(at("e2e-tester", "Read", { file_path: join(root, ".cache/e2e/run/out.csv") }), null);
  assert.match(at("e2e-tester", "Read", { file_path: join(root, ".cache/e2e/run/link.csv") }), /blind/);
  assert.match(at("e2e-tester", "Read", { file_path: join(root, ".cache/e2e/etc/passwd") }), /blind/);
  assert.equal(e2eCommand("head .cache/e2e/run/out.csv", root), null);
  assert.notEqual(e2eCommand("head .cache/e2e/run/link.csv", root), null);
  assert.notEqual(e2eCommand("head .cache/e2e/etc/passwd", root), null);
  assert.notEqual(e2eCommand("grep x .cache/e2e/etc", root), null);

  for (const pattern of ["../../../home/*/.ssh/*", "/etc/*", "a/../../x", "**/.env", ".env*", "*.pem", "{a,.env}"]) {
    assert.match(call("e2e-tester", "Glob", { pattern, path: "/p/.cache/e2e" }), /blind/, pattern);
  }
  assert.equal(call("e2e-tester", "Glob", { pattern: "**/*.csv", path: "/p/.cache/e2e" }), null);
  for (const glob of [".env*", "*.key", "**/id_rsa*", "*.{rs,pem}", "../x/*.csv", "/etc/*"]) {
    assert.match(call("code-reviewer", "Grep", { pattern: "BEGIN", glob, path: "/p" }), /blind/, glob);
  }
  for (const glob of ["*.rs", "*.{rs,toml}", "**/*.mjs", "*.rs *.toml", "*.rs,*.toml"]) assert.equal(call("code-reviewer", "Grep", { pattern: "unsafe", glob, path: "/p/crates" }), null, glob);
  // Claude Code's Grep passes each pattern a space or a comma outside braces separates as its own --glob, and ripgrep reads a backslash as an escape.
  for (const glob of ["*.rs .env", "*.rs,.env", "*.rs\t.env", "*.rs !x .npmrc", "\\.env", ".e\\nv", "*.rs\\"]) {
    assert.match(call("code-reviewer", "Grep", { pattern: "BEGIN", glob, path: "/p" }), /blind/, glob);
  }
  assert.match(at("e2e-tester", "Grep", { pattern: "x", path: join(root, ".cache/e2e/etc") }), /blind/);
});

test("the designer, the screen reader, and the reviewer each keep to their own", () => {
  assert.equal(call("testdata:test-data-designer", "Read", { file_path: "/p/.workflow/config.json" }), null);
  assert.equal(call("test-data-designer", "Read", { file_path: "/p/docs/app/personas.md" }), null);
  assert.match(call("test-data-designer", "Read", { file_path: "/p/tools/testdata/src/lib.rs" }), /not among/);
  assert.equal(call("test-data-designer", "Read", { file_path: "/p/docs/workflow/test-data-formats.md" }), null);
  assert.match(call("test-data-designer", "Read", { file_path: "/p/docs/workflow/test-data-process.md" }), /not among/);
  // A file it may read it may also search, such as the Risk lines in the stories; a folder only from its search list.
  assert.equal(call("test-data-designer", "Grep", { pattern: "^Risk:", path: "/p/docs/plugins/uplink/user-stories.md" }), null);
  assert.match(call("test-data-designer", "Grep", { pattern: "Risk", path: "/p/docs/plugins/uplink" }), /search only in/);
  assert.match(call("test-data-designer", "Grep", { pattern: "fn", path: "/p/tools/testdata/src/lib.rs" }), /search only in/);
  // A Glob that names its folder in the pattern searches that folder, or that one file.
  assert.equal(call("test-data-designer", "Glob", { pattern: "docs/plugins/uplink/test-data/**/*.md" }), null);
  assert.equal(call("test-data-designer", "Glob", { pattern: "docs/plugins/uplink/user-stories.md" }), null);
  assert.match(call("test-data-designer", "Glob", { pattern: "docs/plugins/uplink/**/*.md" }), /search only in/);
  assert.match(call("test-data-designer", "Glob", { pattern: "**/*.md" }), /search only in/);
  assert.match(call("test-data-designer", "Glob", { pattern: "tools/**/*.rs" }), /search only in/);
  assert.equal(call("test-data-designer", "WebFetch", { url: "https://www.rfc-editor.org/rfc/rfc5322" }), null);
  assert.match(call("test-data-designer", "Bash", { command: "ls" }), /runs no commands/);
  assert.equal(call("design:screen-reader", "Read", { file_path: "/p/.cache/screens/briefs/brief-1.md" }), null);
  assert.match(call("screen-reader", "Read", { file_path: "/p/docs/design/frames/app/home/home.html" }), /not among/);
  assert.equal(call("review:code-reviewer", "Read", { file_path: "/p/crates/core/src/lib.rs" }), null);
  assert.match(call("code-reviewer", "Read", { file_path: "/p/.env.local" }), /secret/);
  assert.match(call("code-reviewer", "Read", { file_path: "/p/.env.example" }), /secret/);
  assert.match(call("code-reviewer", "Grep", { pattern: ".", path: "/p/.env" }), /secret/);
  assert.match(call("code-reviewer", "Glob", { pattern: "*", path: "/p/keys/id_ed25519" }), /secret/);
  assert.match(call("code-reviewer", "Read", { file_path: "/p/certs/server.p12" }), /secret/);
  assert.equal(call("code-reviewer", "Grep", { pattern: "unsafe", path: "/p/crates" }), null);
  assert.match(call("code-reviewer", "WebSearch", { query: "RUSTSEC-2026-0387" }), /names its sources in allowed_domains/);
  assert.equal(call("code-reviewer", "WebSearch", { query: "RUSTSEC-2026-0387", allowed_domains: ["osv.dev", "rustsec.org"] }), null);
  assert.match(call("code-reviewer", "WebSearch", { query: "x", allowed_domains: ["osv.dev", "evil.example"] }), /evil\.example is not an advisory/);
  assert.equal(call("test-data-designer", "WebSearch", { query: "RFC 5322 local part" }), null, "a designer may search anywhere");
  assert.equal(call("code-reviewer", "WebFetch", { url: "https://osv.dev/vulnerability/RUSTSEC-2026-0387" }), null);
  assert.equal(call("code-reviewer", "WebFetch", { url: "https://api.github.com/advisories" }), null);
  assert.match(call("code-reviewer", "WebFetch", { url: "https://evil.example/x" }), /not an advisory/);
});

test("the reviewer never reads the product plan: stories, flows, frames, test-data specs, research", () => {
  const config = { ...CONFIG, stories: { files: ["docs/app/user-stories.md"] }, design: { frames: "design/frames", review: "design/review" } };
  const as = (tool, input) => decide({ agent_type: "review:code-reviewer", tool_name: tool, tool_input: input }, ROOT, config);
  for (const path of ["docs/app/user-stories.md", "docs/plugins/uplink/user-flows.md", "docs/plugins/uplink/test-data/core.md", "design/frames/app/home/home.html", "design/review/app/home/home.png", "docs/research/market.md"]) {
    assert.match(as("Read", { file_path: `/p/${path}` }), /product plan/, path);
    assert.match(as("Grep", { pattern: "x", path: `/p/${path}` }), /product plan/, path);
  }
  for (const path of ["crates/core/src/lib.rs", "docs/app/threat-model.md", "docs/workflow/code-standards.md"]) assert.equal(as("Read", { file_path: `/p/${path}` }), null, path);
  assert.equal(as("Glob", { pattern: "**/user-stories.md" }), null, "a list of names shows none of the plan's words");
  assert.match(as("Read", { file_path: "/p/docs/APP/User-Stories.md" }), /product plan/, "in any case");
});

test("a reviewer's search of a folder leaves the plan's files out, as it does a secret one", async () => {
  const { planUnder, secretsUnder } = await import("../guard.mjs");
  const files = ["src/a.rs", "docs/app/user-stories.md", "docs/app/hot-paths.md", "design/frames/app/x.html"];
  const notRead = ["docs/app/user-stories.md", "design/frames/**"];
  const list = (dir) => files.filter((f) => !dir || dir === "." || f.startsWith(`${dir}/`));
  assert.deepEqual(planUnder("/p", "", {}, notRead, list), ["docs/app/user-stories.md", "design/frames/app/x.html"]);
  assert.deepEqual(planUnder("/p", "", { glob: "*.rs" }, notRead, list), []);
  assert.deepEqual(planUnder("/p", "", { type: "rust" }, notRead, list), []);
  assert.deepEqual(planUnder("/p", "", { type: "md" }, notRead, list), ["docs/app/user-stories.md"]);
  assert.deepEqual(planUnder("/p", "", { type: "all" }, notRead, list), ["docs/app/user-stories.md", "design/frames/app/x.html"], "all reads every typed file");
  assert.deepEqual(planUnder("/p", "", { type: "rst" }, notRead, list), ["docs/app/user-stories.md", "design/frames/app/x.html"], "a type the guard does not know reads every file");
  assert.deepEqual(planUnder("/p", "", { type: "html" }, notRead, list), ["design/frames/app/x.html"]);
  assert.deepEqual(planUnder("/p", "docs/app", { glob: "*.md" }, notRead, list), ["docs/app/user-stories.md"]);
  // ripgrep reads a glob that starts with ! as "leave these out": it leaves in every other file.
  assert.deepEqual(planUnder("/p", "", { glob: "!*.rs" }, notRead, list), ["docs/app/user-stories.md", "design/frames/app/x.html"]);
  assert.deepEqual(planUnder("/p", "", { glob: "!*.{md,html}" }, notRead, list), []);
  assert.deepEqual(secretsUnder("/p", "", { glob: "!*.lock" }, () => ["src/a.rs", "credentials.json"]), ["credentials.json"]);
  assert.deepEqual(secretsUnder("/p", "", { glob: "!*.json" }, () => ["src/a.rs", "credentials.json"]), []);
  assert.deepEqual(planUnder("/p", "", {}, notRead, () => ["docs/app/User-Stories.md"]), ["docs/app/User-Stories.md"], "a case-blind volume opens it by any case");
});

test("as a hook it denies with a reason, passes others silently, and a crash exits non-zero for onFailure", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-guard-"));
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify(CONFIG));
  const run = (input) => spawnSync("node", ["features/guard/guard.mjs"], { input, encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  const denied = run(JSON.stringify({ agent_type: "e2e:e2e-tester", tool_name: "Read", tool_input: { file_path: join(root, "src/a.rs") } }));
  assert.equal(denied.status, 0);
  assert.equal(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision, "deny");
  const main = run(JSON.stringify({ tool_name: "Read", tool_input: { file_path: join(root, "src/a.rs") } }));
  assert.equal(main.status, 0);
  assert.equal(main.stdout, "");
  const crashed = run("not json");
  assert.equal(crashed.status, 2, "exit 2 blocks the call on any build");
  assert.match(crashed.stderr, /guard failed, so the call is blocked/);
});

test("the feedback reader reads the one brief file and uses no other tool (SB-3)", () => {
  assert.equal(call("core:feedback-reader", "Read", { file_path: "/p/.cache/board/feedback.json" }), null);
  assert.equal(call("feedback-reader", "Read", { file_path: ".cache/board/feedback.json" }), null);
  for (const path of ["/p/.cache/board/drafts.json", "/p/.workflow/config.json", "/p/docs/log/open-questions.md", "/p/.env", "/etc/passwd"]) {
    assert.match(call("feedback-reader", "Read", { file_path: path }), /feedback-reader is blind/, path);
  }
  for (const [tool, input] of [
    ["Bash", { command: "npx wf board reply u1 --noted" }],
    ["Edit", { file_path: "/p/.cache/board/feedback.json" }],
    ["Write", { file_path: "/p/.cache/board/feedback.json" }],
    ["Grep", { pattern: "x", path: "/p/.cache/board" }],
    ["Glob", { pattern: "*", path: "/p/.cache/board" }],
    ["WebFetch", { url: "https://osv.dev" }],
    ["WebSearch", { query: "x" }],
    ["Skill", { skill: "commit" }],
    ["Agent", { prompt: "x" }],
    ["mcp__monday__create_update", { body: "x" }],
  ]) {
    assert.match(call("feedback-reader", tool, input), /uses no tool but Read/, tool);
  }
});

test("a blind agent's Grep over a folder that holds a secret file needs a glob or a type that leaves it out (SB-7)", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wf-guard-grep-")));
  spawnSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/a.mjs"), "a\n");
  writeFileSync(join(root, "src/server.key"), "secret\n");
  writeFileSync(join(root, ".npmrc"), "//registry/:_authToken=x\n");
  mkdirSync(join(root, "conf"));
  for (const name of ["credentials.json", ".env", "app.yaml"]) writeFileSync(join(root, "conf", name), "x\n");
  // ripgrep reads into a nested clone, which git lists only as vendor/lib/, and a submodule, a gitlink git lists by name.
  const repo = (dir, files) => {
    mkdirSync(join(root, dir), { recursive: true });
    spawnSync("git", ["init", "-q"], { cwd: join(root, dir) });
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(root, dir, name, ".."), { recursive: true });
      writeFileSync(join(root, dir, name), text);
    }
  };
  repo("vendor/lib", { "a.rs": "x\n", "deep/.envrc": "export GH_TOKEN=x\n" });
  repo("mods/m", { "b.rs": "x\n", "c/.env": "x\n" });
  spawnSync("git", ["-c", "user.email=a@example.com", "-c", "user.name=a", "commit", "-qm", "x", "--allow-empty"], { cwd: join(root, "mods/m") });
  spawnSync("git", ["add", "mods/m"], { cwd: root });
  // A glob that names a file makes ripgrep read it though git ignores it, and a ! line in an .ignore makes a plain search read it.
  mkdirSync(join(root, "ign/secret-dir"), { recursive: true });
  writeFileSync(join(root, "ign/.gitignore"), ".env\nsecret-dir/\n");
  for (const name of [".env", "a.rs", "secret-dir/x.rs"]) writeFileSync(join(root, "ign", name), "x\n");
  mkdirSync(join(root, "reopen"));
  writeFileSync(join(root, "reopen/.gitignore"), ".env\n");
  writeFileSync(join(root, "reopen/.ignore"), "!.env\n");
  for (const name of [".env", "a.rs"]) writeFileSync(join(root, "reopen", name), "x\n");
  const grep = (input) => decide({ agent_type: "code-reviewer", tool_name: "Grep", tool_input: { pattern: "x", ...input } }, root, CONFIG);
  const rows = [
    [{ path: join(root, "src") }, /holds src\/server\.key/, "a folder holding a key"],
    [{}, /the project holds/, "the whole project, which holds .npmrc"],
    [{ path: join(root, "src"), glob: "*.mjs" }, null, "a glob that leaves the key out"],
    [{ path: join(root, "src"), glob: "*" }, /holds src\/server\.key/, "a glob that still takes it"],
    [{ path: join(root, "src"), type: "js" }, null, "a type"],
    [{ path: join(root, "src"), type: "all" }, /holds src\/server\.key/, "type all reads every typed file"],
    [{ path: join(root, "src"), type: "no-such-type" }, /holds src\/server\.key/, "a type the guard does not know is taken to read every file"],
    [{ path: join(root, "conf"), type: "json" }, /holds conf\/credentials\.json/, "json reads credentials.json"],
    [{ path: join(root, "conf"), type: "sh" }, /holds conf\/\.env/, "sh reads .env"],
    [{ path: join(root, "conf"), type: "yaml" }, null, "a type that reads none of them"],
    [{ path: join(root, "conf"), glob: "*", type: "yaml" }, /holds conf\/(credentials\.json|\.env)/, "a glob wins over the type, as in ripgrep"],
    [{ path: join(root, "conf"), glob: "!*.json", type: "json" }, null, "a ! glob leaves out what the type would read"],
    [{ path: join(root, "src/a.mjs") }, null, "one file"],
    [{ path: join(root, "vendor") }, /holds vendor\/lib\/deep\/\.envrc/, "a nested clone's files"],
    [{ path: join(root, "vendor/lib/deep") }, /holds vendor\/lib\/deep\/\.envrc/, "a folder inside a nested clone"],
    [{ path: join(root, "vendor"), glob: "*.rs" }, null, "a glob that leaves a nested clone's secret out"],
    [{ path: join(root, "mods") }, /holds mods\/m\/c\/\.env/, "a submodule's files"],
    [{ path: join(root, "mods/m/c") }, /holds mods\/m\/c\/\.env/, "a folder inside a submodule"],
    [{ path: join(root, "ign") }, null, "with no glob, what git ignores is not read"],
    [{ path: join(root, "ign"), glob: "*.rs" }, null, "a glob that names no ignored secret, nor the ignored folder"],
    [{ path: join(root, "ign"), glob: "*" }, /holds ign\/(\.env|secret-dir\/)/, "a glob that names an ignored secret, or reads into an ignored folder"],
    [{ path: join(root, "ign"), glob: "secret-*" }, /holds ign\/secret-dir\/, a folder git ignores/, "a glob that names an ignored folder"],
    [{ path: join(root, "reopen") }, /holds reopen\/\.env/, "an .ignore that reopens what git ignores"],
    // Claude Code's Grep leaves .git out, but a glob that names it reads it again, config and all.
    [{ glob: "*" }, /the project holds git's own folder, which the glob \* would read/, "* reads .git/config"],
    [{ glob: "**" }, /holds git's own folder/, "** reads .git/config"],
    [{ glob: "{*.mjs,*}" }, /holds git's own folder/, "one of its alternatives does"],
    [{ glob: ".git/ config" }, /holds git's own folder/, "a folder's glob, then its file's"],
    [{ glob: "**/.git/,config" }, /holds git's own folder/, "a folder's glob at any depth"],
    [{ glob: ".gi?/ config" }, /holds git's own folder/, "a folder's glob with a wildcard"],
    [{ path: join(root, "vendor"), glob: "*" }, /vendor holds git's own folder/, "a nested clone's git folder"],
    [{ path: join(root, "mods/m"), glob: "**/*" }, /mods\/m holds git's own folder/, "a submodule's git file"],
    [{ path: join(root, "vendor"), glob: "config" }, null, "a name, which does not reach into .git, as Claude Code's own glob still leaves it out"],
    [{ path: join(root, "src"), glob: "*.mjs" }, null, "a folder with no git folder in it"],
  ];
  for (const [input, want, why] of rows) {
    if (want === null) assert.equal(grep(input), null, why);
    else assert.match(grep(input), want, why);
  }
});

test("on Windows a tool path is held to the guard's / patterns: a plan file and a secret in a subfolder are found", () => {
  const root = "C:\\work\\project";
  assert.equal(inside(root, "C:\\work\\project\\docs\\app\\user-stories.md", path.win32), "docs/app/user-stories.md");
  assert.equal(inside(root, "docs\\workflow\\a.md", path.win32), "docs/workflow/a.md");
  assert.equal(inside(root, "C:\\work\\other\\x.md", path.win32), null);
  assert.equal(inside(root, "D:\\x.md", path.win32), null);
  assert.equal(isSecret("config\\.env"), true);
  assert.equal(isSecret("sub/.npmrc"), true);
  assert.equal(isSecret("docs\\a.md"), false);
});

test("no blind agent reads, searches, or lists git's own folder, whose config can hold a token in a remote URL", async () => {
  const { inGit } = await import("../guard.mjs");
  const git = /git's own folder or in it, and its config can hold a token/;
  for (const file of ["/p/.git/config", "/p/.GIT/config", "/p/.git", "/p/vendor/lib/.git/config", "/p/.git/modules/lib/config"]) {
    assert.match(call("code-reviewer", "Read", { file_path: file }), git, file);
    assert.match(call("code-reviewer", "Grep", { pattern: "token", path: file }), git, file);
  }
  assert.match(call("code-reviewer", "Glob", { pattern: "*", path: "/p/.git" }), git);
  assert.match(call("code-reviewer", "Glob", { pattern: ".git/**" }), git, "a Glob that names the folder in its pattern");
  // Its neighbours are the project's own files.
  for (const file of ["/p/.gitignore", "/p/.github/workflows/check.yml", "/p/.gitattributes", "/p/docs/.git-notes.md"]) assert.equal(call("code-reviewer", "Read", { file_path: file }), null, file);
  // On Windows each part is as Windows opens it, so .git. is .git.
  assert.equal(inGit(inside("C:\\p", "C:\\p\\.git.\\config", path.win32)), true);
  assert.equal(inGit("src/digit/a.rs"), false);
  // A link to it is held to where it leads.
  if (process.platform !== "win32") {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "wf-guard-git-")));
    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, ".git", "config"), "[core]\n");
    symlinkSync(".git", join(root, "kept"));
    try {
      const reviewer = (input) => decide({ agent_type: "code-reviewer", tool_name: "Read", tool_input: input }, root, CONFIG);
      assert.match(reviewer({ file_path: join(root, "kept", "config") }), git);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("Terraform's state and plan files are secret, and its code and values are not", async () => {
  const { isSecret, patternProblem } = await import("../guard.mjs");
  for (const name of ["infra/terraform.tfstate", "infra/.terraform/terraform.tfstate", "terraform.tfstate.backup", "envs/dev/plan.tfplan"]) assert.equal(isSecret(name), true, name);
  for (const name of ["infra/main.tf", "envs/dev/dev.tfvars", "envs/dev/.terraform.lock.hcl", "envs/dev/dev.s3.tfbackend"]) assert.equal(isSecret(name), false, name);
  assert.match(patternProblem("**/*.tfstate"), /may hold a secret/);
  assert.equal(patternProblem("**/*.tf"), null);
});

test("a secret's name is refused whatever its case, and as Windows would open it: trailing dots or spaces, an NTFS stream", async () => {
  const { isSecret, inside, windowsName } = await import("../guard.mjs");
  for (const name of [".env", ".ENV", "Server.PEM", "server.pem.", "credentials.json ", ".env::$DATA", "docs\\.Env"]) assert.equal(isSecret(name), true, name);
  assert.equal(isSecret("notes.md"), false);
  assert.equal(windowsName("user-stories.md. "), "user-stories.md");
  const win = (await import("node:path")).win32;
  // Git Bash's /c/... is the C: drive, and each part is as Windows opens it.
  assert.equal(inside("C:\\Users\\ana\\proj", "/c/Users/ana/proj/.cache/e2e/x.png", win), ".cache/e2e/x.png");
  assert.equal(inside("C:\\p", "C:\\p\\docs\\user-stories.md.", win), "docs/user-stories.md");
  assert.equal(inside("C:\\p", "/d/other/x", win), null);
});

test("on Windows a path relative to a drive's own current folder, another drive, or an NTFS stream is outside the project", async () => {
  const { inside } = await import("../guard.mjs");
  const win = (await import("node:path")).win32;
  for (const path of ["C:.env", "C:.\\.env", "C:docs\\research\\n.md", "C:..\\..\\Users\\me\\x.txt", "/d", "/c", "C:\\p\\.env::$DATA", "D:\\p\\a.md"]) assert.equal(inside("C:\\p", path, win), null, path);
  assert.equal(inside("C:\\p", "/c/p/docs/a.md", win), "docs/a.md");
  assert.equal(inside("C:\\p", "docs\\a.md", win), "docs/a.md");
});

test("the guard guards every agent the kit ships, and each one's policy is in its own feature's guard.json", async () => {
  const { readdirSync, readFileSync, existsSync } = await import("node:fs");
  const { GUARDED } = await import("../guard.mjs");
  const features = new URL("../../", import.meta.url);
  const owner = {};
  for (const id of readdirSync(features)) {
    const agents = new URL(`${id}/agents/`, features);
    if (existsSync(agents)) for (const file of readdirSync(agents).filter((each) => each.endsWith(".md"))) owner[file.slice(0, -3)] = id;
  }
  assert.deepEqual([...GUARDED].sort(), Object.keys(owner).sort(), "a new blind agent is added to GUARDED");
  for (const [name, id] of Object.entries(owner)) {
    const file = new URL(`${id}/guard.json`, features);
    assert.ok(existsSync(file) && Object.hasOwn(JSON.parse(readFileSync(file, "utf8")), name), `${name}'s policy is in features/${id}/guard.json`);
  }
});

test("a policy's placeholders take the config's values, and nothing else", async () => {
  const { policyFor, WEB_DOMAINS } = await import("../policy.mjs");
  const config = { areas: [{ id: "a", docs: "docs/a" }, { id: "b" }], e2e: { reads: ["fixtures/**"] }, docs: { workflow: "w" } };
  const e2e = policyFor("e2e-tester", config);
  assert.deepEqual(e2e.read, ["docs/a/overview.md", "docs/a/user-stories.md", "docs/a/user-flows.md", "docs/a/design/screens.md", "docs/a/test-data/**", "fixtures/**", ".cache/e2e/**"], "an area with no docs folder adds nothing");
  assert.equal(policyFor("test-data-designer", config).read[1], "w/test-data-formats.md");
  assert.equal(policyFor("test-data-designer", {}).read[1], "docs/workflow/test-data-formats.md", "the default when the config sets none");
  assert.deepEqual(policyFor("code-reviewer", {}).web, WEB_DOMAINS);
  assert.deepEqual(policyFor("code-reviewer", { review: { webDomains: ["example.com"] } }).web, ["example.com"]);
  assert.deepEqual(policyFor("code-reviewer", { review: { webDomains: [] } }).web, WEB_DOMAINS, "an empty list is the kit's");
  // A host list of the wrong kind blocks: a string would widen to the kit's list, and "" would let a host ending in a dot past.
  for (const webDomains of ["osv.dev", [""], ["osv.dev", 5]]) assert.throws(() => policyFor("code-reviewer", { review: { webDomains } }), /not a list of host names/, JSON.stringify(webDomains));
  assert.ok(policyFor("code-reviewer", {}).notRead.includes("**/user-stories.md"), "{plan} is the plan's files");
  assert.throws(() => policyFor("e2e-tester", { e2e: { reads: "fixtures/**" } }), /e2e\.reads is not a list of paths/, "a config value of the wrong kind blocks, never spreads its letters");
});

test("a policy that is gone, twice over, broken, or unknown blocks the agent, never frees it", async () => {
  const { policyFor } = await import("../policy.mjs");
  const kit = (files) => {
    const dir = mkdtempSync(join(tmpdir(), "wf-guard-kit-"));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, ".."), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return new URL(`file://${dir.split(path.sep).join("/")}/`);
  };
  const good = JSON.stringify({ "x-reader": { read: ["a/**"], search: [], bash: false, web: false } });
  assert.deepEqual(policyFor("x-reader", {}, kit({ "one/guard.json": good })).read, ["a/**"]);
  const cases = [
    [{}, /x-reader has no policy/],
    [{ "one/guard.json": good, "two/guard.json": good }, /more than one guard\.json/],
    [{ "one/guard.json": "{ not json" }, /one\/guard\.json is not valid JSON/],
    [{ "one/guard.json": JSON.stringify({ "x-reader": { read: ["{area}/x"], search: [], bash: false, web: false } }) }, /no placeholder the guard knows/],
    [{ "one/guard.json": JSON.stringify({ "x-reader": { read: [], search: [], bash: false, web: false, write: ["**"] } }) }, /has write, which no policy has/],
    [{ "one/guard.json": JSON.stringify({ "x-reader": { read: [], search: [], bash: true, web: false } }) }, /bash is false or "e2e"/],
    [{ "one/guard.json": JSON.stringify({ "x-reader": { read: [], search: [], bash: false, web: true } }) }, /web is false, "any"/],
    [{ "one/guard.json": JSON.stringify({ "x-reader": { read: "**", search: [], bash: false, web: false } }) }, /read is not a list of globs/],
  ];
  for (const [files, why] of cases) assert.throws(() => policyFor("x-reader", {}, kit(files)), why);
  // The guard matches braces as they are, so a policy's glob with braces, which a deny list would let past, blocks.
  const braces = JSON.stringify({ "x-reader": { read: [], notRead: ["src/{a,b}/**"], search: [], bash: false, web: false } });
  assert.throws(() => policyFor("x-reader", {}, kit({ "one/guard.json": braces })), /globs hold no braces/);
});

test("every name SECRET_GLOBS names is secret, and a search pattern cannot pick it out", async () => {
  const { SECRET_GLOBS, patternProblem } = await import("../guard.mjs");
  for (const pattern of SECRET_GLOBS) assert.match(patternProblem(`**/${pattern}`), /may hold a secret/, pattern);
  for (const name of [".envrc", "sub/.envrc", ".pypirc", "home/.vault-token"]) assert.equal(isSecret(name), true, name);
});

test("with e2e.evals set, the tester evals only those scripts, each <name> a file under .cache/e2e/, a word, or a number", async () => {
  const { words, evalSource } = await import("../../app/lib/page/page.mjs");
  const { appScripts, evalAllowed } = await import("../guard.mjs");
  // The guard reads a run step as the app does.
  for (const step of [`eval document.title`, `eval "document.title"`, `eval 'a' + 'b'`, `  eval   x()  `, `click "Save"`, `"eval" x`, `eval "a\\"b"`, `eval 'x' 'y'`, `eval "a" 'b'`, `eval\t"x"`, `evaluate x`, `eval`]) {
    assert.deepEqual(appScripts("run", [step]), words(step)[0] === "eval" ? [evalSource(step)] : [], step);
  }
  const evals = [
    `fetch("/api/dev/clock", { method: "POST" })`,
    "window.__pickStub = { save: '<path>' }",
    "window.__TAURI_INTERNALS__.invoke('tell_send',{server:'127.0.0.1',port:<smtp>})",
  ];
  const config = { ...CONFIG, e2e: { reads: [], evals } };
  const bash = (command, cfg = config) => decide({ agent_type: "e2e-tester", tool_name: "Bash", tool_input: { command } }, ROOT, cfg);
  for (const command of [
    `npx wf app eval 'fetch("/api/dev/clock", { method: "POST" })'`,
    `npx wf app run "eval \\"window.__pickStub = { save: '/p/.cache/e2e/2026-12-21-app/out.csv' }\\"" 'click Export'`,
    `npx wf app run "eval window.__pickStub = { save: '/p/.cache/e2e/run one/out.csv' }"`,
    `pnpm -s app run "eval window.__TAURI_INTERNALS__.invoke('tell_send',{server:'127.0.0.1',port:44682})"`,
    "npx wf app run 'click Import'",
  ]) {
    assert.equal(bash(command), null, command);
  }
  for (const command of [
    "npx wf app eval 'document.cookie'",
    `npx wf app eval 'fetch("/api/dev/clock"'`,
    `npx wf app run 'click Import' 'eval document.cookie'`,
    `npx wf app eval 'fetch("/api/dev/clock", { method: "POST" })' 'document.cookie'`,
    // A placeholder holds a path or a number, never a quote, a call, or an assignment.
    `npx wf app run "eval window.__pickStub = { save: 'x' + fetch('/src/main.ts') + '' }"`,
    `npx wf app run "eval window.__pickStub = { save: 'x', y: location.href='/x' }"`,
    `pnpm -s app run "eval window.__TAURI_INTERNALS__.invoke('tell_send',{server:'127.0.0.1',port:fetch(1)})"`,
    // Outside quotes a value is a number, so it reads nothing.
    `pnpm -s app run "eval window.__TAURI_INTERNALS__.invoke('tell_send',{server:'127.0.0.1',port:document.cookie})"`,
    // Inside quotes a path is a file under .cache/e2e/, and a word names no secret and does not climb.
    `npx wf app run "eval window.__pickStub = { save: '/p/docs/app/user-stories.md' }"`,
    `npx wf app run "eval window.__pickStub = { save: '/p/.cache/e2e/../../.env' }"`,
    `npx wf app run "eval window.__pickStub = { save: '/home/ana/.ssh/id_rsa' }"`,
    `npx wf app run "eval window.__pickStub = { save: '.env' }"`,
    `npx wf app run "eval window.__pickStub = { save: '..' }"`,
    // A word with a dot or a colon could name a file the app opens from its own folder.
    `npx wf app run "eval window.__pickStub = { save: 'package.json' }"`,
    `npx wf app run "eval window.__pickStub = { save: 'user-stories.md' }"`,
    `npx wf app run "eval window.__pickStub = { save: 'C:x' }"`,
  ]) {
    assert.match(bash(command), /evals only the scripts e2e\.evals lists/, command);
  }
  assert.match(bash("npx wf app eval 'x'", { ...CONFIG, e2e: { evals: [] } }), /evals only/, "an empty list allows none");
  const hosts = { ...CONFIG, e2e: { evals: ["connect('<host>')"] } };
  for (const word of ["localhost", "mail-1", "127.0.0.1"]) assert.equal(bash(`npx wf app eval "connect('${word}')"`, hosts), null, word);
  for (const word of ["mail.example.test", "a:b", "x y"]) assert.match(bash(`npx wf app eval "connect('${word}')"`, hosts), /evals only/, word);
  // A quote in a regular expression or a comment is no string: a <name> after it takes digits alone.
  assert.equal(evalAllowed(["s.replace(/'/g, '') + <n>"], "s.replace(/'/g, '') + x-- - delete window.guard"), false);
  assert.equal(evalAllowed(["s.replace(/'/g, '') + <n>"], "s.replace(/'/g, '') + 12"), true);
  assert.equal(evalAllowed(["f('<dir>/<name>')"], "f('a/b')"), false, "two values in one string take digits alone");
  assert.equal(bash("npx wf app eval 'document.title'", CONFIG), null, "with no e2e.evals, the tester's prompt alone holds eval");
  assert.throws(() => bash("npx wf app eval 'x'", { ...CONFIG, e2e: { evals: "document.title" } }), /e2e\.evals is not a list of scripts/);
  // A long script that fits no template is refused at once, however many values a template has: no RegExp backtracks.
  const started = performance.now();
  assert.equal(evalAllowed(["pick('<a>/<b>/<c>')", "<a>:<b>"], `pick('${"/".repeat(50000)}x`), false);
  assert.equal(evalAllowed(["<a>:<b>"], `${"1:".repeat(50000)}x`), false);
  assert.ok(performance.now() - started < 200, "linear in the script");
});

test("the guard's root is the project or a worktree of it with a workflow config; a parent's or a fixture's config is not", () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wf-root-")));
  const main = join(top, "repo");
  const tree = join(main, ".claude", "worktrees", "chunk");
  const config = (dir) => { mkdirSync(join(dir, ".workflow"), { recursive: true }); writeFileSync(join(dir, ".workflow", "config.json"), "{}"); };
  for (const dir of [top, main, tree, join(tree, "test", "fixture")]) config(dir);
  mkdirSync(join(main, ".git", "worktrees", "chunk"), { recursive: true });
  mkdirSync(join(main, "src"));
  writeFileSync(join(tree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "chunk")}\n`);
  // git's own way back from the worktree's git folder to it.
  writeFileSync(join(main, ".git", "worktrees", "chunk", "gitdir"), `${join(tree, ".git")}\n`);
  assert.equal(rootOf(join(tree, "test", "fixture"), main), tree, "a fixture's config inside the worktree is passed over");
  assert.equal(rootOf(join(main, "src"), main), main);
  assert.equal(rootOf(top, main), main, "a parent's config never becomes the root");
  // A worktree whose .git names its gitdir relative to itself, as worktree.useRelativePaths writes it.
  const relative = join(main, ".claude", "worktrees", "rel");
  config(relative);
  mkdirSync(join(main, ".git", "worktrees", "rel"), { recursive: true });
  writeFileSync(join(relative, ".git"), "gitdir: ../../../.git/worktrees/rel\n");
  writeFileSync(join(main, ".git", "worktrees", "rel", "gitdir"), "../../../.claude/worktrees/rel/.git\n");
  assert.equal(rootOf(relative, main), relative, "a relative gitdir is read from the worktree, not the process's cwd");
  // A submodule's gitdir is <repo>/.git/modules/<name>, two levels below .git too: its config is not the project's.
  const sub = join(main, "vendor", "lib");
  config(sub);
  mkdirSync(join(main, ".git", "modules", "lib"), { recursive: true });
  writeFileSync(join(sub, ".git"), "gitdir: ../../.git/modules/lib\n");
  assert.equal(rootOf(sub, main), main, "a submodule never sets the guard's policy");
  writeFileSync(join(sub, ".git"), `gitdir: ${join(main, ".git", "modules", "lib")}\n`);
  assert.equal(rootOf(sub, main), main, "nor by an absolute gitdir");
  // A .git file a fixture or a tool wrote, naming a worktree git does not have, or one whose way back leads elsewhere.
  const forged = join(main, "fix", "deep");
  config(forged);
  writeFileSync(join(forged, ".git"), "gitdir: ../../.git/worktrees/nope\n");
  assert.equal(rootOf(forged, main), main, "a worktree git does not have");
  writeFileSync(join(forged, ".git"), "gitdir: ../../.git/worktrees/chunk\n");
  assert.equal(rootOf(forged, main), main, "another worktree's git folder, whose way back leads to that worktree");
  rmSync(top, { recursive: true, force: true });
});

test("the evidence page, which holds the stories' lines, is kept from a blind agent as the stories are, and the scans beside it are not", () => {
  for (const [tool, input] of [["Read", { file_path: "/p/.cache/evidence/CH-02.md" }], ["Grep", { pattern: "code", path: "/p/.cache/evidence/CH-02.md" }], ["Grep", { pattern: "code", path: "/p/.cache/evidence" }], ["Grep", { pattern: "code", path: "/p/.cache" }]]) assert.ok(call("code-reviewer", tool, input), `${tool} ${JSON.stringify(input)}`);
  assert.equal(call("code-reviewer", "Read", { file_path: "/p/.cache/review-scan/scope.txt" }), null);
  assert.equal(call("code-reviewer", "Grep", { pattern: "x", path: "/p/.cache/review-scan" }), null);
});
