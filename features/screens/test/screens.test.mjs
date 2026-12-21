// `wf screens` shooting runs: what a run picks, where its apps show, how a session walks and shoots, and what stops a run
// before it shoots. The accept is in accept.test.mjs, the lists in scope.test.mjs and due.test.mjs, the record's lock in lock.test.mjs.

import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { parseScreens, screensFiles } from "../../docs/lib/screens.mjs";
import { briefs } from "../lib/briefs.mjs";
import { areasOf, inAreas, why } from "../lib/context.mjs";
import { screens, whereRuns } from "../lib/run.mjs";
import { displayApart, jobsFor, lookStep, sessionSteps, showFor, shotsFor, shotsProblem, splitScreens, startArgs, stepWord } from "../lib/shoot.mjs";
import { words } from "../../app/lib/page/page.mjs";
import { recordDir, statePath } from "../lib/state.mjs";
import { retiredRuns } from "../../config/lib/config.mjs";
import { reviewCovers } from "../../review/lib/review.mjs";
import { markedRepo } from "./fixtures/marked.mjs";

const STRESS = { appearance: "light", corners: "round", density: "compact", textSize: "large" };

/** The one row the briefs test reads. */
const SCREENS = `# Screens

| Frame | Stories | Reach | What it shows |
| --- | --- | --- | --- |
| \`dr-overview\` | DR-01 | \`downlink-wait-mixed › go #/plugins/downlink\` | The overview. |
`;

