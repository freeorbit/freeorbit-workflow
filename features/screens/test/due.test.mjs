// The screen review's lists and times as plain rules, and the choice page
// and `scope` lines made from them: what shared code is, and how long a run
// takes (docs/features/screen-runs.md). The runs themselves are in screens.test.mjs, the accept in accept.test.mjs,
// and `scope` and the lists from a real record in scope.test.mjs.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { screensAdvice, screensSpec } from "../choose.mjs";
import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { dueLists, leftByLight, NEVER_WHY, sharedSplit } from "../lib/due.mjs";
import { runContext } from "../lib/context.mjs";
import { screens, unacceptedReview } from "../lib/run.mjs";
import { recordDir, statePath, writeState } from "../lib/state.mjs";
import { keepTime, minutesFor, paceOf, paceWords, readTimes } from "../lib/times.mjs";

test("shared code is split into what every screen shows and what several places import", () => {
  const names = ["a", "b", "c", "d", "e"];
  // The shell reaches all five; the card, three of them; one is on the light list, and one only waits.
  const deep = new Map([["a", ["shell.tsx", "card.tsx"]], ["b", ["shell.tsx", "card.tsx"]], ["c", ["shell.tsx", "card.tsx", "c.tsx"]], ["d", ["shell.tsx"]], ["e", ["shell.tsx", NEVER_WHY]]]);
  const light = new Map([["c", ["c.tsx"]]]);
  assert.deepEqual(sharedSplit(light, deep, names.length), { every: { screens: 2, files: ["shell.tsx"] }, several: { screens: 2, files: ["card.tsx"], reach: 3, reachOf: { "card.tsx": 3 } } }, "the two add up to what only shared code reaches, and a run of the card's screens would take three");
  assert.equal(leftByLight(light, deep).shared, 4);
  // A file that reaches the only screens due, but not every screen of the project, is several places'.
  assert.deepEqual(sharedSplit(new Map(), new Map([["a", ["card.tsx"]], ["b", ["card.tsx"]]]), 5), { every: { screens: 0, files: [] }, several: { screens: 2, files: ["card.tsx"], reach: 2, reachOf: { "card.tsx": 2 } } });
  assert.deepEqual(Object.entries(sharedSplit(new Map(), new Map([["a", ["narrow.tsx", "wide.tsx"]], ["b", ["wide.tsx"]], ["c", ["wide.tsx"]]]), 9).several.reachOf), [["wide.tsx", 3], ["narrow.tsx", 1]], "the file that reaches most comes first");
  assert.deepEqual(sharedSplit(new Map(), new Map([["a", [NEVER_WHY]], ["b", ["x.tsx", "left out of an accept"]]]), 2), { every: { screens: 0, files: [] }, several: { screens: 0, files: [], reach: 0, reachOf: {} } }, "a screen that only waits, or was left out of an accept, is neither");
});

test("a review run's time is kept only from a run that says how long the next takes", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-screens-times-"));
  const run = { screens: 310, ms: 310 * 5400, jobs: 3, show: "virtual", now: new Date("2026-12-06T10:00:00Z") };
  assert.deepEqual(paceOf(readTimes(root)), { seconds: 3, measured: false });
  assert.equal(minutesFor(419, paceOf(readTimes(root))), 21);
  const none = [
    ["a short run, mostly the apps starting", { ...run, screens: 4, ms: 60_000 }],
    ["a run with a screen that failed, which stops early or waits out a timeout", { ...run, ms: 30_000, failed: 310 }],
    ["one failed screen", { ...run, failed: 1 }],
    ["a run that took more than Default, at another pace", { ...run, shots: ["wide-default", "wide-stress"] }],
    ["a run of another picture", { ...run, shots: ["narrow-default"] }],
    ["a run that took no time", { ...run, ms: 0 }],
  ];
  for (const [what, each] of none) {
    assert.equal(keepTime(root, each), null, what);
    assert.deepEqual(readTimes(root), {}, what);
  }
  assert.deepEqual(keepTime(root, run), { seconds: 5.4, jobs: 3, show: "virtual", screens: 310, at: "2026-12-06T10:00:00.000Z" });
  const pace = paceOf(readTimes(root));
  assert.deepEqual(pace, { seconds: 5.4, measured: true, jobs: 3, show: "virtual", screens: 310 });
  assert.equal(minutesFor(419, pace), 38);
  assert.equal(minutesFor(0, pace), 0);
  assert.equal(paceWords(pace), "as the last review run went: 5.4 s a screen, 3 at once");
  // A folder where the file should be: the time is not kept, and the run goes on.
  const blocked = mkdtempSync(join(tmpdir(), "wf-screens-times-"));
  mkdirSync(join(blocked, ".cache/screens/times.json"), { recursive: true });
  assert.equal(keepTime(blocked, run), null);
});

