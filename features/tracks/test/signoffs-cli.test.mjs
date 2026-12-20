// `wf signoffs --bypass`, end to end through the CLI, with a stand-in `gh` on
// the PATH: what it reads (the pull request's body and title, who is signed in, their
// permission) and what it writes (the body, through `gh pr edit`).

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));

const QUESTIONS = `# Open questions

## CH-03: Risk register

| ID | Question | Needs | From | Story | Raised |
| --- | --- | --- | --- | --- | --- |
| Q-012 | Should risk names match the client's register exactly? | owner | developer | none | 2026-11-02 |
`;

/** A project with one open chunk question, and a gh that answers from files in `fake`. */
function project({ permission = "admin", login = "ana", more = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-signoffs-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({
    project: "P",
    team: "team",
    people: [{ name: "Ana", handle: "ana", roles: ["owner"] }, { name: "Bo", handle: "bo", roles: ["developer"] }],
    ...more,
  }));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, "docs/log/open-questions.md"), QUESTIONS);
  const fake = mkdtempSync(join(tmpdir(), "wf-gh-"));
  writeFileSync(join(fake, "body.md"), "What changed.\n");
  writeFileSync(join(fake, "gh"), `#!/bin/sh
case "$1 $2" in
  "pr view") "${process.execPath}" -e 'process.stdout.write(JSON.stringify({ title: "", body: require("fs").readFileSync(process.argv[1], "utf8") }))' "${fake}/body.md" ;;
  "pr edit") cat > "${fake}/edited.md" ;;
  "api user") echo "${login}" ;;
  "api repos/{owner}/{repo}/collaborators/${login}/permission") echo "${permission}" ;;
  *) exit 1 ;;
esac
`);
  chmodSync(join(fake, "gh"), 0o755);
  const env = { ...process.env, PATH: `${fake}${delimiter}${process.env.PATH}` };
  const wf = (...args) => spawnSync(process.execPath, [WF, "signoffs", ...args], { cwd: root, env, encoding: "utf8" });
  return { root, fake, wf };
}

test("an open chunk question holds the merge, and an admin's bypass adds its line to the body and lets it through", { skip: process.platform === "win32" && "its stand-in gh is a #!/bin/sh script, which Windows runs only through a shell; the parsing is tested in signoffs.test.mjs" }, () => {
  const { fake, wf } = project();
  const held = wf();
  assert.equal(held.status, 1);
  assert.match(held.stdout, /needs owner \(Ana\): Q-012/);
  const done = wf("--bypass", "the client confirmed by phone");
  assert.equal(done.status, 0, done.stderr);
  const edited = readFileSync(join(fake, "edited.md"), "utf8");
  assert.match(edited, /^What changed\.\n\n- \[x\] bypassed by @ana on \d{4}-\d{2}-\d{2}: the client confirmed by phone \(Q-012\)\n$/);
  assert.match(done.stdout, /BYPASSED by @ana/);
  assert.match(done.stdout, /No open sign-offs; 1 bypassed\./);
});

test("a bypass is refused, and the body left alone, for someone gh does not confirm as an admin", { skip: process.platform === "win32" && "its stand-in gh is a #!/bin/sh script, which Windows runs only through a shell; the parsing is tested in signoffs.test.mjs" }, () => {
  const { fake, wf } = project({ permission: "write" });
  const refused = wf("--bypass", "the client confirmed by phone");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /gh does not confirm @ana is a repository admin/);
  assert.ok(!existsSync(join(fake, "edited.md")), "the body was not edited");
});

test("--bypass with no reason is a usage error", () => {
  const { wf } = project();
  assert.equal(wf("--bypass").status, 2);
});

test("a branch is held only by the questions it raised, or its chunk's: one already on the base branch holds another chunk's merge", { skip: process.platform === "win32" && "its stand-in gh is a #!/bin/sh script, which Windows runs only through a shell; the parsing is tested in signoffs.test.mjs" }, () => {
  const { root, wf } = project();
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("checkout", "-q", "-b", "main");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "add", ".");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "the log, with CH-03's question");
  git("checkout", "-q", "-b", "workflow/kit-upgrade");
  // Q-012 was on main before this branch: it waits on CH-03's merge, not this one.
  const free = wf();
  assert.equal(free.status, 0, free.stdout);
  assert.match(free.stdout, /waits on CH-03, not this branch: Q-012 \(owner\)/);
  // A question this branch raises holds its merge, whatever its chunk.
  const log = join(root, "docs/log/open-questions.md");
  writeFileSync(log, readFileSync(log, "utf8") + "| Q-013 | Which icon? | owner | developer | none | 2026-11-03 |\n");
  const held = wf();
  assert.equal(held.status, 1);
  assert.match(held.stdout, /needs owner \(Ana\): Q-013/);
  assert.doesNotMatch(held.stdout, /needs owner \(Ana\): Q-012/);
});

test("with the pull request template on, a body with no track holds the merge, and one with its track does not", { skip: process.platform === "win32" && "its stand-in gh is a #!/bin/sh script, which Windows runs only through a shell; the parsing is tested in track.test.mjs" }, () => {
  const { fake, wf } = project({ more: { team: "solo", github: { prTemplate: true } } });
  const held = wf();
  assert.equal(held.status, 1);
  assert.match(held.stdout, /the pull request: the body has no Track: line/);
  writeFileSync(join(fake, "body.md"), "Track: quick\n\n- APP-01: what changed\n");
  const through = wf();
  assert.equal(through.status, 0, through.stdout);
  assert.doesNotMatch(through.stdout, /Track:/);
});
