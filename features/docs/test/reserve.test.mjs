// The shared ID counter, on real repositories: an origin, and clones of it that take numbers side by side.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { COUNTER, idBatch, moved, onePlace, reserve, want } from "../lib/ids/reserve.mjs";
import { addDecision, rows } from "../lib/logs/decisions.mjs";

const config = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }] });
const DECISIONS = "docs/log/decisions/uplink.md";
const QUESTIONS = "docs/log/open-questions.md";
const RESERVE = new URL("../lib/ids/reserve.mjs", import.meta.url).href;
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (root, path, text) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};
const decision = (id) => `| ${id} | 2026-12-22 | Something | Because | active |\n`;

/** An origin holding D-GM-007, Q-012, and a ledger whose dropped findings reach SEC-040, and a way to clone it. */
function origin() {
  const top = mkdtempSync(join(tmpdir(), "wf-reserve-"));
  const hub = join(top, "origin.git");
  git(top, "init", "-q", "--bare", "-b", "main", hub);
  const clone = (name) => {
    git(top, "clone", "-q", hub, name);
    return join(top, name);
  };
  const first = clone("first");
  put(first, DECISIONS, `| ID | Date | Decision | Why | Status |\n| --- | --- | --- | --- | --- |\n${decision("D-GM-007")}`);
  put(first, QUESTIONS, "| Q-012 | A question? |\n\nSuch as Q-900 in a sentence.\n");
  put(first, "docs/log/review/closed.md", "Highest IDs used, so none is used again: E2E-003, SEC-040.\n");
  put(first, "docs/workflow/ids.md", "| Q-800 | an example |\n");
  git(first, "add", ".");
  git(first, "commit", "-qm", "main");
  git(first, "push", "-q", "origin", "HEAD:main");
  return { top, hub, first, clone };
}

const one = (root, kind, series, more) => reserve(root, config, [want(kind, series, more)]);

test("clones that hold the same files are given different numbers, past what is defined, never past an example", () => {
  const { first, clone, hub } = origin();
  const second = clone("second");
  assert.deepEqual(one(first, "question", "Q"), { ids: [["Q-013"]], reserved: true, note: "" });
  assert.deepEqual(one(second, "question", "Q").ids, [["Q-014"]]);
  assert.deepEqual(one(first, "decision", "D-GM", { count: 3 }).ids, [["D-GM-008", "D-GM-009", "D-GM-010"]]);
  assert.deepEqual(reserve(second, config, [want("finding", "SEC"), want("finding", "E2E", { count: 2 }), want("story", "GM"), want("chunk", "")]).ids, [["SEC-041"], ["E2E-004", "E2E-005"], ["GM-01"], ["1"]], "a dropped finding's number is not used again");
  assert.deepEqual(JSON.parse(git(hub, "show", `${COUNTER}:ids.json`)), { "": 1, "D-GM": 10, E2E: 5, GM: 1, Q: 14, SEC: 41 });
  assert.equal(git(hub, "for-each-ref", "--format=%(refname)"), `refs/heads/main\n${COUNTER}`, "one ref, no branch");
  assert.equal(git(second, "for-each-ref", "--format=%(refname)", "refs/wf"), "refs/wf/known", "nothing left over from the read");
  assert.doesNotMatch(git(hub, "log", "--format=%an %ae %cn %ce", COUNTER), /\bt@t\b/, "no one's name goes in");
});

test("a number taken by hand counts, on origin's branch, on a local one, and uncommitted in another worktree", () => {
  const { top, first, clone } = origin();
  const second = clone("second");
  git(second, "checkout", "-q", "-b", "theirs");
  put(second, QUESTIONS, "| Q-020 | By hand? |\n");
  git(second, "commit", "-qam", "by hand");
  git(second, "push", "-q", "origin", "theirs");
  assert.deepEqual(one(first, "question", "Q").ids, [["Q-021"]], "fetched as it reserves");
  git(first, "worktree", "add", "-q", "-b", "side", join(top, "side"));
  put(join(top, "side"), QUESTIONS, "| Q-030 | Not committed? |\n");
  assert.deepEqual(one(first, "question", "Q").ids, [["Q-031"]]);
});

