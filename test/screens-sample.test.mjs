// The sample run: a short list from the deep list that the agent picked,
// read from a file, checked, offered on the choice page, and marked as a
// look and not the chunk-end review (docs/design/screen-runs.md).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalize } from "../lib/ask/spec.mjs";
import { choose } from "../lib/choose/index.mjs";
import { screensSpec } from "../lib/choose/screens.mjs";
import { merge, valueProblems } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { runContext } from "../lib/screens/context.mjs";
import { screens, unacceptedReview } from "../lib/screens/run.mjs";
import { checkedSample, readSample, sampleFile, sampleProblems, sampleWords } from "../lib/screens/sample.mjs";
import { recordDir, statePath, writeState } from "../lib/screens/state.mjs";

test("a sample file is one screen a line under lines that say why, in a plain path inside the project", () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wf-sample-file-")));
  const root = join(top, "project");
  mkdirSync(join(root, ".cache"), { recursive: true });
  writeFileSync(join(root, ".cache/sample.txt"), `first\n# The list pages, which use the changed styles\n  uplink-move  \ndownlink-requests\n\n## Settings\nsettings-general\nuplink-move\n# A group with nothing under it\n# ${"w".repeat(250)}\nlong-reason\n`);
  assert.equal(sampleFile(["--deep"]), null, "no sample asked for");
  assert.equal(sampleFile(["--sample", "@.cache/sample.txt", "--show", "virtual"]), ".cache/sample.txt");
  for (const bad of [[], ["sample.txt"], ["@"], ["@/etc/passwd"], ["@../outside.txt"], ["@a/../../b"], ["@a b.txt"], ["@a;rm.txt"], ["@$(x)"], ["@-rf"], [`@${"a".repeat(201)}`]]) {
    assert.throws(() => sampleFile(["--sample", ...bad]), /usage: --sample @<file>/, JSON.stringify(bad));
  }
  assert.deepEqual(readSample(root, ".cache/sample.txt"), {
    file: ".cache/sample.txt",
    groups: [
      { why: "", names: ["first"] },
      { why: "The list pages, which use the changed styles", names: ["uplink-move", "downlink-requests"] },
      { why: "Settings", names: ["settings-general"] },
      { why: "w".repeat(200), names: ["long-reason"] },
    ],
    names: ["first", "uplink-move", "downlink-requests", "settings-general", "long-reason"],
  }, "a name is taken once, a reason with no name under it goes, a name before any reason has none, and a reason is cut at 200 characters");
  assert.throws(() => readSample(root, "none.txt"), /the sample none\.txt cannot be read; usage/);
  // A link that leads out of the project is not read, and a file too large to be a pick is not one.
  writeFileSync(join(top, "outside.txt"), "a\n");
  symlinkSync(join(top, "outside.txt"), join(root, "link.txt"));
  assert.throws(() => readSample(root, "link.txt"), /cannot be read: it is outside the project/);
  writeFileSync(join(root, "big.txt"), "a\n".repeat(40_000));
  assert.throws(() => readSample(root, "big.txt"), /cannot be read: it is over 64 KB/);
  // What is not a regular file is refused before any read could wait on it: a folder, and a pipe with no writer.
  mkdirSync(join(root, "folder"));
  assert.throws(() => readSample(root, "folder"), /cannot be read: it is not a file/);
  if (process.platform !== "win32") {
    execFileSync("mkfifo", [join(root, "pipe")]);
    assert.throws(() => readSample(root, "pipe"), /cannot be read: it is not a file/);
  }

  const deep = new Map([["first", []], ["uplink-move", []], ["downlink-requests", []], ["settings-general", []], ["long-reason", []]]);
  const sample = readSample(root, ".cache/sample.txt");
  const known = new Set([...deep.keys(), "a", "b", "c", "d", "e", "f"]);
  assert.deepEqual(sampleProblems(sample, deep, 24, known), []);
  assert.deepEqual(sampleProblems(sample, deep, 3, known), ["it names 5 screens, over screens.sample, 3"]);
  assert.deepEqual(sampleProblems({ names: [] }, deep, 24, known), ["it names no screen"]);
  const off = { names: ["first", "a", "b", "c", "d", "e", "f"] };
  assert.deepEqual(sampleProblems(off, deep, 24, known), ["not on the deep list: a, b, c, d, e, and 1 more (npx wf screens scope --names deep lists it)"], "a sample never shoots a screen that is not due");
  assert.throws(() => checkedSample(root, ".cache/sample.txt", new Map([["first", []]]), 2, known), /the sample \.cache\/sample\.txt is not right: it names 5 screens, over screens\.sample, 2; not on the deep list: uplink-move, downlink-requests, settings-general, long-reason/);
  // A file that is no sample, named by mistake: its lines are counted, never said back.
  writeFileSync(join(root, ".env"), "API_KEY=sk-live-123\nDB_PASSWORD=hunter2\n");
  const refused = (() => { try { checkedSample(root, ".env", deep, 24, known); return ""; } catch (err) { return err.message; } })();
  assert.equal(refused, "the sample .env is not right: 2 of its lines are no screen of this project (a line is a screen's name, or starts with # and says why)");
  assert.doesNotMatch(refused, /sk-live|hunter2|API_KEY/);
  rmSync(top, { recursive: true, force: true });
});