test("a brief lists each screen's reason, stories, caption, and pictures, 24 pictures to a brief", () => {
  const rows = parseScreens(SCREENS);
  const items = Array.from({ length: 13 }, (_, i) => ({ name: i ? `s-${i}` : "dr-overview", why: "new", framed: i === 0, pictures: [`/p/${i}-pair.png`, `/p/${i}-narrow-stress.png`] }));
  const out = briefs(items, rows);
  assert.equal(out.length, 2);
  assert.match(out[1], /^## s-12/);
  const one = items.map((item) => ({ ...item, pictures: item.pictures.slice(0, 1) }));
  assert.equal(briefs(one, rows).length, 1);
  assert.deepEqual(briefs([...one, ...one], rows).map((text) => text.match(/^## /gm).length), [24, 2]);
  assert.deepEqual(briefs(one.slice(0, 3), rows, 2).map((text) => text.match(/^## /gm).length), [2, 1]);
  assert.equal(briefs([{ ...items[0], pictures: ["a", "b", "c"] }, items[1]], rows, 2).length, 2);
  assert.match(out[0], /^## dr-overview\n\n- Listed: new\n- Stories: DR-01\n- Shows: The overview\.\n- Pictures:\n {2}- \/p\/0-pair\.png \(frame left, app right\)\n {2}- \/p\/0-narrow-stress\.png\n/);
  assert.match(out[0], /## s-1\n\n- Listed: new, no frame\n- Stories: none\n- Shows: \(no caption\)/);
  const split = briefs([{ name: "dr-overview", why: "new", framed: true, pictures: [] }], parseScreens(SCREENS.replace("The overview.", "Lead.<br>• One<br>• Two")));
  assert.match(split[0], /- Shows: Lead\.\n {2}- One\n {2}- Two\n/);
});

test("a screen is read again when a picture taken now or its frame changed", () => {
  const kept = { "wide-default": "a", "narrow-stress": "b", frame: "f" };
  assert.equal(why(kept, kept), null);
  assert.equal(why({ ...kept, "wide-default": "x" }, kept), "app changed");
  assert.equal(why({ ...kept, frame: "g" }, kept), "frame changed");
  assert.equal(why({ "wide-default": "x", "narrow-stress": "b", frame: "g" }, kept), "both");
  assert.equal(why({ "wide-default": "a", frame: "f" }, kept), null, "a picture not taken now does not count");
  assert.equal(why({ "wide-stress": "s", frame: "f" }, kept), "new", "a picture never taken before");
  assert.equal(why(kept, undefined), "new");
});

test("each ticked viewport is shot as a new install shows it, and stressed when ticked", () => {
  assert.deepEqual(shotsFor([], "light"), ["wide-default"]);
  assert.deepEqual(shotsFor([], "deep"), ["wide-default"], "Default only, unless asked");
  assert.deepEqual(shotsFor([], null), ["wide-default"]);
  assert.deepEqual(shotsFor(["--wide"], "deep"), ["wide-default"], "no stress, only what a new install shows");
  assert.deepEqual(shotsFor(["--narrow", "--stress"], "light"), ["narrow-default", "narrow-stress"]);
  assert.deepEqual(shotsFor(["--wide", "--narrow", "--stress"], "light").length, 4);
  assert.throws(() => shotsFor(["--stress"], "deep"), /needs a viewport/);
});

test("one session walks the Reach once and shoots each look", () => {
  const reach = { scenario: "s", steps: ["go #/a", "click B"] };
  assert.deepEqual(sessionSteps(reach, [null, STRESS], "shot", ["d.png", "s.png"]), [
    "go #/a",
    "click B",
    "shot d.png",
    lookStep(STRESS),
    "wait 300",
    "shot s.png",
  ]);
  assert.deepEqual(sessionSteps(reach, [STRESS], "page", ["s.png"]), ["go #/a", "click B", lookStep(STRESS), "wait 300", "page s.png"]);
});

test("screens split across apps in even lists, in order of scenario", () => {
  const screen = (name, scenario) => ({ name, reach: `\`${scenario} › go #/a\`` });
  const lists = splitScreens([screen("a", "s1"), screen("b", "s1"), screen("c", "s2"), screen("d", "s3"), screen("e", "s1")], 2);
  assert.deepEqual(lists.map((list) => list.map((each) => each.name)), [["a", "b", "e"], ["c", "d"]]);
  assert.deepEqual(splitScreens([screen("a", "s1"), screen("b", "s1"), screen("c", "s1"), screen("d", "s1")], 2).map((list) => list.length), [2, 2]);
  assert.equal(splitScreens([screen("a", "s1")], 4).length, 1);
});

test("a chunk-end run waits until the code review has run or been deferred at HEAD", () => {
  const ledger = (last, deferred) => `Last reviewed: ${last} on 2026-11-09, diff.\nDeep reviewed: 42c017c on 2026-11-08.\nDeferred: ${deferred}\n`;
  assert.equal(reviewCovers(ledger("3a25687", "none."), "3a25687"), true);
  assert.equal(reviewCovers(ledger("42c017c", "2 times, last at 3a25687 on 2026-11-09."), "3a256870"), true);
  assert.equal(reviewCovers(ledger("42c017c", "2 times, last at f9399b9 on 2026-11-08."), "3a25687"), false);
  assert.equal(reviewCovers(ledger("none", "none."), "3a25687"), false);
  assert.equal(reviewCovers(ledger("f9399b9", "none."), "3a25687", (commit) => commit === "f9399b9"), true);
  assert.equal(reviewCovers(ledger("f9399b9", "none."), "3a25687", () => false), false);
});

test("a picture path with a space or a quote stays one word of the step", () => {
  const out = '/home/a/Atlas NX/atlas-nx/.cache/screens/sign "in".png';
  const [step] = sessionSteps({ steps: [] }, [null], "shot", [out]);
  assert.deepEqual(words(step), ["shot", out]);
  assert.equal(stepWord("/tmp/plain.png"), "/tmp/plain.png");
});

test("each kind of run says where its apps show and how many at once", () => {
  const tauri = (runs) => merge(DEFAULTS, { screens: { runs } });
  const web = (runs) => merge(DEFAULTS, { app: { kind: "web" }, screens: { runs } });
  // auto is headless for a web app's browser, a virtual display for any other window.
  assert.equal(showFor(tauri({}), "deep"), "virtual");
  assert.equal(showFor(web({}), null), "headless");
  // Freeorbit: the review off the screen, a build-time check on it.
  const freeorbit = tauri({ review: { show: "virtual", jobs: 4 }, build: { show: "screen" } });
  assert.equal(showFor(freeorbit, "light"), "virtual");
  assert.equal(showFor(freeorbit, null), "screen", "named screens, a chunk, or all");
  assert.equal(showFor(freeorbit, null, ["--show", "virtual"]), "virtual", "--show for one run");
  assert.throws(() => showFor(freeorbit, null, ["--show", "headless"]), /--show is headless, which is for a web app's browser/);
  assert.throws(() => showFor(freeorbit, null, ["--show", "hidden"]), /--show is screen, virtual, headless, or auto, not "hidden"/);
  // Jobs: the kind's own, held to the cores; one on the screen; --jobs for one run.
  assert.equal(jobsFor(freeorbit, "deep", "virtual", [], 8), 4);
  assert.equal(jobsFor(freeorbit, "deep", "virtual", [], 2), 2, "held to the cores");
  assert.equal(jobsFor(freeorbit, "deep", "virtual", ["--jobs", "6"], 8), 6);
  assert.equal(jobsFor(tauri({ build: { jobs: 3 } }), null, "virtual", [], 8), 3, "build has its own jobs");
  assert.equal(jobsFor(tauri({ review: { jobs: 3 } }), null, "virtual", [], 8), 8, "review's jobs do not cap a build run");
  assert.equal(jobsFor(freeorbit, null, "screen", [], 8), 1);
  assert.equal(jobsFor(freeorbit, null, "screen", ["--jobs", "1"], 8), 1);
  assert.throws(() => jobsFor(freeorbit, null, "screen", ["--jobs", "3"], 8), /--jobs 3 needs the apps off the person's screen: add --show virtual$/);
  assert.throws(() => jobsFor(freeorbit, null, "virtual", ["--jobs", "0"], 8), /usage: --jobs N/);
  // Each run says where it shows; virtual without KWin is the screen, one at a time, and says why.
  assert.deepEqual(whereRuns(freeorbit, "deep", [], () => true, 8), { show: "virtual", jobs: 4, line: "A review run: 4 apps at once, on virtual displays, off your screen." });
  assert.deepEqual(whereRuns(freeorbit, null, [], () => true, 8), { show: "screen", jobs: 1, line: "A build run: one app, on your screen." });
  assert.deepEqual(whereRuns(freeorbit, "deep", [], () => false, 8), { show: "screen", jobs: 1, line: "A review run: one app, on your screen: virtual displays need kwin_wayland on Linux, which is not here." });
  assert.equal(whereRuns(web({}), "light", [], () => false, 8).line, "A review run: 8 apps at once, headless, with no window.", "headless needs no KWin");
});

test("a setting a run cannot use stops every command, and the old keys say what to write", async () => {
  const { valueProblems, unknownKeys } = await import("../../config/lib/config.mjs");
  const check = (given) => valueProblems(merge(DEFAULTS, given), given);
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ screens: { runs: { build: { show: "screen" } } } }), [], "the default jobs is not blamed");
  assert.deepEqual(check({ screens: { runs: { build: { show: "screen", jobs: 4 } } } }), ["screens.runs.build.jobs is 4, but show is screen, which is always one app; leave jobs out"]);
  assert.deepEqual(check({ screens: { runs: { review: { show: "headless" } } } }), ["screens.runs.review.show is headless, which is for a web app's browser; an app's window is screen or virtual"]);
  assert.deepEqual(check({ app: { kind: "web" }, screens: { runs: { review: { show: "headless" } } } }), []);
  assert.deepEqual(check({ screens: { runs: { review: { show: "off" } } } }), ['screens.runs.review.show is screen, virtual, headless, auto, not "off"']);
  assert.deepEqual(check({ screens: { runs: { review: { jobs: 0 } } } }), ["screens.runs.review.jobs is a whole number from 1 to 16, not 0"]);
  // The old keys still load, do nothing, and the run and the doctor say what to write.
  assert.deepEqual(unknownKeys({ screens: { headless: { build: false }, jobsMax: 4, display: "kwin" } }), []);
  assert.equal(retiredRuns(merge(DEFAULTS, {})), null);
  assert.deepEqual(retiredRuns(merge(DEFAULTS, { screens: { jobsMax: 4, headless: { review: true, build: false } } })), { review: { show: "virtual", jobs: 4 }, build: { show: "screen" } }, "Freeorbit's");
  assert.deepEqual(retiredRuns(merge(DEFAULTS, { app: { kind: "web" }, screens: { headless: { review: true, build: null } } })), { review: { show: "headless", jobs: 8 }, build: { show: "headless", jobs: 8 } }, "null followed app.web.headless");
  assert.deepEqual(retiredRuns(merge(DEFAULTS, { screens: { display: "none" } })), { review: { show: "screen" }, build: { show: "screen" } });
});

test("--area narrows a run to those areas' screens, and its accept moves only their marks", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-area-")));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one"], { cwd: root });
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }, { id: "uplink", prefix: "GM", docs: "docs/uplink" }] });
  for (const [area, name] of [["app", "home"], ["uplink", "accounts"]]) {
    mkdirSync(join(root, "docs", area, "design"), { recursive: true });
    writeFileSync(join(root, "docs", area, "design", "screens.md"), `| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n| \`${name}\` | X-1 | \`s › go #/\` | it |\n`);
  }
  const all = screensFiles(root, config).flatMap((file) => parseScreens(readFileSync(file, "utf8"), file));
  assert.deepEqual(inAreas(all, areasOf(["--deep", "--area", "uplink"], config), root, config).map((s) => s.name), ["accounts"]);
  assert.deepEqual(inAreas(all, areasOf(["--area", "app,uplink"], config), root, config).length, 2);
  assert.equal(areasOf(["--deep"], config), null);
  assert.throws(() => areasOf(["--area", "downlink"], config), /--area app\|uplink.*no area downlink/);
  assert.throws(() => areasOf(["--area"], config), /usage: --area/);

  // A deep run narrowed to uplink is accepted: its screen is marked where the run was shot, and home is not.
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  writeFileSync(join(latest, "hashes.json"), JSON.stringify({ accounts: { "wide-default": "h" } }));
  writeFileSync(join(latest, "run.json"), JSON.stringify({ mode: "deep", shots: ["wide-default"], at: head, failed: 0, unreached: [], areas: ["uplink"] }));
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    await screens(root, config, ["--accept"]);
  } finally {
    console.log = log;
  }
  assert.match(lines.join("\n"), /Marked 1 screens at \w{7}, and the deep run as the last/);
  assert.deepEqual(JSON.parse(readFileSync(statePath(root), "utf8")).marks, { accounts: { "wide-default": head } });
  assert.deepEqual(JSON.parse(readFileSync(join(recordDir(root), "accepted.json"), "utf8")), { accounts: { "wide-default": "h" } });
});

