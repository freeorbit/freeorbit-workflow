// `wf screens --accept`: a run's pictures become the accepted ones, and each
// screen it took is marked at the commit the run was shot at. The run itself
// is run.mjs; what a mark is, state.mjs.

import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { keepBuilt, keepsBuilt } from "./built.mjs";
import { chunkEnd, readAccepted, screensHere, why } from "./context.mjs";
import { dueLists, untilAccepted } from "./due.mjs";
import { withRecordLock } from "./lock.mjs";
import { currentState, listsFrom } from "./scope.mjs";
import { afterAccept, headCommit, markOf, onHistory, pinMarks, pruneSnapshots, readState, writeRecord, writeState } from "./state.mjs";

/**
 * The names an accept was given, with each @<file> read as one name a line.
 * `--except` and the flags are not names.
 */
export function acceptNames(args, root) {
  return args
    .filter((arg) => !arg.startsWith("--"))
    .flatMap((arg) => (arg.startsWith("@") ? readFileSync(join(root, arg.slice(1)), "utf8").split("\n") : [arg]))
    .map((name) => name.trim())
    .filter(Boolean);
}

/**
 * Which of a run's screens an accept takes: all of them, only the named
 * ones, or with `except` all but the named ones. Throws on a name the run
 * did not shoot, so a mistyped name accepts nothing.
 */
export function takenBy(latest, names, except) {
  const all = Object.keys(latest);
  const unknown = names.filter((name) => !(name in latest));
  if (unknown.length) throw new Error(`not in the last run: ${unknown.join(", ")}. Nothing was accepted.`);
  if (except && !names.length) throw new Error("usage: wf screens --accept --except <screen> ..., or @<file> with one name a line");
  if (!names.length) return all;
  return except ? all.filter((name) => !names.includes(name)) : all.filter((name) => names.includes(name));
}

/**
 * The pictures an accept moves forward with it, as [screen, picture]: each of
 * a screen's own pictures nothing has reached since its mark, so the marks
 * stay a few commits and not one for every run. None when the run was shot
 * with uncommitted changes no snapshot holds, or there is no screens.scope to
 * say what is due;
 * never a screen `held`, or one that waits for an accept (untilAccepted); and
 * only a mark on the history of `at`, so a mark is never moved back.
 */
async function settledPictures(ctx, state, accepted, screens, at, run, held) {
  if ((run.dirty && !run.snapshot) || !ctx.config.screens.scope) return [];
  const own = (name) => {
    const shots = Object.keys(state.marks[name] ?? {});
    return shots.length ? shots : ["wide-default"];
  };
  const lists = listsFrom(ctx, state);
  const listed = screens.map((screen) => screen.name);
  const pairs = [];
  for (const shot of new Set(listed.flatMap(own))) {
    const names = listed.filter((name) => own(name).includes(shot) && !held.has(name));
    const { deep } = await dueLists(names, state, [shot], lists, `origin/${ctx.config.design.base}`, untilAccepted(screens, state, accepted, [shot]));
    for (const name of names) if (!deep.has(name)) pairs.push([name, shot]);
  }
  const onIt = onHistory(ctx.root, pairs.map(([name, shot]) => markOf(state, name, shot, `origin/${ctx.config.design.base}`)), at);
  return pairs.filter(([name, shot]) => onIt.has(markOf(state, name, shot, `origin/${ctx.config.design.base}`)));
}

/**
 * The latest hashes become the accepted ones: the whole run's, or only the
 * screens named, or with --except all but those. Only screens shot in this
 * run move, and only their pictures taken this run. While the board shows
 * built screens, each one's Default picture is copied to design.built.
 *
 * Each picture taken is marked at the commit the run was shot at, whatever
 * the run: light, deep, one area, a chunk, or some screens. A screen that
 * failed to shoot, or a changed one left out, keeps its mark and is pending,
 * due until an accept takes it; a screen the run could not reach is marked,
 * since it was looked at. Pictures nothing has reached since their marks move
 * with it (settledPictures). A chunk-end run, light, targeted, or deep, is also the last
 * run, and clears a deferral, once; a sample is not.
 */
