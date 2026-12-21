// `wf screens`: the one screen check. A run is light, targeted, deep, or deferred, and
// takes the pictures ticked for it:
//
//   --wide    Default: the app's own window, beside its frame
//   --narrow  screens.narrow, the whole page, scrolled and joined; only when it is set
//   --stress  also each ticked viewport in the stress look, screens.stress; only when it is set
//
// Each ticked viewport is shot as a new install shows it, and in the stress
// look too when it is ticked. A screen is listed to read when one of its
// pictures or its frame changed since the last accept, or it is new. The
// frames in scope are rendered from their HTML first, so a pair never shows a
// stale frame. The app is driven through `wf app`.
//
//   wf screens --light [pictures]   the light list (default: --wide)
//   wf screens --targeted [pictures]  the light list, and the deep screens the changed part of
//                                   shared code reaches, where the project's screens.scope
//                                   module gives them; the rest of the deep list stays due
//   wf screens --deep [pictures]    the light and deep lists (default: --wide)
//   wf screens --sample @<file>     a short list from the deep list that the agent picked, one
//                                   screen a line under # lines that say why, at most
//                                   screens.sample; a look before a wider run, so the rest stay
//                                   due and its accept is not the chunk end's
//   wf screens --defer              count a deferred chunk end; nothing is shot
//   wf screens <screen> ...         these screens (default: --wide)
//   wf screens --chunk CH-30 | --all  the chunk's screens, or every screen
//   --area uplink[,app]             only these areas' screens, with any of the above, or alone
//                                   for all of them
//   wf screens scope [--names light|deep|targeted] [--area a]   the lists, from each picture's own mark
//                                   and the project's screens.scope module; the deep one
//                                   also holds each screen never accepted on this computer
//   wf screens --sheets             the listed pictures, six to a sheet
//   wf screens --brief              the listed screens as briefs for the screen-reader agent
//   wf screens --accept             the run's pictures become the accepted ones, each is
//                                   marked at the commit the run was shot at, and each
//                                   Default is copied to design.built for the board's Built
//                                   screens; any run marks what it took, what it could not
//                                   reach, and screens nothing has reached since their marks
//   wf screens --accept <screen> ...           only these of the run's screens
//   wf screens --accept --except <screen> ...  all of the run's screens but these; either
//                                   takes @<file>, one name a line. The changed screens left
//                                   out stay listed to read, and keep their marks, so they
//                                   stay due
//   wf screens --check              the list covers every frame and scenario, and each
//                                   unreached frame names an open chunk (no app)
//   wf screens --gate CH-35         chunk end: the chunk's frames are reached or wait on a later chunk
//   wf screens --gate CH-35 --start chunk start: each has a Reach, or waits on this chunk or a later one
//
//   --replace  shoot by name, --chunk, --all, or --area over a light, targeted, or deep run, or a sample, not yet accepted
//   --stale-app  shoot an app binary older than app.sources says it should be
//   --force    run --light, --targeted, --deep, or --sample before the code review has run or been
//              deferred at this commit; a chunk end waits for it otherwise
//   --show W   where this run's apps show: screen (one, on the person's
//              screen), virtual (each on its own KWin virtual display), or
//              headless (a web app's browser, no window); else screens.runs
//              review for --light, --targeted, --deep, and --sample, build for any other run
//   --jobs N   this many apps at once, with virtual or headless; else that
//              kind of run's jobs, held to the number of cores
//
// Every default is Default, as a new install shows it; --narrow and --stress
// are for when they are asked for.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";

import { designPaths, frameFiles } from "../../design/lib/frames.mjs";
import { renderFrames } from "../../design/lib/render.mjs";
import { pngSize } from "../../design/lib/index.mjs";
import { chunkStories, readBuildOrder } from "../../docs/lib/shape.mjs";
import { accept, keepMarks } from "./accept.mjs";
import { writeBriefs } from "./briefs.mjs";
import { areasOf, chunkEnd, inAreas, readAccepted, REVIEW_MODES, runContext, screensHere, why } from "./context.mjs";
import { narrows } from "./due.mjs";
import { coverage, gateProblems, parseReach, reachCounts, reachLine } from "../../docs/lib/screens.mjs";
import { jobsFor, kwinFound, picturePaths, runKind, shootAll, shotsFor, shotsProblem, showFor, wfApp, worker } from "./shoot.mjs";
import { checkedSample, sampleFile, sampleWords } from "./sample.mjs";
import { currentLists, NO_TARGETED, scope } from "./scope.mjs";
import { afterDefer, baseRef, headCommit, readState, shotCommit, SNAPSHOT_FILE_MAX, writeState } from "./state.mjs";
import { withRecordLock } from "./lock.mjs";
import { keepTime } from "./times.mjs";
import { flagValue, git } from "../../../shared/process.mjs";
import { shell } from "../../../shared/shell.mjs";
import { magickProgram } from "../../../shared/platform.mjs";
import { matcher, retiredRuns } from "../../config/lib/config.mjs";
import { reviewCoversHead } from "./reviewed.mjs";