test("narrow and stress are a project's own: off until set, and asking for them unset says what to set", () => {
  const plain = merge(DEFAULTS, {});
  assert.equal(plain.screens.narrow, "");
  assert.deepEqual(plain.screens.stress, {});
  assert.equal(shotsProblem(["wide-default"], plain), null, "Default needs nothing set");
  assert.match(shotsProblem(shotsFor(["--narrow"], "deep"), plain), /set screens\.narrow/);
  assert.match(shotsProblem(shotsFor(["--wide", "--stress"], null), plain), /set screens\.stress/);
  const set = merge(DEFAULTS, { screens: { narrow: "800x560", stress: { appearance: "light" } } });
  assert.equal(shotsProblem(shotsFor(["--wide", "--narrow", "--stress"], "deep"), set), null);
});

test("a virtual display keeps apart from the person's desktop: no KWin scripts, its own D-Bus", () => {
  const runtime = mkdtempSync(join(tmpdir(), "wf-display-"));
  writeFileSync(join(runtime, "stale"), "");
  mkdirSync(join(runtime, "app-agent-display-1-config"));
  writeFileSync(join(runtime, "app-agent-display-1-config", "kwinrc"), "[Plugins]\nkrohnkiteEnabled=true\n");
  const args = displayApart(runtime, "app-agent-display-1", () => true);
  assert.deepEqual(args, [`--setenv=XDG_CONFIG_HOME=${join(runtime, "app-agent-display-1-config")}`, "dbus-run-session", "--"]);
  assert.deepEqual(readdirSync(join(runtime, "app-agent-display-1-config")), [], "an empty config each start, so no script runs");
  assert.deepEqual(displayApart(runtime, "app-agent-display-1", () => false).length, 1, "without dbus-run-session, the empty config still keeps scripts out");
});