test("many at once each get their own", { timeout: 120_000 }, async () => {
  const { clone } = origin();
  const roots = [1, 2, 3, 4].map((n) => clone(`c${n}`));
  const script = `import { reserve, want } from ${JSON.stringify(RESERVE)}; const c = JSON.parse(process.argv[2]); for (let i = 0; i < 3; i++) { const r = reserve(process.argv[1], c, [want("question", "Q", { count: 2 })], { tryFor: 60000 }); console.log(r.reserved, ...r.ids[0]); }`;
  const outs = await Promise.all(
    roots.map(
      (root) =>
        new Promise((resolve, reject) => {
          const child = spawn(process.execPath, ["--input-type=module", "-e", script, root, JSON.stringify(config)], { stdio: ["ignore", "pipe", "inherit"] });
          let out = "";
          child.stdout.on("data", (chunk) => (out += chunk));
          child.on("error", reject).on("close", () => resolve(out));
        }),
    ),
  );
  const lines = outs.join("").trim().split("\n");
  assert.ok(lines.every((line) => line.startsWith("true ")), outs.join(""));
  const ids = lines.flatMap((line) => line.split(" ").slice(1));
  assert.equal(ids.length, 24);
  assert.equal(new Set(ids).size, 24, "no number twice");
});

test("two runs in the same second write two commits, so only one push can be in", () => {
  const { first, hub, clone } = origin();
  const second = clone("second");
  const now = "1766400000 +0000";
  const was = [process.env.GIT_AUTHOR_DATE, process.env.GIT_COMMITTER_DATE];
  Object.assign(process.env, { GIT_AUTHOR_DATE: now, GIT_COMMITTER_DATE: now });
  try {
    one(first, "question", "Q");
    const a = git(hub, "rev-parse", COUNTER);
    git(hub, "update-ref", "-d", COUNTER);
    one(second, "question", "Q");
    assert.notEqual(git(hub, "rev-parse", COUNTER), a);
  } finally {
    ["GIT_AUTHOR_DATE", "GIT_COMMITTER_DATE"].forEach((name, i) => (was[i] === undefined ? delete process.env[name] : (process.env[name] = was[i])));
  }
});

test("without the counter it takes the next in sight and says so: no way to push, none to reach, or a counter it cannot read", { skip: process.platform === "win32" && "an update hook is a shell script" }, () => {
  const { first, hub, top } = origin();
  one(first, "question", "Q", { count: 5 });
  const hook = join(hub, "hooks", "pre-receive");
  put(hub, "hooks/pre-receive", "#!/bin/sh\necho no pushing here >&2\nexit 1\n");
  chmodSync(hook, 0o755);
  const refused = one(first, "question", "Q");
  assert.deepEqual([refused.ids, refused.reserved], [[["Q-018"]], false]);
  assert.match(refused.note, /^Q-018 is not reserved \(\[remote rejected\] \(pre-receive hook declined\)\), so another branch could take the same\. Run npx wf id --clashes before the pull request\.$/);
  git(first, "remote", "set-url", "origin", join(top, "gone.git"));
  const offline = one(first, "question", "Q");
  assert.deepEqual([offline.ids, offline.reserved], [[["Q-018"]], false], "past the last counter this clone read");
  git(first, "remote", "set-url", "origin", hub);
  git(hub, "update-ref", COUNTER, "main");
  const wrong = one(first, "question", "Q");
  assert.deepEqual([wrong.ids, wrong.reserved], [[["Q-018"]], false]);
  assert.match(wrong.note, /refs\/wf\/ids on origin does not hold a counter/);
});

test("with no origin, or ids.shared off, it says nothing and pushes nothing", () => {
  const { first, hub } = origin();
  const off = reserve(first, merge(config, { ids: { shared: false } }), [want("question", "Q")]);
  assert.deepEqual(off, { ids: [["Q-013"]], reserved: false, note: "" });
  assert.equal(git(hub, "for-each-ref", "refs/wf"), "");
  git(first, "remote", "remove", "origin");
  assert.deepEqual(one(first, "question", "Q"), { ids: [["Q-013"]], reserved: false, note: "" });
  const bare = mkdtempSync(join(tmpdir(), "wf-reserve-none-"));
  assert.deepEqual(one(bare, "question", "Q", { next: 4 }).ids, [["Q-004"]], "outside a repository, the caller's own next");
});