test("a sample run says what its pictures show, and that the rest are still due", () => {
  assert.equal(sampleWords({ picked: 24, shot: 24, changed: 0, left: 395, targeted: false }), "None of the 24 sampled screens changed. That is a look, not a list: the other 395 screens on the deep list were not shot, and are still due until npx wf screens --deep takes them.");
  assert.match(sampleWords({ picked: 24, shot: 24, changed: 0, left: 395, targeted: true }), /still due until npx wf screens --deep takes them; npx wf screens --targeted is the next look, at the screens the change was traced to\.$/, "only a deep run takes every screen left");
  assert.match(sampleWords({ picked: 24, shot: 24, changed: 3, left: 395, targeted: true }), /^3 of the 24 sampled screens changed, so the change moves screens: run npx wf screens --targeted before accepting anything/);
  assert.match(sampleWords({ picked: 24, shot: 22, changed: 3, left: 397, targeted: false }), /^The sample is not whole: 2 of its 24 screens were not shot, so it says nothing yet\. Mend what failed and run it again, or run npx wf screens --deep\.$/, "a screen that failed or could not be reached comes first");
  assert.match(sampleWords({ picked: 1, shot: 0, changed: 0, left: 9, targeted: false }), /1 of its 1 screens was not shot/, "a sample that shot nothing never says none changed");
});

test("screens.sample is a whole number of screens", () => {
  const check = (given) => valueProblems(merge(DEFAULTS, given), given);
  assert.equal(DEFAULTS.screens.sample, 24);
  assert.deepEqual(check({ screens: { sample: 12 } }), []);
  for (const bad of [0, -1, 2.5, 201, "24"]) assert.deepEqual(check({ screens: { sample: bad } }), [`screens.sample is a whole number from 1 to 200, not ${JSON.stringify(bad)}`]);
});