export async function accept(ctx, args = []) {
  const hashes = join(ctx.latest, "hashes.json");
  // The run as it was when this started, to see under the lock that it is still that run.
  const textOf = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
  const [latestText, runText] = [textOf(hashes), textOf(ctx.run)];
  const latest = latestText === null ? {} : JSON.parse(latestText);
  const named = takenBy(latest, acceptNames(args, ctx.root), args.includes("--except"));
  const run = runText === null ? {} : JSON.parse(runText);
  // Everything is worked out before the first write, so an accept that fails changes nothing.
  const at = run.at ?? headCommit(ctx.root);
  if (!/^[0-9a-f]{7,64}$/.test(at)) throw new Error(`the last run's commit, ${JSON.stringify(at)}, is not a commit id; run it again`);
  const converted = await currentState(ctx);
  const screens = screensHere(ctx);
  // A screen left out that did not change was shot and matches what is accepted, so it is taken too, unless it is pending:
  // another branch's fault may be what holds it. The changed ones are left to read.
  const before = readAccepted(ctx);
  const changed = new Set(Object.keys(latest).filter((name) => why(latest[name], before[name])));
  const leftOut = Object.keys(latest).filter((name) => !named.includes(name) && (changed.has(name) || converted.pending?.includes(name)));
  const taken = Object.keys(latest).filter((name) => !leftOut.includes(name));
  const unreached = run.unreached ?? [];
  const marked = Object.fromEntries(taken.map((name) => [name, Object.keys(latest[name]).filter((key) => key !== "frame")]));
  for (const name of unreached) marked[name] = run.shots ?? ["wide-default"];
  // A changed screen left out, or one that did not shoot, stays due until an accept takes it.
  const held = [...leftOut, ...(run.failedNames ?? [])].filter((name) => !Object.hasOwn(marked, name));
  const settled = await settledPictures(ctx, converted, before, screens, at, run, new Set([...held, ...(converted.pending ?? [])]));
  const { state, took, moved } = withRecordLock(ctx.record, (check) => {
    if (textOf(hashes) !== latestText || textOf(ctx.run) !== runText) throw new Error("another run was shot while this accept waited. Nothing was written; read that run, then accept it");
    const accepted = readAccepted(ctx);
    // The state is read before the first write: git, checking its commits, may fail or run out of time.
    const read = readState(ctx.state, `origin/${ctx.config.design.base}`, ctx.root);
    // A record from before marks is converted above; a deferral or a screen left open since is carried over.
    const kept = read.version === 2 ? read : { ...converted, deferred: read.deferred, pending: [...new Set([...(converted.pending ?? []), ...Object.keys(read.open)])] };
    // A screen nobody read, as it was unchanged, that another worktree accepted or held since this started is left as that made it.
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const moved = taken.filter(
      (name) => !changed.has(name) && (!same(accepted[name], before[name]) || !same(kept.marks[name], converted.marks[name]) || (kept.pending?.includes(name) && !converted.pending?.includes(name))),
    );
    for (const name of moved) delete marked[name];
    const took = Object.fromEntries(taken.filter((name) => !moved.includes(name)).map((name) => [name, latest[name]]));
    for (const [name, now] of Object.entries(took)) accepted[name] = { ...accepted[name], ...now };
    // Settled was worked out before the lock: a mark another worktree changed since, or a screen it held, is left as it is.
    const still = settled.filter(([name, shot]) => kept.marks[name]?.[shot] === converted.marks[name]?.[shot] && !kept.pending?.includes(name) && !moved.includes(name));
    const next = afterAccept(kept, marked, at, chunkEnd(run.mode), { settled: still, held, unreached });
    check();
    // The state first: cut off between the two, what is left out is already held, and a screen taken still reads as changed.
    writeState(next, ctx.state);
    writeRecord(ctx.accepted, JSON.stringify(accepted, null, 1));
    keepMarks(ctx, next);
    return { state: next, took, moved };
  });
  // Old snapshots no mark names go, outside the lock: only those past SNAPSHOT_DAYS, which no run in a worktree still waits on.
  pruneSnapshots(ctx.root, state);
  const toRead = existsSync(ctx.toRead) ? JSON.parse(readFileSync(ctx.toRead, "utf8")).filter((item) => leftOut.includes(item.name)) : [];
  if (toRead.length) writeFileSync(ctx.toRead, JSON.stringify(toRead, null, 1));
  else rmSync(ctx.toRead, { force: true });
  // The run stays, with where it was shot, while a changed screen is left out; the screens it could not reach are marked once.
  if (leftOut.length) {
    writeFileSync(hashes, JSON.stringify(Object.fromEntries(leftOut.map((name) => [name, latest[name]])), null, 1));
    // Recorded once: a later accept of what is left counts no chunk end and marks no unreached screen again.
    writeFileSync(ctx.run, JSON.stringify({ ...run, mode: null, at, unreached: [], failedNames: [] }, null, 1));
  } else {
    rmSync(hashes, { force: true });
    rmSync(ctx.run, { force: true });
  }
  // The long spelling of each, as git gives the record: Windows may name a folder by its short 8.3 name too.
  const shared = ctx.record !== join(realpathSync.native(ctx.root), ".cache", "screens");
  const toReadStill = leftOut.filter((name) => changed.has(name)).length;
  console.log(`Accepted ${Object.keys(took).length} screens${toReadStill ? `, left ${toReadStill} to read` : ""}${shared ? `, in ${ctx.record}, which every worktree shares` : ""}.`);
  if (keepsBuilt(ctx.config)) {
    const { copied, removed } = keepBuilt(ctx.root, ctx.config, took, ctx.latest);
    if (copied.length || removed.length) console.log(`Built screens for the board: ${copied.length} copied, ${removed.length} removed, in ${ctx.config.design.built}; commit them so the board shows them.`);
  }
  console.log(`Marked ${Object.keys(marked).length} screens at ${at.slice(0, 7)}${chunkEnd(run.mode) ? `, and the ${run.mode} run as the last at ${state.last.slice(0, 7)}` : ""}.`);
  if (run.mode === "sample") console.log("A sample is a look, not the chunk-end review: the screens it left are still due, and a deferral stands.");
  if (toReadStill) console.log(`The ${toReadStill} changed screens left out keep their marks, so they stay due until accepted.`);
  if (leftOut.length > toReadStill) console.log(`${leftOut.length - toReadStill} unchanged screens left out were already left out of an accept, so they stay due: accept them by name if their fault is gone.`);
  if (moved.length) console.log(`Not taken, as another worktree accepted or held them while this worked: ${moved.join(", ")}.`);
}

/** Pin what the record just written marks, and say so when git could not. */
export function keepMarks(ctx, state) {
  const problem = pinMarks(ctx.root, state);
  if (problem) console.log(`git could not keep the marks' commits (${problem}): one it cleans up later leaves its screens due again.`);
}