test("an app that failed to start says why, in the app's own words, not systemd's or a backtrace's", async () => {
  const { startProblem } = await import("../lib/shoot.mjs");
  const { exitCause, sameCause } = await import("../../app/lib/units/cause.mjs");
  const backtrace = Array.from({ length: 30 }, (_, i) => `  ${i}: core::panicking::f${i}\n             at /rustc/abc/library/core/src/panicking.rs:${i}:5`).join("\n");
  const rows = [
    ["a Rust panic", "thread 'main' panicked at crates/core/src/db.rs:42:9:\nThe app could not update its saved data\nnote: run with RUST_BACKTRACE=1\napp-1.service: Main process exited, code=dumped\napp-1.service: Consumed 312ms CPU time.", "The app could not update its saved data at crates/core/src/db.rs:42:9"],
    ["a panic under a 30-frame backtrace", `thread 'main' panicked at src/db.rs:7:1:\nmigration 1 changed\nstack backtrace:\n${backtrace}\nnote: Some details are omitted, run with \`RUST_BACKTRACE=full\` for a verbose backtrace.\napp-1.service: Consumed 1s CPU time.`, "migration 1 changed at src/db.rs:7:1"],
    ["the newest of two runs in the log", "thread 'main' panicked at src/old.rs:1:1:\nold message\nthread 'main' panicked at src/new.rs:2:2:\nnew message", "new message at src/new.rs:2:2"],
    ["an error line among WebKit's noise", "loading\nError: no app binary at /x; build it first\nFailed to create GBM buffer of size 800x600: Invalid argument\napp-1.service: Failed with result 'exit-code'.", "Error: no app binary at /x; build it first"],
    ["only systemd's lines", "app-1.service: Consumed 312ms CPU time.", "app-1.service: Consumed 312ms CPU time."],
    ["nothing", "", "no output"],
  ];
  for (const [what, out, want] of rows) assert.equal(exitCause(out), want, what);
  assert.equal(startProblem("Error: the app exited: migration 1 changed at src/db.rs:7:1\n…the last lines…"), "migration 1 changed at src/db.rs:7:1", "the driver's named cause first");
  assert.equal(sameCause("2026-11-21T10:00:01Z ERROR pid 4412 could not open db"), sameCause("2026-11-21T10:00:09Z ERROR pid 4519 could not open db"), "times and numbers do not make two causes differ");
});

