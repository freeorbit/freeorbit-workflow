// A project's files as Windows and GitHub hand them over: text with \r\n,
// which Git for Windows checks out and github.com stores for an edited body,
// a byte-order mark an editor on Windows may write, and file names git quotes
// (a space, a letter outside ASCII). Every reader takes them as Linux's are.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { lf, merge, project } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { frames } from "../lib/design/storyboard.mjs";
import { problems } from "../lib/docs/check.mjs";
import { findEntries } from "../lib/docs/shape.mjs";
import { openNeeds } from "../lib/logs/signoffs.mjs";
import { readJsonFile } from "../shared/process.mjs";
import { statusPaths } from "../lib/review.mjs";
import { parseSkill, reconcile } from "../lib/setup/ai.mjs";
import { syncGithub } from "../lib/setup/github.mjs";

const crlf = (text) => text.replace(/\n/g, "\r\n");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** A git repo with these files. */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "wf-text-"));
  git(root, "init", "-q", "-b", "main");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("text is read as \\n with no byte-order mark, and JSON with a mark still parses", () => {
  assert.equal(lf("﻿a\r\nb\r\n"), "a\nb\n");
  assert.equal(lf("a\nb"), "a\nb");
  const dir = mkdtempSync(join(tmpdir(), "wf-bom-"));
  writeFileSync(join(dir, "config.json"), '﻿{"a": 1}');
  assert.deepEqual(readJsonFile(join(dir, "config.json")), { a: 1 });
});

test("a pull request body edited on github.com, with \\r\\n, still shows every open needs line", () => {
  const body = "Summary\n\n- [ ] needs owner: may we ship?\n- [x] needs designer: done\n- [ ] needs designer: the empty state?\n";
  assert.equal(openNeeds(body).length, 2);
  assert.deepEqual(openNeeds(crlf(body)).map((need) => need.question), ["may we ship?", "the empty state?"]);
});

test("a screen list checked out with \\r\\n gives the same frames", () => {
  const list = "# Screens\n\n## Start\n\n| Frame | Caption | Stories |\n| --- | --- | --- |\n| `d-start` | The start. | D-01 |\n";
  assert.equal(frames(list).length, 1);
  assert.deepEqual(frames(crlf(list)), frames(list));
});

test("a generated GitHub file checked out with \\r\\n is in step", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-github-crlf-"));
  writeFileSync(join(root, "package.json"), "{}");
  const config = merge(DEFAULTS, { people: [{ name: "Ana", handle: "ana", roles: ["owner", "reviewer"] }], team: "team", github: { prTemplate: true, codeowners: true } });
  syncGithub(root, config, { write: true });
  for (const file of [".github/CODEOWNERS", ".github/pull_request_template.md"]) writeFileSync(join(root, file), crlf(readFileSync(join(root, file), "utf8")));
  assert.deepEqual(syncGithub(root, config).problems, []);
});

test("agent files checked out with \\r\\n are in step, and a project skill's settings are read", async () => {
  const base = mkdtempSync(join(tmpdir(), "wf-ai-crlf-"));
  const root = join(base, "project");
  const kit = join(base, "kit");
  await mkdir(join(kit, "plugins/core/skills/handoff"), { recursive: true });
  await writeFile(join(kit, "package.json"), '{"name":"wf-kit"}');
  await writeFile(join(kit, "plugins/core/skills/handoff/SKILL.md"), "---\nname: handoff\ndescription: Hands off. Use when someone invokes /handoff.\ndisable-model-invocation: true\n---\n\nBody.\n");
  await mkdir(join(root, ".claude/skills/deploy"), { recursive: true });
  const deploy = "---\nname: deploy\ndescription: Deploys.\ndisable-model-invocation: true\n---\n\nBody.\n";
  await writeFile(join(root, ".claude/skills/deploy/SKILL.md"), crlf(deploy));
  await writeFile(join(root, "package.json"), "{}");
  assert.deepEqual(parseSkill(lf(crlf(deploy))), parseSkill(deploy));
  await reconcile(root, { write: true, kitRoot: kit, tools: ["claude", "opencode", "codex"] });
  const generated = [".opencode/commands", ".agents/skills"].flatMap((dir) => {
    const full = join(root, dir);
    try {
      return readdirSync(full, { recursive: true }).map((name) => join(full, name)).filter((file) => file.endsWith(".md"));
    } catch {
      return [];
    }
  });
  assert.ok(generated.some((file) => file.endsWith("deploy.md")), "the CRLF project skill's command is written");
  for (const file of generated) await writeFile(file, crlf(await readFile(file, "utf8")));
  assert.deepEqual((await reconcile(root, { kitRoot: kit, tools: ["claude", "opencode", "codex"] })).problems, []);
});