test("a project's pre-push hook does not run, and its tags stay here", { skip: process.platform === "win32" && "a hook is a shell script" }, () => {
  const { first, hub } = origin();
  put(first, ".git/hooks/pre-push", "#!/bin/sh\nexit 1\n");
  chmodSync(join(first, ".git/hooks/pre-push"), 0o755);
  git(first, "config", "push.followTags", "true");
  git(first, "tag", "-a", "v1", "-m", "v1");
  assert.equal(one(first, "question", "Q").reserved, true);
  assert.equal(git(hub, "tag"), "");
});

test("only a counter that moved is tried again", () => {
  assert.ok(moved("!\tabc:refs/wf/ids\t[rejected] (stale info)\nDone"));
  assert.ok(moved("!\tabc:refs/wf/ids\t[remote rejected] (cannot lock ref 'refs/wf/ids': is at 1 but expected 2)"));
  for (const out of ["!\tabc:refs/wf/ids\t[remote rejected] (pre-receive hook declined)", "!\tabc:refs/wf/ids\t[remote rejected] (permission denied)", ""]) assert.ok(!moved(out), out);
});

test("a batch reserves once for all it expects, and one more alone", () => {
  const { first, hub } = origin();
  const take = idBatch(first, config, () => [want("question", "Q", { count: 2 }), want("decision", "D-GM")]);
  assert.deepEqual([take("question", "Q", 13), take("decision", "D-GM", 8), take("question", "Q", 14)], ["Q-013", "D-GM-008", "Q-014"]);
  assert.equal(git(hub, "rev-list", "--count", COUNTER), "1");
  assert.equal(take("question", "Q", 15), "Q-015");
  assert.equal(git(hub, "rev-list", "--count", COUNTER), "2");
});

test("wf decision add takes its ID from the counter, and a refused one takes none", () => {
  const { first, clone, hub } = origin();
  const second = clone("second");
  assert.throws(() => addDecision(first, config, "uplink", "word ".repeat(31), "Why.", "2026-12-22"), /31 words/);
  assert.equal(git(hub, "for-each-ref", "refs/wf"), "");
  assert.equal(addDecision(first, config, "uplink", "One.", "Why.", "2026-12-22"), "D-GM-008");
  assert.equal(addDecision(second, config, "uplink", "Two.", "Why.", "2026-12-22"), "D-GM-009");
});

test("wf id next reserves what is written by hand, in the project's own form", () => {
  const { first } = origin();
  put(first, ".workflow/config.json", JSON.stringify({ project: "P", areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }] }));
  const wf = (...args) => {
    try {
      return execFileSync(process.execPath, [fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url)), "id", "next", ...args], { cwd: first, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      return `${err.status}: ${err.stdout}`;
    }
  };
  assert.equal(wf("story", "uplink", "--count", "2"), "GM-01\nGM-02\n");
  assert.equal(wf("work", "GM"), "W-GM-01\n");
  assert.equal(wf("chunk"), "CH-01\n");
  put(first, "docs/log/build-order.md", "| Chunk | Title | Status |\n| --- | --- | --- |\n| 37n | Search | Not started |\n");
  assert.equal(wf("chunk"), "38\n", "a project whose chunks carry no letters");
  assert.equal(wf("finding", "SEC"), "SEC-041\n");
  for (const bad of [[], ["story"], ["chunk", "uplink"], ["nope", "GM"], ["question", "--count", "0"], ["story", "uplink", "more"]]) assert.match(wf(...bad), /^2: Usage: wf id next/, bad.join(" "));
  appendFileSync(join(first, QUESTIONS), "| Q-050 | By hand? |\n");
  assert.equal(wf("question"), "Q-051\n");
});