const ON_A_SHEET = 6;


function hashOf(path) {
  return existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null;
}

/** Scenario names, one a line, from the project's screens.scenarios command. */
export function scenarioNames(ctx) {
  if (!ctx.config.screens.scenarios) throw new Error("screens.scenarios is not set: the shell command that prints the scenario names, one a line");
  const res = spawnSync(shell(), ["-c", ctx.config.screens.scenarios], { cwd: ctx.root, encoding: "utf8" });
  if (res.status !== 0) throw new Error(res.stderr);
  return res.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

/** The rendered PNG for a framed screen, by its name. The frames are walked once a run, then looked up by name (P-5). */
function framePicture(ctx, name) {
  if (!ctx.frames) {
    ctx.frames = new Map();
    for (const frame of frameFiles(designPaths(ctx.root, ctx.config))) if (!ctx.frames.has(frame.name)) ctx.frames.set(frame.name, frame);
  }
  const frame = ctx.frames.get(name);
  return frame && existsSync(frame.png) ? frame.png : null;
}

/**
 * A frame's top, as tall as the app's own wide picture, else design.size, in
 * the run's folder: the app is shot as one window, and a frame may be drawn
 * as a full page, so the pair and the frame's hash hold only what the window
 * shows. A frame no taller is used as it is. The crop is written with no date
 * in it, so the same frame always hashes the same.
 */
export function frameInWindow(ctx, name, frame, beside) {
  const sizeOf = (path) => (path && existsSync(path) ? pngSize(readFileSync(path).subarray(0, 24)) : null);
  const height = sizeOf(beside)?.[1] ?? ctx.config.design.size[1];
  if ((sizeOf(frame)?.[1] ?? 0) <= height) return frame;
  const out = join(ctx.latest, `${name}-frame.png`);
  execFileSync(magickProgram(), [frame, "-crop", `x${height}+0+0`, "+repage", "-define", "png:exclude-chunks=date,time", out], { timeout: 60_000 });
  return out;
}


/** The screens to check: a review run's (`mode`) from the `lists` read for it, or what the arguments name. */
function pick(ctx, args, screens, mode, lists) {
  if (mode === "sample") {
    const sample = checkedSample(ctx.root, sampleFile(args), lists.deep, ctx.config.screens.sample, screens.map((screen) => screen.name));
    return screens.filter((screen) => sample.names.includes(screen.name));
  }
  if (mode) {
    const { light, deep, targeted } = lists;
    if (mode === "targeted" && !targeted) throw new Error(NO_TARGETED);
    const names = new Set(mode === "light" ? light.keys() : mode === "targeted" ? targeted.keys() : [...light.keys(), ...deep.keys()]);
    return screens.filter((screen) => names.has(screen.name));
  }
  if (args.includes("--all")) return screens;
  const at = args.indexOf("--chunk");
  if (at >= 0) {
    const { buildOrder, done } = chunkTexts(ctx);
    const stories = chunkStories(args[at + 1], [buildOrder, done]);
    if (!stories) throw new Error(`no chunk ${args[at + 1]} in the build order or the done list`);
    return screens.filter((screen) => screen.stories.some((story) => stories.includes(story)));
  }
  const names = args.filter((arg, at) => !arg.startsWith("--") && !["--jobs", "--area", "--show"].includes(args[at - 1]));
  if (names.length > 0) {
    const unknown = names.filter((name) => !screens.some((screen) => screen.name === name));
    if (unknown.length) throw new Error(`no screen called ${unknown.join(", ")} in any screens.md`);
    return screens.filter((screen) => names.includes(screen.name));
  }
  return null;
}


/**
 * Where a run's apps show and how many at once, and the line that says so.
 * A run set to virtual displays where they cannot start shows on the
 * person's screen, one at a time, and says why; the config is not changed.
 */
export function whereRuns(config, mode, args = [], found = kwinFound, cores = availableParallelism()) {
  let show = showFor(config, mode, args);
  let note = "";
  if (show === "virtual" && !found()) {
    show = "screen";
    note = ": virtual displays need kwin_wayland on Linux, which is not here";
  }
  const jobs = jobsFor(config, mode, show, args, cores);
  const place = { screen: "on your screen", virtual: "on virtual displays, off your screen", headless: "headless, with no window" }[show];
  return { show, jobs, line: `A ${runKind(mode)} run: ${jobs === 1 ? "one app" : `${jobs} apps at once`}, ${place}${note}.` };
}

/** The last run, when it is a review run (light, targeted, deep, or a sample) with screens not yet accepted, as { mode, count }; else null. */
export function unacceptedReview(ctx) {
  const read = (path) => {
    try {
      return JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return null;
    }
  };
  const run = read(ctx.run);
  const left = read(join(ctx.latest, "hashes.json"));
  const count = left && typeof left === "object" ? Object.keys(left).length : 0;
  return REVIEW_MODES.includes(run?.mode) && count ? { mode: run.mode, count } : null;
}

/**
 * Build the app with app.build, when the project sets it, and say what went
 * wrong; else, with app.sources, say when the app binary is older than a
 * file it is built from, untracked ones included, unless --stale-app. Null
 * when the app may be shot. A web app has no binary to build.
 */
export function appBuild(ctx, args = [], tracked = () => trackedFiles(ctx.root)) {
  const { kind, binary, build, sources = [] } = ctx.config.app;
  if (kind === "web" || !binary) return null;
  if (build) {
    console.log(`Building the app: ${build}`);
    // Its output goes straight to the terminal, so a long first build shows its progress and no buffer can fill.
    const built = spawnSync(shell(), ["-c", build], { cwd: ctx.root, stdio: ["ignore", "inherit", "inherit"], timeout: BUILD_TIMEOUT });
    if (built.status === 0) return null;
    const how = built.error?.code === "ETIMEDOUT" ? `took over ${BUILD_TIMEOUT / 60000} minutes` : built.signal ? `was stopped by ${built.signal}` : built.error ? built.error.message : `exited with ${built.status}`;
    return `app.build ${how}, so nothing was shot; its output is above`;
  }
  if (!sources.length || args.includes("--stale-app")) return null;
  const full = join(ctx.root, binary);
  if (!existsSync(full)) return `no app binary at ${binary}; build it first, or set app.build so wf screens does`;
  const built = statSync(full).mtimeMs;
  const fromSources = matcher(sources);
  const newer = tracked().filter((path) => fromSources(path) && existsSync(join(ctx.root, path)) && statSync(join(ctx.root, path)).mtimeMs > built);
  if (!newer.length) return null;
  return `the app binary ${binary} is older than ${newer.length} of the files it is built from, such as ${newer.slice(0, 3).join(", ")}; build it, or set app.build so wf screens does, or pass --stale-app to shoot it as it is`;
}

/** The longest app.build may take before the run stops waiting for it. */
const BUILD_TIMEOUT = 30 * 60 * 1000;

/** The project's files git knows or would add, untracked ones included, such as a migration not yet added; throws when git cannot list them. */
function trackedFiles(root) {
  return git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).split("\0").filter(Boolean);
}