test("after starts on two scenarios in a row fail the same way, an app's other screens are not tried", async () => {
  const { shootList, START_FAILS } = await import("../lib/shoot.mjs");
  const screen = (name, scenario) => ({ name, reach: `\`${scenario} › go #/\`` });
  const screens = [screen("a", "s1"), screen("b", "s2"), screen("c", "s3"), screen("d", "s4")];
  const tried = [];
  const broken = (ctx, s) => (tried.push(s.name), `could not start: pid ${tried.length} The app could not update its saved data`);
  const problems = shootList({}, screens, [], "", broken);
  assert.equal(START_FAILS, 2);
  assert.deepEqual(tried, ["a", "b"], "the same cause, numbers aside, on two scenarios");
  assert.match(problems.d, /^not tried: starts on 2 scenarios in a row failed the same way/);
  // Two screens on one broken scenario do not stop the rest.
  tried.length = 0;
  const one = [screen("a", "bad"), screen("b", "bad"), screen("c", "good"), screen("d", "good")];
  shootList({}, one, [], "", (ctx, s) => (tried.push(s.name), s.name < "c" ? "could not start: bad seed" : null));
  assert.deepEqual(tried, ["a", "b", "c", "d"]);
  // Causes that differ, or a screen that shoots between them, do not either.
  tried.length = 0;
  const mixed = { a: "could not start: one", b: "could not start: two", c: null, d: "could not start: two" };
  shootList({}, screens, [], "", (ctx, s) => (tried.push(s.name), mixed[s.name]));
  assert.deepEqual(tried, ["a", "b", "c", "d"]);
});

test("a run by name does not shoot over a light or deep run not yet accepted, unless --replace", async () => {
  const { unacceptedReview } = await import("../lib/run.mjs");
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-replace-")));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] });
  mkdirSync(join(root, "docs/app/design"), { recursive: true });
  writeFileSync(join(root, "docs/app/design/screens.md"), "| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n| `a` | X-1 | `s › go #/` | it |\n");
  const latest = join(root, ".cache/screens/latest");
  mkdirSync(latest, { recursive: true });
  const ctx = { run: join(latest, "run.json"), latest };
  writeFileSync(ctx.run, JSON.stringify({ mode: "deep", shots: ["wide-default"] }));
  writeFileSync(join(latest, "hashes.json"), JSON.stringify({ a: {}, b: {} }));
  assert.deepEqual(unacceptedReview(ctx), { mode: "deep", count: 2 });
  await assert.rejects(screens(root, config, ["a"]), /the last run is a deep run with 2 screens not yet accepted; accept what was read first \(npx wf screens --accept, or --accept --except <screen> \.\.\. to keep some back to shoot again\), then shoot; --replace drops it/);
  await assert.rejects(screens(root, config, ["nope"]), /no screen called nope/, "a wrong name is said before the run is refused or the app built");
  writeFileSync(ctx.run, JSON.stringify({ mode: null }));
  assert.equal(unacceptedReview(ctx), null, "a run by name may be shot over");
  writeFileSync(ctx.run, JSON.stringify({ mode: "light" }));
  writeFileSync(join(latest, "hashes.json"), "{}");
  assert.equal(unacceptedReview(ctx), null, "a review run fully accepted may be shot over");
});