test("files with a space or a letter outside ASCII in their names are read, not skipped as git quotes them", () => {
  const root = repo({ ".workflow/config.json": "{}", "docs/café.md": "# Café\n\n## D-X-001\n\nA decision.\n", "docs/my notes.md": "# Notes\n\n## D-X-002\n\nAnother.\n" });
  const { tracked } = project(root);
  assert.ok(tracked.includes("docs/café.md") && tracked.includes("docs/my notes.md"), tracked.join(", "));
  assert.deepEqual(findEntries(root, "D-X-001").map((entry) => entry.path), ["docs/café.md"]);
});

test("doc:find leaves out a tracked file deleted and not yet staged", () => {
  const root = repo({ ".workflow/config.json": "{}", "docs/a.md": "## D-X-001\n\nKept.\n", "docs/gone.md": "## D-X-001\n\nGone.\n" });
  git(root, "add", "-A");
  rmSync(join(root, "docs/gone.md"));
  assert.deepEqual(findEntries(root, "D-X-001").map((entry) => entry.path), ["docs/a.md"]);
});

test("git status -z paths: a rename's new name, and names with spaces as they are", () => {
  assert.deepEqual(statusPaths("R  new name.md\0old.md\0?? café.ts\0 M src/a b.ts\0"), ["new name.md", "café.ts", "src/a b.ts"]);
  assert.deepEqual(statusPaths(""), []);
});

test("doc:check finds a link whose case differs from the file's, which GitHub and Linux would not open", async () => {
  const root = repo({ ".workflow/config.json": "{}", "docs/build-order.md": "# Order\n", "docs/index.md": "# Index\n\n[order](Build-Order.md), [same](build-order.md)\n" });
  const context = project(root);
  const found = (await problems(context)).filter((line) => line.startsWith("docs/index.md"));
  // Linux's disk finds no such file; Windows' and macOS's find it in another case. Either way, that link alone is reported.
  assert.equal(found.length, 1, found.join("\n"));
  assert.match(found[0], /^docs\/index\.md: (no file Build-Order\.md|Build-Order\.md is there in another case, which GitHub and Linux do not find)$/);
});

test("a file replaced on Windows while another program holds it is tried again, and elsewhere fails at once", async () => {
  const { replaceFile } = await import("../shared/files.mjs");
  const dir = mkdtempSync(join(tmpdir(), "wf-replace-"));
  writeFileSync(join(dir, "a.part"), "x");
  let tries = 0;
  const busyTwice = () => {
    tries += 1;
    if (tries < 3) throw Object.assign(new Error("busy"), { code: "EPERM" });
  };
  replaceFile(join(dir, "a.part"), join(dir, "a"), "win32", busyTwice);
  assert.equal(tries, 3);
  writeFileSync(join(dir, "b.part"), "x");
  assert.throws(() => replaceFile(join(dir, "b.part"), join(dir, "b"), "linux", busyTwice.bind(null, (tries = 0))), /busy/);
});

test("a .env rule from a file on a Windows drive is read past the drive's colon, so a ! rule still un-ignores", async () => {
  const { ignored } = await import("../lib/board/envfile.mjs");
  assert.equal(ignored(() => "C:/Users/a/.config/git/ignore:3:!.env\t.env"), false);
  assert.equal(ignored(() => "C:/Users/a/.config/git/ignore:3:.env\t.env"), true);
  assert.equal(ignored(() => ".gitignore:1:.env\t.env"), true);
  assert.equal(ignored(() => ""), false);
});