/**
 * What a run shoots, from its arguments: its mode, areas, and lists, the
 * screens picked, and the pictures ticked. Throws when the arguments name
 * nothing, or when a review or an unaccepted run stands in the way.
 */
async function chosenRun(ctx, args) {
  const screens = screensHere(ctx);
  // The widest list asked for is the run: deep holds the targeted list, which holds the light one.
  const mode = REVIEW_MODES.find((each) => args.includes(`--${each}`)) ?? null;
  if (mode && !args.includes("--force")) {
    const { covers, head } = reviewCoversHead(ctx.root, ctx.config);
    if (!covers) {
      throw new Error(`${mode === "sample" ? "a sample run" : "a chunk-end screen review"} waits for the code review: the ledger has not reviewed or deferred at ${head}. Run or defer it first, or pass --force.`);
    }
  }
  const areas = areasOf(args, ctx.config);
  // A sample is its own short list, checked whole: an area would shoot part of it and still read as the sample.
  if (mode === "sample" && areas) throw new Error("a sample is its own list of screens, so --area does not go with --sample; name the area's screens in the file");
  // The lists are read once for a review run. The project's module is asked for its trace only by the runs that read it:
  // a targeted run for its list, and a sample for what to say next.
  const lists = mode ? await currentLists(ctx, shotsFor(args, mode), { trace: mode === "targeted" || mode === "sample" }) : null;
  const chosen = pick(ctx, args, screens, mode, lists);
  if (!chosen && !areas) throw new Error("say --light, --targeted, --deep, --sample @<file>, --defer, --chunk N, --all, --area A, or screen names; wf screens scope shows the lists");
  const picked = inAreas(chosen ?? screens, areas, ctx.root, ctx.config);
  const shots = shotsFor(args, mode);
  const unset = shotsProblem(shots, ctx.config);
  if (unset) throw new Error(unset);
  // A review run not yet accepted is not shot over by a run by name, nor a chunk-end one by a sample, which would leave only its screens to accept.
  if ((!mode || mode === "sample") && !args.includes("--replace")) {
    const open = unacceptedReview(ctx);
    if (open && !(mode === "sample" && open.mode === "sample")) throw new Error(`the last run is a ${open.mode} run with ${open.count} screens not yet accepted; accept what was read first (npx wf screens --accept, or --accept --except <screen> ... to keep some back to shoot again), then shoot; --replace drops it`);
  }
  return { screens, mode, areas, lists, picked, shots };
}