test("the app is built with app.build before a run, or an old binary is refused by app.sources", async () => {
  const { appBuild } = await import("../lib/run.mjs");
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "wf-appbuild-")));
  const at = (file, when) => {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), "x");
    utimesSync(join(root, file), when, when);
  };
  const ctx = (app) => ({ root, config: merge(DEFAULTS, { app: { binary: "target/debug/app", ...app } }) });
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(appBuild(ctx({ build: "true" })), null, "a build that passes");
    assert.equal(appBuild(ctx({ build: "exit 3" })), "app.build exited with 3, so nothing was shot; its output is above");
  } finally {
    console.log = log;
  }
  at("target/debug/app", new Date("2026-11-20T10:00:00Z"));
  at("crates/core/migrations/0001.sql", new Date("2026-11-21T10:00:00Z"));
  at("crates/core/src/old.rs", new Date("2026-11-19T10:00:00Z"));
  const tracked = () => ["crates/core/migrations/0001.sql", "crates/core/src/old.rs", "README.md"];
  // Untracked files count too, such as a migration not yet added: git lists them with --others.
  execFileSync("git", ["init", "-q"], { cwd: root });
  assert.match(appBuild(ctx({ sources: ["**/migrations/**"] })), /older than 1 of the files it is built from, such as crates\/core\/migrations\/0001\.sql/);
  const sources = ["**/migrations/**", "**/*.rs"];
  assert.match(appBuild(ctx({ sources }), [], tracked), /the app binary target\/debug\/app is older than 1 of the files it is built from, such as crates\/core\/migrations\/0001\.sql; build it/);
  assert.equal(appBuild(ctx({ sources }), ["--stale-app"], tracked), null);
  assert.equal(appBuild(ctx({}), [], tracked), null, "with neither set, nothing is checked");
  assert.equal(appBuild(ctx({ sources, kind: "web" }), [], tracked), null, "a web app has no binary");
  at("target/debug/app", new Date("2026-11-22T10:00:00Z"));
  assert.equal(appBuild(ctx({ sources }), [], tracked), null, "built since");
  rmSync(join(root, "target/debug/app"));
  assert.match(appBuild(ctx({ sources }), [], tracked), /no app binary at target\/debug\/app; build it first, or set app\.build/);
});

test("a run's scope stops on a screen name that is a path", async () => {
  // The list's own test holds every unsafe name; here, that a run's scope stops on one.
  const { file, say } = markedRepo();
  writeFileSync(file, "| Screen | Stories | Reach | Shows |\n| --- | --- | --- | --- |\n| `../../outside` | X-1 | none | it |\n");
  await assert.rejects(say("scope"), /a screen's name is a file's name/);
});

test("a screen run starts a web app with reduced motion unless screens.reducedMotion is off", () => {
  const ctx = (kind, screens = {}, headless = true) => ({ config: merge(DEFAULTS, { app: { kind }, screens }), headless });
  const reach = { scenario: "busy" };
  assert.deepEqual(startArgs(ctx("web"), reach, null, "/c"), ["start", "--fresh", "--scenario", "busy", "--cache", "/c", "--headless", "--reduced-motion"]);
  assert.deepEqual(startArgs(ctx("web", {}, false), reach, "800x560", "/c"), ["start", "--fresh", "--scenario", "busy", "--cache", "/c", "--size", "800x560", "--headed", "--reduced-motion"]);
  assert.deepEqual(startArgs(ctx("web", { reducedMotion: false }), reach, null, "/c"), ["start", "--fresh", "--scenario", "busy", "--cache", "/c", "--headless", "--motion"]);
  assert.deepEqual(startArgs(ctx("tauri", {}, null), reach, null, "/c"), ["start", "--fresh", "--scenario", "busy", "--cache", "/c"]);
});