test("a remote that wants a password is not reached, and no window asks for one", { skip: process.platform === "win32" && "the stand-in for the window is a shell script" }, async () => {
  const { first, top } = origin();
  const server = createServer((req, res) => res.writeHead(401, { "WWW-Authenticate": "Basic realm=x" }).end()).listen(0, "127.0.0.1");
  await once(server, "listening");
  const asked = join(top, "asked");
  put(top, "askpass.sh", `#!/bin/sh\ntouch "${asked}"\necho x\n`);
  chmodSync(join(top, "askpass.sh"), 0o755);
  git(first, "remote", "set-url", "origin", `http://someone@127.0.0.1:${server.address().port}/x.git`);
  git(first, "config", "core.askPass", join(top, "askpass.sh"));
  git(first, "config", "credential.helper", "");
  // In a process of its own, since the server answers from this one.
  const script = `import { reserve, want } from ${JSON.stringify(RESERVE)}; const r = reserve(process.argv[1], JSON.parse(process.argv[2]), [want("question", "Q")]); console.log(r.reserved, r.ids[0][0], r.note);`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script, first, JSON.stringify(config)], { env: { ...process.env, GIT_ASKPASS: join(top, "askpass.sh"), SSH_ASKPASS: join(top, "askpass.sh") }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  await once(child, "close");
  server.close();
  assert.match(out, /^false Q-013 Q-013 is not reserved \(/);
  assert.ok(!existsSync(asked), "nothing asked for a password");
});

test("a slip in a file, or a name no counter keeps, never breaks the counter for everyone", () => {
  const { first, hub } = origin();
  put(first, QUESTIONS, "| Q-012 | A question? |\n| Q-9999999 | A slip? |\n");
  assert.deepEqual(one(first, "question", "Q"), { ids: [["Q-013"]], reserved: true, note: "" }, "a slip is not the last of a series");
  const long = one(first, "finding", "A".repeat(41));
  assert.equal(long.reserved, false);
  assert.match(long.note, /is no ID the counter keeps/);
  assert.equal(one(first, "question", "Q", { next: 10_000_000 }).reserved, false);
  assert.equal(one(first, "question", "Q").ids[0][0], "Q-014", "still read and moved on");
  assert.deepEqual(JSON.parse(git(hub, "show", `${COUNTER}:ids.json`)), { Q: 14 });
});

test("a counter deleted on origin starts past the last this clone read", () => {
  const { first, hub } = origin();
  one(first, "question", "Q", { count: 5 });
  git(hub, "update-ref", "-d", COUNTER);
  assert.deepEqual(one(first, "question", "Q"), { ids: [["Q-018"]], reserved: true, note: "" });
});

test("with submodules searched by default it still reads, and with nothing to read it gives no ID", () => {
  const { first } = origin();
  git(first, "config", "submodule.recurse", "true");
  assert.deepEqual(one(first, "question", "Q").ids, [["Q-013"]]);
  const none = mkdtempSync(join(tmpdir(), "wf-reserve-unread-"));
  assert.throws(() => one(none, "question", "Q"), /cannot tell which IDs are taken: .*not a git repository/);
});

test("dates and years in a build order are no chunks", () => {
  const { first } = origin();
  put(first, "docs/log/build-order.md", "| Date | What |\n| --- | --- |\n| 2026-12-01 | Began |\n\n| Chunk | Status |\n| --- | --- |\n| 37n. Search | x |\n| `36b2-fe` | x |\n");
  assert.deepEqual(one(first, "chunk", "").ids, [["38"]]);
});

test("a token in origin's address is never printed", () => {
  const { first } = origin();
  git(first, "remote", "set-url", "origin", "http://ghp_madeup@127.0.0.1:1/x.git");
  const { note } = one(first, "question", "Q");
  assert.match(note, /127\.0\.0\.1/);
  assert.doesNotMatch(note, /ghp_madeup/);
});

test("a fork pushed to has no shared counter, and says so at once; one repository by two addresses does", () => {
  const { first, top, hub } = origin();
  git(top, "init", "-q", "--bare", "fork.git");
  git(first, "remote", "set-url", "--push", "origin", join(top, "fork.git"));
  const began = Date.now();
  assert.match(one(first, "question", "Q").note, /origin is pushed to another place than it is fetched from/);
  assert.ok(Date.now() - began < 10_000);
  assert.equal(git(hub, "for-each-ref", "refs/wf"), "");
  for (const [a, b, same] of [
    ["https://github.com/o/r.git", "git@github.com:o/r.git", true],
    ["https://github.com/o/r", "ssh://git@github.com/O/r.git/", true],
    ["https://github.com/o/r.git", "git@github.com:me/r.git", false],
    ["https://github.com/o/r.git", "https://gitlab.com/o/r.git", false],
  ]) assert.equal(onePlace(a, b), same, `${a} ${b}`);
});

test("decisions added at once in one checkout all land in the file", { timeout: 120_000 }, async () => {
  const { first } = origin();
  const script = `import { addDecision } from ${JSON.stringify(new URL("../lib/logs/decisions.mjs", import.meta.url).href)}; addDecision(process.argv[1], JSON.parse(process.argv[2]), "uplink", process.argv[3], "Why.", "2026-12-22");`;
  await Promise.all(["One.", "Two.", "Three."].map((words) => once(spawn(process.execPath, ["--input-type=module", "-e", script, first, JSON.stringify(config), words], { stdio: "inherit" }), "close")));
  const kept = rows(readFileSync(join(first, DECISIONS), "utf8"));
  assert.deepEqual(kept.map((row) => row.decision).sort(), ["One.", "Something", "Three.", "Two."]);
  assert.equal(new Set(kept.map((row) => row.id)).size, 4);
});

test("a number taken in a merge's own lines counts, and one dropped since on another branch", () => {
  const { first } = origin();
  git(first, "checkout", "-q", "-b", "a");
  put(first, QUESTIONS, "| Q-020 | One side? |\n");
  git(first, "commit", "-qam", "a");
  git(first, "checkout", "-q", "-b", "b", "HEAD~1");
  put(first, QUESTIONS, "| Q-021 | The other? |\n");
  git(first, "commit", "-qam", "b");
  assert.throws(() => git(first, "merge", "-q", "a"));
  put(first, QUESTIONS, "| Q-040 | Settled in the merge? |\n");
  git(first, "commit", "-qam", "merge");
  git(first, "checkout", "-q", "--detach", "origin/main");
  assert.deepEqual(one(first, "question", "Q").ids, [["Q-041"]]);
});

/** Run reserve with a git in front of the real one that hangs or fails as `body`, a shell script's lines, says. */
function withGit(body, run) {
  const bin = mkdtempSync(join(tmpdir(), "wf-reserve-git-"));
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  put(bin, "git", `#!/bin/sh\necho "$*" >> "${bin}/log"\n${body}\nexec "${real}" "$@"\n`);
  chmodSync(join(bin, "git"), 0o755);
  const was = process.env.PATH;
  process.env.PATH = `${bin}:${was}`;
  try {
    return { ...run(), ran: readFileSync(join(bin, "log"), "utf8").split("\n") };
  } finally {
    process.env.PATH = was;
  }
}
const noSh = { skip: process.platform === "win32" && "the stand-in for git is a shell script" };

test("branches that cannot be read are tried once: a series the counter holds is still reserved, with a warning, another is not", noSh, () => {
  const { first } = origin();
  one(first, "question", "Q");
  const held = withGit('[ "$1" = grep ] && { echo broken >&2; exit 2; }', () => one(first, "question", "Q"));
  assert.deepEqual([held.ids, held.reserved], [[["Q-014"]], true]);
  assert.match(held.note, /^The branches could not be read \(git grep failed: broken\)/);
  const other = withGit('[ "$1" = grep ] && { echo broken >&2; exit 2; }', () => one(first, "decision", "D-GM", { next: 8 }));
  assert.deepEqual([other.ids, other.reserved], [[["D-GM-008"]], false]);
  assert.equal(other.ran.filter((line) => line.startsWith("grep")).length, 1);
});

test("an origin too slow for its branches still gives the counter, and says the branches are old", { ...noSh, timeout: 60_000 }, () => {
  const { first } = origin();
  // The first branch fetch hangs until its limit, 15 seconds; the longer one after it fails at once.
  const slow = withGit('case "$*" in fetch*refs/heads*) n=$(grep -c "fetch.*refs/heads" "$(dirname "$0")/log"); [ "$n" = 1 ] && exec sleep 30; exit 1;; esac', () => one(first, "question", "Q"));
  assert.deepEqual([slow.ids, slow.reserved], [[["Q-013"]], true]);
  assert.match(slow.note, /^Origin's branches took too long to fetch/);
});