/**
 * Everything before the first picture: the app built, where the apps show,
 * the frames in scope rendered, the accepted pictures read, the project's
 * tools built, and the commit the run is shot at. Resolves to where it runs,
 * that commit, and the accepted pictures.
 */
async function readyToShoot(ctx, args, mode, picked) {
  // The app is built, or found up to date, before anything is shot, since an old build fails every screen.
  if (picked.length) {
    const stale = appBuild(ctx, args);
    if (stale) throw new Error(stale);
  }
  const where = whereRuns(ctx.config, mode, args);
  ctx.show = where.show;
  ctx.headless = ctx.config.app.kind === "web" ? where.show === "headless" : null;
  console.log(where.line);

  // Render the frames in scope, so a pair never shows a stale frame.
  const framed = picked.filter((screen) => screen.framed && parseReach(screen.reach)).map((screen) => screen.name);
  if (framed.length) {
    const lines = [];
    if ((await renderFrames(designPaths(ctx.root, ctx.config), framed, (line) => lines.push(line))) !== 0) console.log(`FAILED render: ${lines.filter((line) => /: failed: |^No frame/.test(line)).join("; ")}`);
  }
  // Read before the project's tools are built and the snapshot taken, so a damaged record stops the run before them.
  const accepted = readAccepted(ctx);
  mkdirSync(ctx.latest, { recursive: true });
  // The project's tools are built once, such as a test-data tool each start calls.
  if (ctx.config.screens.build) {
    const built = spawnSync(shell(), ["-c", ctx.config.screens.build], { cwd: ctx.root, encoding: "utf8" });
    if (built.status !== 0) throw new Error(`screens.build failed:\n${built.stderr}`);
  }
  // Where the run is shot, taken before the first picture, so an edit made while it runs is not in it.
  // With uncommitted changes that is a snapshot of them, so committing them as they are makes nothing due again.
  const shotAt = shotCommit(ctx.root, join(ctx.latest, ".snapshot"));
  if (shotAt.problem) console.log(`Shooting with uncommitted changes, and ${shotAt.problem}; an accept marks HEAD, so the screens those changes reach show due again once they are committed.`);
  else if (shotAt.snapshot) console.log(`Shooting with uncommitted changes, kept as snapshot ${shotAt.at.slice(0, 7)}: an accept marks it, so committing them as they are leaves these screens accepted.`);
  if (shotAt.left.length) console.log(`Left out of the snapshot, as secret-shaped or over ${SNAPSHOT_FILE_MAX / 1e6} MB: ${shotAt.left.join(", ")}; a screen they reach shows due until they are committed or ignored.`);
  return { where, shotAt, accepted };
}

/**
 * Each shot screen's pictures against its last accept: the hashes to keep,
 * the screens to read with their pictures, the default wide one beside its
 * frame, and the screens that failed.
 */