test("a kept time is read as text from outside: only what the kit writes is used or shown", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-screens-times-"));
  mkdirSync(join(root, ".cache/screens"), { recursive: true });
  const read = (text) => {
    writeFileSync(join(root, ".cache/screens/times.json"), text);
    return paceOf(readTimes(root));
  };
  const guess = { seconds: 3, measured: false };
  for (const text of ["not json", "[]", "{}", '{"review":null}', '{"review":{"seconds":"5"}}', '{"review":{"seconds":0}}', '{"review":{"seconds":-2}}', '{"review":{"seconds":99999}}']) assert.deepEqual(read(text), guess, text);
  const odd = read(JSON.stringify({ review: { seconds: 1.2345678901234567, jobs: "4\u001b[31m at once; run this", show: "everywhere", screens: -1 } }));
  assert.deepEqual(odd, { seconds: 1.2, measured: true, jobs: undefined, show: undefined, screens: undefined }, "the seconds rounded, and the rest dropped");
  assert.equal(paceWords(odd), "as the last review run went: 1.2 s a screen");
  assert.equal(read('{"review":{"seconds":5,"jobs":17}}').jobs, undefined, "more apps at once than a run takes");
});

test("the choice page and scope say which shared files reach every screen and which only some, the widest first", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wf-shared-")));
  const root = join(top, "work");
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git(top, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(top, "clone", "-q", join(top, "origin.git"), root);
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }, { id: "up", prefix: "UP", docs: "docs/up" }], screens: { scope: "scope.mjs" } });
  const names = ["a", "b", "c", "d"];
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${names.map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |\n`).join("")}`);
  writeFileSync(join(root, ".gitignore"), ".cache/\n");
  // The shell reaches every screen, the card three of them, and the badge one of those; nothing is reached in one place only.
  writeFileSync(join(root, "scope.mjs"), 'export const lists = ({ screens }) => ({ light: new Map(), deep: new Map(screens.map((s) => [s.name, ["src/shell/Shell.tsx", ...(s.name === "d" ? [] : ["src/kit/Card.tsx"]), ...(s.name === "a" ? ["src/kit/Badge.tsx"] : [])]])) });\n');
  git(root, "add", ".");
  git(root, "commit", "-qm", "one");
  git(root, "push", "-q", "origin", "main");
  mkdirSync(recordDir(root), { recursive: true });
  const head = git(root, "rev-parse", "HEAD");
  writeFileSync(join(recordDir(root), "accepted.json"), JSON.stringify(Object.fromEntries(names.map((name) => [name, { "wide-default": "h" }]))));
  writeState({ version: 2, marks: Object.fromEntries(names.map((name) => [name, { "wide-default": head }])), last: null, deferred: { count: 0, at: null } }, statePath(root));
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

  const page = await screensSpec(root, config);
  const tiles = Object.fromEntries(page.blocks.find((block) => block.type === "stats").items.map((item) => [item.label, [item.value, item.note]]));
  assert.deepEqual(tiles["Every screen shows it"], ["1", "Shell.tsx"], "d, which only the shell reaches");
  assert.deepEqual(tiles["Several places import it"], ["3", "Card.tsx (3), Badge.tsx (1)"], "the file that reaches most is named first, with how many");
  assert.equal(tiles["Only through shared code"], undefined, "the one count gives way to the two");
  assert.deepEqual(page.runs.map((run) => run.id), ["deep", "defer"]);
  assert.match(page.intro, /The light list is empty, so there is no light run\./);

  const scope = await say("scope");
  assert.match(scope, /^ {2}every screen shows: src\/shell\/Shell\.tsx$/m);
  assert.match(scope, /^ {2}several places import, 3 screens in all: src\/kit\/Card\.tsx \(3\), src\/kit\/Badge\.tsx \(1\)$/m);
  assert.doesNotMatch(scope, /reached through/);
  // Under --area the files are still reckoned over every area, and the lines say so.
  assert.match(await say("scope", "--area", "app"), /^ {2}every screen shows, over every area: src\/shell\/Shell\.tsx$/m);
});