test("the agent's sample is a row on the choice page with its pick shown, never the advice, and its accept is not the chunk end's", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wf-sample-")));
  const root = join(top, "work");
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git(top, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(top, "clone", "-q", join(top, "origin.git"), root);
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs", sample: 3 } });
  const names = ["a", "b", "c", "d", "e"];
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${names.map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |\n`).join("")}`);
  writeFileSync(join(root, ".gitignore"), ".cache/\n");
  // The tokens reach every screen but e, which is not due: each screen is listed while the tokens changed since its mark.
  writeFileSync(join(root, "scope.mjs"), 'import { execFileSync } from "node:child_process";\nexport const lists = ({ root, state, screens }) => {\n  const changed = execFileSync("git", ["diff", "--name-only", state.deep], { cwd: root, encoding: "utf8" }).includes("tokens.css");\n  return { light: new Map(), deep: new Map(changed ? screens.filter((s) => s.name !== "e").map((s) => [s.name, ["src/tokens.css"]]) : []) };\n};\n');
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src/tokens.css"), ":root { --gap: 4px; }\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "one");
  const marked = git(root, "rev-parse", "HEAD");
  writeFileSync(join(root, "src/tokens.css"), ":root { --gap: 8px; }\n");
  git(root, "commit", "-qam", "the tokens change");
  git(root, "push", "-q", "origin", "main");
  mkdirSync(recordDir(root), { recursive: true });
  const head = git(root, "rev-parse", "HEAD");
  writeFileSync(join(recordDir(root), "accepted.json"), JSON.stringify(Object.fromEntries(names.map((name) => [name, { "wide-default": "h" }]))));
  const deferred = { count: 2, at: head.slice(0, 7) };
  writeState({ version: 2, marks: Object.fromEntries(names.map((name) => [name, { "wide-default": marked }])), last: null, deferred }, statePath(root));
  const say = async (...args) => {
    const lines = [];
    const log = console.log;
    console.log = (line) => lines.push(String(line));
    try {
      await screens(root, config, args);
    } finally {
      console.log = log;
    }
    return lines.join("\n");
  };
  mkdirSync(join(root, ".cache/screens"), { recursive: true });
  const pick = (text) => writeFileSync(join(root, ".cache/screens/sample.txt"), text);
  const asked = ["--sample", "@.cache/screens/sample.txt"];

  // With no sample named, the page is as it was.
  assert.deepEqual((await screensSpec(root, config)).runs.map((run) => run.id), ["deep", "defer"]);

  pick("# The pages with a list, where a token change shows first\na\nb\n# The one dialog\nc\n");
  const page = await screensSpec(root, config, asked);
  assert.deepEqual(page.runs.map((run) => run.id), ["sample", "deep", "defer"]);
  const row = page.runs[0];
  assert.equal(row.command, "npx wf screens --sample @.cache/screens/sample.txt");
  assert.match(row.why, /^3 screens the agent picked, from 2 groups, shown below; a look, not a list: leaves 1 due$/);
  assert.equal(page.recommended, "deep", "a sample is never the kit's advice");
  assert.ok(page.modifiers.find((m) => m.id === "show").runs.includes("sample"), "where the apps show is its option too");
  const table = page.blocks.find((block) => block.type === "table");
  assert.deepEqual(table.rows, [["The pages with a list, where a token change shows first", "a"], ["", "b"], ["The one dialog", "c"]], "the whole pick is shown, a row a screen, to read before sending");
  assert.deepEqual(normalize(page).problems, [], "the page builds as it is");
  // wf choose passes what follows the point on.
  const out = [];
  assert.equal(await choose(root, config, ["screens", ...asked], (line) => out.push(line)), 0);
  assert.deepEqual(JSON.parse(out.join("\n")).runs.map((run) => run.id), ["sample", "deep", "defer"]);

  // A sample that is not right offers nothing and shoots nothing: a screen not due, more than the cap, or an odd path.
  pick("a\ne\n");
  await assert.rejects(screensSpec(root, config, asked), /is not right: not on the deep list: e /);
  await assert.rejects(say(...asked, "--force"), /is not right: not on the deep list: e /);
  pick("a\nb\nc\nd\n");
  await assert.rejects(screensSpec(root, config, asked), /it names 4 screens, over screens\.sample, 3/);
  await assert.rejects(screensSpec(root, config, ["--sample", "@../sample.txt"]), /usage: --sample @<file>/);
  await assert.rejects(say("--sample", "--force"), /usage: --sample @<file>/);
  // A mistyped word is refused, not dropped: the page would come with no Sample row and no word why.
  await assert.rejects(screensSpec(root, config, ["--samples", "@.cache/screens/sample.txt"]), /usage: wf choose screens \[--sample @<file>\]/);
  const warned = [];
  assert.equal(await choose(root, config, ["review", ...asked], () => {}, (line) => warned.push(line)), 2);
  assert.match(warned.join("\n"), /wf choose review takes no more words; got 2/);
  // A sample is its own list: an area would shoot part of it. Nor does it shoot over a chunk-end run not yet accepted.
  pick("a\nb\n");
  await assert.rejects(say(...asked, "--area", "app", "--force"), /--area does not go with --sample/);
  const open = join(root, ".cache/screens/latest");
  mkdirSync(open, { recursive: true });
  writeFileSync(join(open, "hashes.json"), JSON.stringify({ a: { "wide-default": "x" }, c: { "wide-default": "x" } }));
  writeFileSync(join(open, "run.json"), JSON.stringify({ mode: "deep", shots: ["wide-default"], at: head, failed: 0, unreached: [] }));
  await assert.rejects(say(...asked, "--force"), /the last run is a deep run with 2 screens not yet accepted/);

  // Accepted, a sample marks what it shot and nothing more: it is not the last run, and the deferral stands.
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  writeFileSync(join(latest, "hashes.json"), JSON.stringify({ a: { "wide-default": "h" }, b: { "wide-default": "h" } }));
  writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: "sample", shots: ["wide-default"], at: head, failed: 0, unreached: [] }));
  assert.deepEqual(unacceptedReview(runContext(root, config)), { mode: "sample", count: 2 }, "not shot over by a run by name");
  const accepted = await say("--accept");
  assert.match(accepted, /Marked 2 screens at .{7}\.\nA sample is a look, not the chunk-end review: the screens it left are still due, and a deferral stands\./);
  const state = JSON.parse(readFileSync(statePath(root), "utf8"));
  assert.deepEqual(state.deferred, deferred);
  assert.equal(state.last, null);
  assert.equal(await say("scope", "--names", "deep"), "c\nd", "the screens it shot left the deep list, and the ones it did not are still on it");
  rmSync(top, { recursive: true, force: true });
});