function compareShots(ctx, reached, shots, problems, accepted) {
  // Only this run's screens can be accepted, so an accept covers only what was read.
  // Other screens' pictures stay, so a small rerun does not lose a big run's.
  const latest = {};
  const toRead = [];
  const failed = [];
  const failedNames = [];
  for (const screen of reached) {
    const paths = picturePaths(ctx, screen.name, shots);
    const problem = problems[screen.name];
    if (problem) {
      failed.push(`${screen.name}: ${problem}`);
      failedNames.push(screen.name);
      continue;
    }
    const drawn = screen.framed ? framePicture(ctx, screen.name) : null;
    const frame = drawn ? frameInWindow(ctx, screen.name, drawn, paths["wide-default"]) : null;
    const now = { ...Object.fromEntries(shots.map((shot) => [shot, hashOf(paths[shot])])), frame: hashOf(frame ?? "") };
    latest[screen.name] = now;
    const reason = why(now, accepted[screen.name]);
    if (!reason) continue;
    // The default wide picture sits beside its frame, which is drawn in the default look.
    const pictures = shots.map((shot) => {
      if (shot !== "wide-default" || !frame) return paths[shot];
      const pair = join(ctx.latest, `${screen.name}-pair.png`);
      execFileSync(magickProgram(), [frame, paths[shot], "+append", pair]);
      return pair;
    });
    toRead.push({ name: screen.name, why: reason, pictures, framed: Boolean(frame) });
  }
  return { latest, toRead, failed, failedNames };
}

/** What the run says at its end: the counts, each screen to read with its pictures, what was not reached or failed, and a sample's words. */
function printRun({ screens, mode, lists, picked, reached, notReached, toRead, failed }) {
  console.log(`${picked.length} screens: ${toRead.length} to read, ${picked.length - toRead.length - failed.length - notReached.length} unchanged.`);
  console.log(reachLine(reachCounts(screens)));
  for (const item of toRead) {
    console.log(`  ${item.name} (${item.why}${item.framed ? "" : ", no frame"})`);
    for (const path of item.pictures) console.log(`    ${path}`);
  }
  for (const line of notReached) console.log(`not reached: ${line}`);
  for (const line of failed) console.log(`FAILED ${line}`);
  // A sample says what its pictures show and what it left, since it is a look and not the review.
  if (mode === "sample") {
    const { deep, targeted, light } = lists;
    const shot = reached.length - failed.length;
    console.log(sampleWords({ picked: picked.length, shot, changed: toRead.length, left: deep.size - shot, targeted: narrows(light.size, deep.size, targeted?.size ?? null) }));
  }
}

/** A shooting run: choose the screens, get ready, shoot them, compare each with its accept, and keep and say what changed. */
async function run(ctx, args) {
  const chosen = await chosenRun(ctx, args);
  const { mode, areas, picked, shots } = chosen;
  const { where, shotAt, accepted } = await readyToShoot(ctx, args, mode, picked);
  // Each scenario is built once for the run, and copied for each start.
  const cache = join(ctx.out, "scenarios");
  rmSync(cache, { recursive: true, force: true });
  mkdirSync(cache, { recursive: true });
  wfApp(ctx, "stop");
  const reached = picked.filter((screen) => parseReach(screen.reach));
  const unreached = picked.filter((screen) => !parseReach(screen.reach));
  const notReached = unreached.map((screen) => `${screen.name} (${screen.reach})`);
  const started = Date.now();
  const problems = await shootAll(ctx, reached, shots, cache, where.jobs);
  // How long a chunk-end run took here, so the next is estimated from it; a run with a failed screen is no measure, nor is a sample, mostly the apps starting.
  if (chunkEnd(mode)) keepTime(ctx.root, { screens: reached.length, failed: reached.filter((screen) => problems[screen.name]).length, shots, ms: Date.now() - started, jobs: where.jobs, show: where.show });
  const { latest, toRead, failed, failedNames } = compareShots(ctx, reached, shots, problems, accepted);
  wfApp(ctx, "stop");
  rmSync(cache, { recursive: true, force: true });
  writeFileSync(join(ctx.latest, "hashes.json"), JSON.stringify(latest, null, 1));
  writeFileSync(ctx.toRead, JSON.stringify(toRead, null, 1));
  // Where the run was shot, so an accept later marks the commit its pictures show, not the one it is made at.
  writeFileSync(ctx.run, JSON.stringify({ mode, shots, at: shotAt.at, dirty: shotAt.dirty, snapshot: shotAt.snapshot, failed: failed.length, failedNames, unreached: unreached.map((screen) => screen.name), ...(areas ? { areas } : {}) }, null, 1));
  printRun({ ...chosen, reached, notReached, toRead, failed });
  return failed.length ? 1 : 0;
}