test("the targeted list is the light list and the deep screens the module says the changed part reaches, and null with no such module", async () => {
  const names = ["a", "b", "c", "d", "held"];
  const light = new Map([["a", ["a.tsx"]]]);
  const deep = new Map([["b", ["card.css"]], ["c", ["card.css"]], ["d", ["tokens.css"]], ["held", ["card.css"]]]);
  const lists = (more) => dueLists(names, { marks: {}, pending: ["held"] }, ["wide-default"], async () => ({ light, deep, ...more }));
  const plain = await lists({});
  assert.equal(plain.targeted, null, "a module that gives none has no targeted list");
  assert.deepEqual(plain.untraced, []);
  // The module placed the change in card.css on b alone, could not narrow tokens.css, and names a screen that is not due.
  const traced = await lists({ targeted: new Map([["b", ["card.css"]], ["held", ["card.css"]], ["stray", ["card.css"]]]), untraced: ["tokens.css", 7] });
  assert.deepEqual([...traced.targeted], [["a", ["a.tsx"]], ["b", ["card.css"]]], "the light list first; a screen the module does not list as due is never added, and one left out of an accept stays on the deep list only");
  assert.deepEqual(traced.untraced, ["tokens.css"]);
  assert.deepEqual([...traced.deep.keys()].sort(), ["a", "b", "c", "d", "held"], "the deep list is as it was");
  assert.deepEqual([...(await lists({ targeted: new Map() })).targeted.keys()], ["a"], "a trace that reaches nothing leaves the light list");
  assert.equal((await lists({ targeted: [["b", ["card.css"]]] })).targeted, null, "a list that is not a map is no list");
});

test("the page recommends a light, deep, or deferred run, and says why a screen never accepted needs a deep one", () => {
  // The deep list holds every screen due; the rest of it beyond the light list is what only shared code reaches.
  const screens = [[{ light: 0, deep: 0 }, "defer"], [{ light: 3, deep: 9 }, "deep"], [{ light: 0, deep: 9 }, "deep"], [{ light: 5, deep: 9 }, "light"], [{ light: 3, deep: 9, deepOnly: 1 }, "light"]];
  for (const [state, run] of screens) assert.equal(screensAdvice(state).run, run);
  const never = [
    [{ light: 0, deep: 22, waiting: 22 }, "deep", /only a deep run takes the 22 screens never accepted/],
    [{ light: 3, deep: 25, waiting: 22 }, "deep", /leaves 22 screens, at least as many as it takes, with 22 screens never accepted/],
    [{ light: 9, deep: 11, waiting: 2 }, "light", /leaves 2 screens never accepted.* for a deep run/],
  ];
  for (const [state, run, says] of never) {
    const advice = screensAdvice(state);
    assert.equal(advice.run, run);
    assert.match(advice.why, says);
    assert.doesNotMatch(advice.why, /shared code/, "never accepted is not blamed on shared code");
  }
  assert.match(screensAdvice({ light: 0, deep: 344, waiting: 22 }).why, /22 screens never accepted or with a lost mark, and the 322 screens shared code reached/);
});

test("a targeted run is recommended only when it stands in for a deep run that shared code alone asks for", () => {
  const rows = [
    ["traced to fewer screens", { light: 0, deep: 419, targeted: 12 }, "targeted", /^Shared code reaches 419 screens by file; the parts that changed show on 12\. A targeted run takes those, and leaves 407 screens due for a deep run\.$/],
    ["with a light list too, counted apart from shared code's", { light: 3, deep: 312, targeted: 40 }, "targeted", /Shared code reaches 309 screens by file; the parts that changed show on 37\. A targeted run takes those and the light list, and leaves 272 screens due/],
    ["screens left out of an accept, which only a deep run takes", { light: 0, deep: 10, shared: 4, waiting: 0, targeted: 2 }, "deep", /shared code reached screens on the deep list/],
    ["a list no longer than the light one", { light: 3, deep: 312, targeted: 3 }, "deep", /Shared code alone/],
    ["a file it could not trace", { light: 0, deep: 419, targeted: 12, untraced: 1 }, "deep", /shared code reached/],
    ["a screen that waits for an accept, which only a deep run takes", { light: 0, deep: 419, waiting: 5, targeted: 12 }, "deep", /never accepted/],
    ["no list from the module", { light: 0, deep: 419 }, "deep", /shared code reached/],
    ["a list as long as the deep one", { light: 0, deep: 9, targeted: 9 }, "deep", /shared code reached/],
    ["a light run was the advice", { light: 9, deep: 11, targeted: 10 }, "light", /one place/],
    ["nothing due", { light: 0, deep: 0, targeted: 0 }, "defer", /nothing to shoot/],
  ];
  for (const [what, state, run, says] of rows) {
    const advice = screensAdvice(state);
    assert.equal(advice.run, run, what);
    assert.match(advice.why, says, what);
  }
});