test("a test notification tries each notifier in turn and says which showed it", async () => {
  const { notifyNow } = await import("../lib/view/desktop.mjs");
  const fallback = { file: "/b", name: "b", args: (t, b) => [t, b] };
  const first = { file: "/a", name: "a", args: (t, b) => [t, b], fallback };
  const ran = [];
  const result = notifyNow(first, "Title\n", "Body", (file, args) => (ran.push([file, ...args]), { status: file === "/b" ? 0 : 3, stderr: "not allowed" }));
  assert.equal(result.sent, true);
  assert.equal(result.last.name, "b");
  assert.deepEqual(ran, [["/a", "Title", "Body"], ["/b", "Title", "Body"]], "control characters become spaces, then trimmed");
});

test("wf app stop finds a unit's pid file in the folder every instance shares, not the instance's own", async () => {
  const { appSettings } = await import("../lib/app/appsettings.mjs");
  const { driver } = await import("../lib/app/driver.mjs");
  const shared = mkdtempSync(join(tmpdir(), "wf-shared-units-"));
  const s = { ...appSettings(tmpdir(), merge(DEFAULTS, { app: { kind: "web", name: "wf-shared-test", runner: "process", web: { url: "http://127.0.0.1:9/" } } }), { WF_APP_INSTANCE: "2" }), runnerDir: shared };
  mkdirSync(join(shared, "units"), { recursive: true });
  writeFileSync(join(shared, "units", `${s.units.app}.pid`), "not a pid");
  await driver(s).stop();
  assert.equal(readdirSync(join(shared, "units")).includes(`${s.units.app}.pid`), false, "the shared folder's pid file was the one read");
});

test("wf disk skips a folder it cannot remove, and says why", async () => {
  const { diskCheck } = await import("../lib/disk.mjs");
  const root = mkdtempSync(join(tmpdir(), "wf-disk-held-"));
  mkdirSync(join(root, ".cache/view"), { recursive: true });
  const lines = [];
  const remove = () => {
    throw Object.assign(new Error("held"), { code: "EBUSY" });
  };
  const config = merge(DEFAULTS, { disk: { leftovers: [".cache/view"], stale: { files: [], units: [] } } });
  diskCheck(root, config, { minimum: 10, log: (line) => lines.push(line), io: { free: () => 1, busy: () => false, ignored: () => true, appRunning: () => false, remove } });
  assert.ok(lines.some((line) => /^skip \.cache\/view: /.test(line)), lines.join("\n"));
});

test("wf view setup moves an ask-pages entry through npx to node, its options kept", async () => {
  const { withViewServer } = await import("../lib/view/view.mjs");
  const old = JSON.stringify({ version: "0.0.1", configurations: [{ name: "ask-pages", runtimeExecutable: "npx", runtimeArgs: ["--no", "wf", "view", "serve", "--port", "9000"], port: 9000 }] });
  const entry = JSON.parse(withViewServer(old)).configurations[0];
  assert.deepEqual([entry.runtimeExecutable, ...entry.runtimeArgs], ["node", "node_modules/freeorbit-workflow/bin/wf.mjs", "view", "serve", "--port", "9000"]);
  assert.equal(withViewServer(withViewServer(old)), withViewServer(old));
});

test("a diff's +++ path with a space, which git ends with a tab, is the file's path", async () => {
  const { addedLines } = await import("../lib/idclash.mjs");
  assert.deepEqual(addedLines("+++ b/docs/my notes.md\t\n+## D-X-001\n"), [{ path: "docs/my notes.md", line: "## D-X-001" }]);
});

test("in Orca with no orca program found, nothing is run to mark the worktree unread", async () => {
  const { markUnread } = await import("../lib/view/harness.mjs");
  assert.equal(await markUnread({ name: "orca", cli: null }, () => assert.fail("nothing runs")), false);
});

test("a project hook's sh on Linux and macOS takes the env it is given as the whole environment, as before", async () => {
  const { projectSh } = await import("../lib/app/appsettings.mjs");
  if (process.platform === "win32") return;
  const ran = projectSh("sh", ["-c", 'printf "%s|%s" "$WF_X" "$HOME"'], { env: { WF_X: "given", PATH: process.env.PATH } }, "linux");
  assert.equal(ran.out, "given|");
});