/** The listed pictures on contact sheets, for a first look that costs less. */
function sheets(ctx) {
  const items = existsSync(ctx.toRead) ? JSON.parse(readFileSync(ctx.toRead, "utf8")) : [];
  const dir = join(ctx.out, "sheets");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const pictures = items.flatMap((item) =>
    item.pictures.map((path) => [path, `${item.name} ${path.split(`${item.name}-`).pop().replace(".png", "")}`]),
  );
  for (let at = 0; at < pictures.length; at += ON_A_SHEET) {
    const out = join(dir, `sheet-${at / ON_A_SHEET}.png`);
    const labelled = pictures.slice(at, at + ON_A_SHEET).flatMap(([path, label]) => ["-label", label, path]);
    execFileSync(magickProgram(), ["montage", "-pointsize", "18", "-background", "#333", "-fill", "white", ...labelled, "-tile", "2x3", "-geometry", "900x+4+4", out]);
    console.log(out);
  }
}


/** A chunk end deferred the review: count it, and shoot nothing. */
function defer(ctx) {
  const at = headCommit(ctx.root);
  const state = withRecordLock(ctx.record, (check) => {
    const next = afterDefer(readState(ctx.state, baseRef(ctx.config), ctx.root), at);
    check();
    writeState(next, ctx.state);
    keepMarks(ctx, next);
    return next;
  });
  console.log(`Deferred ${state.deferred.count} times, last at ${state.deferred.at}. The lists keep growing until a run.`);
}

/** The build order and the done list, for a chunk's stories and status. */
function chunkTexts(ctx) {
  return readBuildOrder(ctx.root, ctx.config);
}

/** The list covers every frame row and every scenario. No app, so it can run in a project's checks. */
function check(ctx) {
  const screens = screensHere(ctx);
  const problems = coverage(screens, scenarioNames(ctx), chunkTexts(ctx), ctx.root);
  for (const line of problems) console.log(line);
  if (problems.length) {
    console.log(`${problems.length} to fix. See the screen-review skill, "The screen list".`);
  } else console.log("Every frame and scenario is on the screen list.");
  console.log(reachLine(reachCounts(screens)));
  return problems.length ? 1 : 0;
}

/** The screen gate. At chunk end, every frame showing the chunk's stories is reached, or waits on a later chunk; at chunk start (`start`), each has a Reach or waits on a chunk. */
function gate(ctx, chunk, start = false) {
  const texts = chunkTexts(ctx);
  const stories = chunkStories(chunk, [texts.buildOrder, texts.done]);
  if (!stories) throw new Error(`no chunk ${chunk} in the build order or the done list`);
  const problems = gateProblems(screensHere(ctx), chunk, stories, { start });
  for (const line of problems) console.log(line);
  if (problems.length) {
    console.log(`${problems.length} of chunk ${chunk}'s frames ${start ? "have no plan to be reached" : "are not reached"}. Reach each, or with the designer's yes name the chunk that will: "none, <chunk>: <reason>".`);
  } else console.log(start ? `Every frame showing chunk ${chunk}'s stories is reached, or waits on this chunk or a later one.` : `Every frame showing chunk ${chunk}'s stories is reached or waits on a later chunk.`);
  return problems.length ? 1 : 0;
}


/** `wf screens ...`; resolves to the exit code. */
export async function screens(root, config, args) {
  const ctx = runContext(root, config);
  const moved = retiredRuns(config);
  if (moved) console.log(`screens.headless, screens.jobsMax, and screens.display do nothing since v0.87.0; write this in .workflow/config.json in their place: "screens": { "runs": ${JSON.stringify(moved)} }`);
  if (args[0] === "scope") await scope(ctx, args.slice(1));
  else if (args.includes("--check")) return check(ctx);
  else if (args.includes("--gate")) return gate(ctx, flagValue(args, "--gate"), args.includes("--start"));
  else if (args.includes("--accept")) await accept(ctx, args);
  else if (args.includes("--defer")) defer(ctx);
  else if (args.includes("--sheets")) sheets(ctx);
  else if (args.includes("--brief")) writeBriefs(ctx);
  else if (args.includes("--worker")) worker(ctx, flagValue(args, "--worker"));
  else return (await run(ctx, args)) ?? 0;
  return 0;
}