test("a project whose module traces a change gets a targeted run: on the page, in scope, and marked as a chunk-end run when accepted", async () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wf-targeted-")));
  const root = join(top, "work");
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  git(top, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(top, "clone", "-q", join(top, "origin.git"), root);
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], screens: { scope: "scope.mjs" } });
  const names = ["a", "b", "c", "d"];
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  writeFileSync(join(root, "docs/app/design/screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n${names.map((name) => `| \`${name}\` | X-1 | \`s › go #/\` | it |\n`).join("")}`);
  writeFileSync(join(root, ".gitignore"), ".cache/\nmode\n");
  // The tokens reach every screen by file. The module, by what `mode` says, gives no trace, places the change on a and b, or cannot place it.
  // It traces only when asked to (`trace`), and says so, which an accept or a deep run must take as no list.
  writeFileSync(
    join(root, "scope.mjs"),
    'import { existsSync, readFileSync } from "node:fs";\nimport { join } from "node:path";\nexport const lists = ({ root, screens, trace }) => {\n  const mode = existsSync(join(root, "mode")) ? readFileSync(join(root, "mode"), "utf8") : "";\n  const deep = new Map(screens.map((s) => [s.name, ["src/tokens.css"]]));\n  if (!mode) return { light: new Map(), deep };\n  if (!trace) return { light: new Map(), deep, targeted: "not asked" };\n  return { light: new Map(), deep, targeted: new Map([["a", ["src/tokens.css"]], ["b", ["src/tokens.css"]]]), untraced: mode === "untraced" ? ["src/reset.css"] : [] };\n};\n',
  );
  git(root, "add", ".");
  git(root, "commit", "-qm", "one");
  git(root, "push", "-q", "origin", "main");
  mkdirSync(recordDir(root), { recursive: true });
  const head = git(root, "rev-parse", "HEAD");
  writeFileSync(join(recordDir(root), "accepted.json"), JSON.stringify(Object.fromEntries(names.map((name) => [name, { "wide-default": "h" }]))));
  writeState({ version: 2, marks: Object.fromEntries(names.map((name) => [name, { "wide-default": head }])), last: null, deferred: { count: 1, at: head.slice(0, 7) } }, statePath(root));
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
  const row = (page, id) => page.runs.find((run) => run.id === id);

  // No trace: no targeted run anywhere, and asking for one says what the module would have to give.
  const plain = await screensSpec(root, config);
  assert.deepEqual(plain.runs.map((run) => run.id), ["deep", "defer"]);
  assert.doesNotMatch(await say("scope"), /Targeted/);
  await assert.rejects(say("scope", "--names", "targeted"), /gives no targeted list, so there is no targeted run/);
  await assert.rejects(say("--targeted", "--force"), /gives no targeted list, so there is no targeted run/);

  // Traced to two of the four: offered, recommended, and its command is the run.
  writeFileSync(join(root, "mode"), "traced");
  const page = await screensSpec(root, config);
  assert.deepEqual(page.runs.map((run) => run.id), ["targeted", "deep", "defer"]);
  assert.equal(row(page, "targeted").command, "npx wf screens --targeted");
  assert.match(row(page, "targeted").why, /^2 screens: the light list, and where the changed part of shared code shows; leaves 2 due$/);
  assert.equal(page.recommended, "targeted");
  assert.match(page.why, /4 screens by file; the parts that changed show on 2\./);
  assert.ok(page.modifiers.every((m) => m.runs.includes("targeted")), "where the apps show and the rest are its options too");
  assert.equal(await say("scope", "--names", "targeted"), "a\nb");
  assert.match(await say("scope"), /^Targeted: 2 screens, 2 of them where the changed part of shared code shows, about 1 min for Default; it leaves 2 for a deep run\.$/m);

  // A file it could not place: still offered, with what it does not cover, and deep is the advice.
  writeFileSync(join(root, "mode"), "untraced");
  const partly = await screensSpec(root, config);
  assert.match(row(partly, "targeted").why, /leaves 2 due, and does not cover reset\.css$/);
  assert.equal(partly.recommended, "deep");
  const tiles = Object.fromEntries(partly.blocks.find((block) => block.type === "stats").items.map((item) => [item.label, item.note]));
  assert.equal(tiles.Targeted, "not traced: reset.css");
  assert.match(await say("scope"), /^ {2}not traced, so a targeted run does not cover what they reach: src\/reset\.css$/m);

  // Accepted, a targeted run marks what it shot and counts as the chunk-end run; the screens it left stay due.
  writeFileSync(join(root, "mode"), "traced");
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  writeFileSync(join(latest, "hashes.json"), JSON.stringify({ a: { "wide-default": "h" }, b: { "wide-default": "h2" } }));
  writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: "targeted", shots: ["wide-default"], at: head, failed: 0, unreached: [] }));
  assert.deepEqual(unacceptedReview(runContext(root, config)), { mode: "targeted", count: 2 }, "not shot over by a run by name");
  assert.match(await say("--accept"), /Marked 2 screens at .{7}, and the targeted run as the last at/);
  const state = JSON.parse(readFileSync(statePath(root), "utf8"));
  assert.deepEqual(state.deferred, { count: 0, at: null }, "a chunk-end run clears the deferral");
  assert.equal(await say("scope", "--names", "deep"), "a\nb\nc\nd", "the module still lists every screen at this mark, so nothing was cleared on the trace's word");
  assert.ok(!existsSync(join(latest, "run.json")));
  rmSync(top, { recursive: true, force: true });
});
