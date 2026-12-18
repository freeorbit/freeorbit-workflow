// `wf ready <track> [chunk]` and `wf done <track> [chunk]`: the facts a track
// needs before work starts and before its pull request, each OK, FAIL, or
// SKIP, then the judgement items for the agent to answer itself. Three
// tracks fit the ceremony to the change:
//
//   quick  a docs or tool fix: no chunk start or end, no review
//   chunk  a few whole stories: chunk start, build, chunk end
//   area   a new area: the four steps, then its chunks
//
// It runs the project's own commands, from `tracks` and the rest of the
// config, and knows no feature. A project whose chunks carry a tracker's ref
// (buildOrder.ref) names a chunk by its ref too, or by none: the ref then
// comes from the pull request's title, then the branch.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { lf, matcher } from "./config/config.mjs";
import { mergeBase } from "../shared/process.mjs";
import { ledgerFiles, ledgerOnlyAfter, reviewCovers } from "../features/review/lib/review.mjs";
import { chunkRows, findChunk, rowsByRef } from "./docs/shape.mjs";
import { CHUNK_ID, chunkId, laneOf, waitsOn } from "./lanes.mjs";
import { isRef, refOf, refPattern } from "../features/git/lib/refs.mjs";
import { nameForm } from "../features/git/lib/hooks.mjs";
import { gitProgram, shell, spawnProgram } from "../shared/shell.mjs";
import { LOW_NOTE } from "../features/testdata/lib/trace.mjs";
import { featuresOn, gateOwner } from "./switches.mjs";

const WF = fileURLToPath(new URL("../bin/wf.mjs", import.meta.url));

export const TRACKS = ["quick", "chunk", "area"];

const git = (root, ...args) => spawnSync(gitProgram(), args, { cwd: root, encoding: "utf8" });
const lines = (out) => out.split("\n").filter(Boolean);
// The changed paths as they are: unquoted, so a name with a byte past ASCII or a tab is read whole, and a move as both its paths.
const DIFF = ["-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "-z"];
const names = (out) => out.split("\0").filter(Boolean);

/**
 * A chunk is named by its id, such as CH-01 or CH-01b, or a lane of one, such as
 * CH-01-fe, so it is safe in a command. An older id with no prefix, such as 35i, still reads.
 */
export const CHUNK = CHUNK_ID;

/**
 * Files this branch changes from its base, committed or not, or null when the
 * base cannot be found. The remote's base wins, since a local one is often behind.
 */
export function changedFiles(root, base, env = process.env) {
  // On a pull request in CI, HEAD is GitHub's merge commit, and its first parent is the base it merges into,
  // as the check workflow's changes job reads it; so two commits are enough. A commit that is not a merge has none to read.
  if (env.GITHUB_EVENT_NAME === "pull_request") {
    if (git(root, "rev-parse", "--verify", "--quiet", "HEAD^2").status !== 0) return null;
    return names(git(root, ...DIFF, "HEAD^1", "HEAD").stdout);
  }
  const at = mergeBase(root, base);
  if (!at) return null;
  const committed = names(git(root, ...DIFF, at).stdout);
  const untracked = names(git(root, "ls-files", "-z", "--others", "--exclude-standard").stdout);
  return [...new Set([...committed, ...untracked])];
}

/** Files outside the quick track's paths: a change to them is a chunk. */
export function outsideQuick(files, config) {
  const quick = matcher(config.tracks.quickPaths);
  // Stories and test-data specs are docs that drive tests, so a change to them is a chunk.
  const heavy = matcher([...config.tracks.notQuick, ...config.stories.files]);
  return files.filter((file) => !quick(file) || heavy(file));
}

/** A chunk's row as { chunk, status, waitsOn, ... }, in the build order or the done list, by its id such as "CH-01". */
export function chunkRow(texts, chunk) {
  return findChunk(texts, chunk);
}

/** A chunk's row from the build order, or null. */
function rowOf(ctx) {
  return findChunk([ctx.read(ctx.config.buildOrder.file)], ctx.chunk);
}

const ok = (note = "") => ({ status: "OK", note });
const fail = (note) => ({ status: "FAIL", note });
const skip = (note) => ({ status: "SKIP", note });
const passes = (result) => result.status === 0;

/** The outside calls a check makes; a test passes stand-ins in `io`. */
function context(root, config, track, phase, chunk, io, flags = []) {
  return {
    config,
    track,
    phase,
    chunk,
    flags,
    sh: io.sh ?? ((command) => spawnSync(shell(), ["-c", command], { cwd: root, encoding: "utf8" })),
    // The kit's own steps run with no shell, so an argument is never parsed as a command.
    // This kit's own wf, run by this Node: no npx, which Windows has only as npx.cmd, and no second package lookup.
    wf: io.wf ?? ((args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8" })),
    read: io.read ?? ((path) => (existsSync(join(root, path)) ? lf(readFileSync(join(root, path), "utf8")) : "")),
    branch: io.branch ?? (() => git(root, "branch", "--show-current").stdout.trim()),
    head: io.head ?? (() => git(root, "rev-parse", "--short", "HEAD").stdout.trim()),
    files: io.files ?? (() => changedFiles(root, config.design.base)),
    ledgerOnlyAfter: io.ledgerOnlyAfter ?? ledgerOnlyAfter(root, ledgerFiles(config)),
  };
}

function command(ctx, label, cmd) {
  if (!cmd) return skip(`no command set for ${label}`);
  return passes(ctx.sh(cmd)) ? ok() : fail(`\`${cmd}\` failed`);
}

/** The questions of the lists that belong to one feature, by words only they hold, and the feature. */
const QUESTION_OWNERS = [["`wf testdata", "testdata"], ["the screen review", "screens"]];

/** Each scripted check, by name: its label and how it runs. */
export const CHECKS = {
  onBranch: ["on a work branch, not the base", (ctx) => {
    const { base } = ctx.config.design;
    const branch = ctx.branch();
    const form = `a branch named ${nameForm(ctx.config)}`;
    if (!branch) return fail(`not on a branch (a detached HEAD); start ${form}`);
    return branch === base ? fail(`on ${base}; start ${form}`) : ok(branch);
  }],
  quickPaths: ["the change stays within the quick track's paths", (ctx) => {
    const changed = ctx.files();
    if (!changed) return fail(`cannot find the merge base with ${ctx.config.design.base}; fetch it first`);
    const outside = outsideQuick(changed, ctx.config);
    if (!outside.length) return ok();
    const more = outside.length > 5 ? ", and more" : "";
    return fail(`it changes ${outside.slice(0, 5).join(", ")}${more}: use the chunk track`);
  }],
  quickCheck: ["the project's quick check passes", (ctx) => command(ctx, "the quick check", ctx.config.tracks.check)],
  fullCheck: ["the project's full check passes", (ctx) => command(ctx, "the full check", ctx.config.tracks.fullCheck)],
  docCheck: ["docs are in step", (ctx) => (passes(ctx.wf(["doc:check"])) ? ok() : fail("`wf doc:check` failed"))],
  signoffs: ["no open sign-offs", (ctx) => (passes(ctx.wf(["signoffs"])) ? ok() : fail("`wf signoffs` lists open needs lines"))],
  chunkNamed: ["the chunk is named", (ctx) => (ctx.chunk ? ok(ctx.chunk) : fail(`say the chunk: wf ${ctx.phase} ${ctx.track} <chunk>`))],
  rowFound: ["its row is in the build order", (ctx) => {
    const { file, done } = ctx.config.buildOrder;
    if (!ctx.chunk) return skip("no chunk named");
    if (chunkRow([ctx.read(file)], ctx.chunk)) return ok();
    if (chunkRow([ctx.read(done)], ctx.chunk)) return fail(`${ctx.chunk} is already done`);
    return fail(`no row for ${ctx.chunk} in ${file}`);
  }],
  waitsDone: ["every row it waits on is done", (ctx) => {
    const row = ctx.chunk ? rowOf(ctx) : null;
    const waits = waitsOn(row?.waitsOn);
    if (!waits.length) return skip("it waits on nothing");
    const doneIds = chunkRows(ctx.read(ctx.config.buildOrder.done)).map((done) => chunkId(done.chunk));
    const unmet = waits.filter((wait) => !doneIds.includes(wait));
    return unmet.length ? fail(`${unmet.join(" and ")} must be merged first`) : ok(waits.join(", "));
  }],
  contractCheck: ["the contract passes its check", (ctx) => {
    if (!laneOf(ctx.chunk ?? "")) return skip("not a lane");
    return command(ctx, "lanes.contract.check", ctx.config.lanes.contract.check);
  }],
  contractBreaking: ["the contract has no breaking change from the base", (ctx) => {
    if (!laneOf(ctx.chunk ?? "")) return skip("not a lane");
    const cmd = ctx.config.lanes.contract.breaking;
    if (!cmd) return skip("no command set for lanes.contract.breaking");
    if (passes(ctx.sh(cmd))) return ok();
    // A breaking change is the front end's and the back end's to agree, recorded before the pull request.
    if (ctx.flags.includes("--agreed")) return ok("breaking, agreed by both lanes");
    return fail("a breaking change: ask developer:frontend and developer:backend, record it with wf decision add, then run wf done with --agreed");
  }],
  idClashes: ["no ID this branch adds is taken on main or an open branch", (ctx) => {
    const run = ctx.wf(["id", "--clashes"]);
    const out = String(run.stdout ?? "").trim().split("\n").filter(Boolean);
    // A note, such as a fetch that failed, is said with the pass, so a check against old branches is never silent.
    const notes = out.filter((line) => /^(Could not fetch|No origin|.* shares no history)/.test(line));
    if (passes(run)) return ok(notes.join("; "));
    const clashes = out.filter((line) => /: also new on /.test(line));
    if (clashes.length) return fail(`${clashes.join("; ")}; renumber them to the next ones free on every branch`);
    return fail(`\`wf id --clashes\` could not check: ${String(run.stderr || run.stdout || `exit ${run.status}`).trim().split("\n").pop()}`);
  }],
  reviewed: ["the code review covers HEAD", (ctx) => (reviewCovers(ctx.read(ctx.config.logs.ledger), ctx.head(), ctx.ledgerOnlyAfter) ? ok() : fail("run or defer the code review at HEAD, or at a commit followed only by ledger edits"))],
  checksProven: ["every acceptance line the chunk end holds (the high-risk ones, or all by testdata.chunkScope), and each product or safety rule, is proven, walked, left to a later chunk, or disputed", (ctx) => {
    const mode = ctx.config.testdata?.chunkChecks ?? "fail";
    if (mode === "off") return skip("testdata.chunkChecks is off");
    if (!ctx.chunk) return skip("no chunk named");
    if (!ctx.config.areas.some((area) => area.docs && ctx.read(`${area.docs}/test-data/README.md`))) return skip("no test-data spec in this project");
    const run = ctx.wf(["testdata", "trace", "--chunk", ctx.chunk]);
    // Low-risk lines no test cites pass, with their count carried into wf done for the sign-off page.
    const at = String(run.stdout ?? "").indexOf(LOW_NOTE);
    const low = at < 0 ? 0 : Number.parseInt(String(run.stdout).slice(at + LOW_NOTE.length), 10) || 0;
    const lowNote = low ? `${low} low-risk ${low === 1 ? "line has" : "lines have"} no test, not gated` : "";
    if (passes(run)) return ok(lowNote);
    // 1 is the answer, lines or rules proven by nothing; anything else means the trace could not say, which never passes.
    if (run.status !== 1) return fail(`\`wf testdata trace --chunk ${ctx.chunk}\` could not run: ${String(run.stdout || run.stderr || `exit ${run.status}`).trim().split("\n")[0]}`);
    if (mode === "warn") return ok(`testdata.chunkChecks is warn: \`wf testdata trace --chunk ${ctx.chunk}\` lists acceptance lines or rules proven by nothing${lowNote ? `; ${lowNote}` : ""}`);
    return fail(`\`wf testdata trace --chunk ${ctx.chunk}\` lists acceptance lines or rules proven by nothing: a test that cites each, a proof-table row with walk or a later chunk, or a dispute row`);
  }],
  modelMatches: ["each data model the chunk approved is the one its migrations build", (ctx) => {
    if (!ctx.chunk) return skip("no chunk named");
    const run = ctx.wf(["ask", "model-check", "--chunk", ctx.chunk]);
    const out = String(run.stdout ?? "").trim().split("\n").filter(Boolean);
    if (passes(run)) return out[0]?.startsWith("No data model page") ? skip("no data model page in this chunk") : ok(out.filter((l) => l.startsWith("SKIP")).join("; "));
    const fails = out.filter((l) => l.startsWith("FAIL ")).map((l) => l.slice(5));
    return fail(fails.length ? `${fails.slice(0, 3).join("; ")}${fails.length > 3 ? `; and ${fails.length - 3} more` : ""}; \`wf ask model-check --chunk ${ctx.chunk}\` lists them` : `\`wf ask model-check --chunk ${ctx.chunk}\` could not run: ${String(run.stderr || `exit ${run.status}`).trim().split("\n").pop()}`);
  }],
  // At chunk start a frame waiting on this chunk is the plan; at chunk end it is one not reached.
  screenGate: ["the chunk's frames pass the screen gate for this end of the chunk", (ctx) => {
    if (!ctx.config.screens.scope) return skip("no screen list in this project");
    if (!ctx.chunk) return skip("no chunk named");
    const args = ["screens", "--gate", ctx.chunk, ...(ctx.phase === "ready" ? ["--start"] : [])];
    return passes(ctx.wf(args)) ? ok() : fail(`\`wf ${args.join(" ")}\` lists frames`);
  }],
};

/** Each track's lists: a check's name, or a question for the agent to answer. */
const LISTS = {
  quick: {
    ready: ["onBranch", "Is this a fix to docs, tools, or the workflow, with no story, screen, or app code? If not, use the chunk track."],
    done: ["onBranch", "quickPaths", "quickCheck", "docCheck", "signoffs", "idClashes"],
  },
  chunk: {
    ready: [
      "onBranch",
      "chunkNamed",
      "rowFound",
      "waitsDone",
      "screenGate",
      "Has `wf testdata stale <area> --chunks <this>,<next>` run, and each story it lists been refreshed?",
      "Have the stories been checked against the frames, both ways, and each drift raised?",
      "Is each question this chunk raises asked, once, of the role that owns it?",
      "Does an outside service the chunk uses have a real call made and a stand-in built?",
    ],
    done: [
      "onBranch",
      "chunkNamed",
      "fullCheck",
      "modelMatches",
      "contractCheck",
      "contractBreaking",
      "docCheck",
      "reviewed",
      "screenGate",
      "checksProven",
      "signoffs",
      "idClashes",
      "Are the chunk's walk checks, which `wf testdata trace --chunk` lists, on the owner's sign-off page, each done or objected?",
      "If UI files or frames changed, has the screen review run after the code review's fixes?",
      "Is the chunk's row moved to Waiting or to the done list, and any wasted effort logged?",
    ],
  },
  area: {
    ready: ["onBranch", "Is the area in the config's areas, with its story prefix and docs folder?", "Step 1: are its stories and flows written, before any screen or stack?"],
    done: ["docCheck", "idClashes", "Are Steps 1 to 3 done in the build order's Areas table, with the area's chunks added?", "Each chunk then runs the chunk track."],
  },
};

/** The questions a lane adds to the chunk track's lists. */
export const LANE_ASKS = {
  ready: {
    contract: ["Are both specialties, developer:frontend and developer:backend, here to agree the contract?"],
    fe: ["Is this lane in a worktree of its own, on a branch no other lane uses?", "Does the front end run against the contract's mock, not the real service?"],
    be: ["Is this lane in a worktree of its own, on a branch no other lane uses?"],
    integration: ["Are the fe and be lanes both merged, so this branch starts from main with both?"],
  },
  done: {
    contract: ["Does the mock answer every call the chunk's stories need, from the synthetic test data?"],
    fe: ["Do the screens match their frames against the mock, after the screen review?"],
    be: ["Do the service's contract tests pass against the synthetic data?"],
    integration: ["Is the mock gone from the app's wiring, and do the end-to-end journeys and the stories' acceptance pass?"],
  },
};

/**
 * The steps for a track and phase: [label, run] pairs, where run returns
 * { status: "OK" | "FAIL" | "SKIP", note }, and plain strings, the questions
 * for the agent to answer.
 */
export function steps(root, config, track, phase, chunk, io = {}, flags = []) {
  const lane = track === "chunk" && laneOf(chunk ?? "");
  const base = LISTS[track]?.[phase];
  if (!base) throw new Error(`no ${phase} list for track ${track}; one of ${TRACKS.join(", ")}`);
  const asks = lane && Object.hasOwn(LANE_ASKS[phase], lane.lane) ? LANE_ASKS[phase][lane.lane] : [];
  const list = [...base, ...asks];
  const ctx = context(root, config, track, phase, chunk, io, flags);
  const on = io.featuresOn ?? featuresOn(config, root);
  // A question about a feature that is off is not asked: the test-data refresh with testdata off, say.
  const asked = list.filter((item) => CHECKS[item] || !QUESTION_OWNERS.some(([words, owner]) => item.includes(words) && !on.has(owner)));
  return asked.map((item) => {
    if (!CHECKS[item]) return item;
    const [label, check] = CHECKS[item];
    // A gate of a feature that is off is not asked for: the code review with review off, say.
    const owner = gateOwner(item);
    if (owner && !on.has(owner)) return [label, () => skip(`${owner} is off`)];
    return [label, () => check(ctx)];
  });
}

/** The open pull request's title for this branch, or "" when there is none or gh cannot say within four seconds. */
function prTitle(root) {
  const run = spawnProgram("gh", ["pr", "view", "--json", "title", "--jq", ".title"], { cwd: root, encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  return run.status === 0 ? run.stdout.trim() : "";
}

/**
 * The chunk a ref names, as { chunk, note } or { problem }. A chunk's lanes
 * share its ref, so a ref with lanes asks for the lane.
 */
export function chunkOfRef(config, read, ref) {
  const rows = rowsByRef([read(config.buildOrder.file), read(config.buildOrder.done)], ref);
  const ids = [...new Set(rows.map((row) => chunkId(row.chunk)))];
  if (!ids.length) return { problem: `no chunk has Ref ${ref} in ${config.buildOrder.file} or ${config.buildOrder.done}; add it to the chunk's row` };
  if (ids.length > 1) return { problem: `Ref ${ref} is on ${ids.join(", ")}; name the one: wf <ready | done> chunk <${ids.join(" | ")}>` };
  return { chunk: ids[0] };
}

/**
 * The chunk a track runs for: the one named, by its ID or its ref, or, with
 * none named and buildOrder.ref set, the one whose ref the pull request's
 * title or the branch carries. { chunk, note } or { problem }.
 */
export function chosenChunk(root, config, track, chunk, io = {}) {
  if (track !== "chunk" || !refPattern(config)) return { chunk };
  const read = io.read ?? ((path) => (existsSync(join(root, path)) ? lf(readFileSync(join(root, path), "utf8")) : ""));
  if (chunk !== undefined) {
    // An older chunk id can be a bare number, such as 35, so a ref is tried first unless the name starts CH-.
    if (/^CH-/i.test(chunk) || !isRef(chunk, config)) return { chunk };
    const found = chunkOfRef(config, read, chunk);
    return found.chunk ? { chunk: found.chunk, note: `${found.chunk}, from Ref ${chunk}` } : found;
  }
  const branch = (io.branch ?? (() => git(root, "branch", "--show-current").stdout.trim()))();
  const title = (io.prTitle ?? (() => prTitle(root)))();
  const ref = refOf({ title, branch }, config);
  if (!ref) return { chunk };
  const found = chunkOfRef(config, read, ref);
  const from = refOf({ title }, config) === ref ? "the pull request's title" : "the branch";
  return found.chunk ? { chunk: found.chunk, note: `${found.chunk}, from Ref ${ref} in ${from}` } : found;
}

/** Run a track's list and print it; resolves to 1 when any step failed. */
export function runTrack(root, config, phase, [track, named, ...flags], io = {}, log = console.log) {
  const chosen = chosenChunk(root, config, track, named, io);
  if (chosen.problem) {
    log(`FAIL the chunk is named: ${chosen.problem}`);
    return 1;
  }
  const chunk = chosen.chunk;
  if (chosen.note) log(`Chunk: ${chosen.note}.`);
  const lane = chunk && laneOf(chunk);
  const known = !lane || config.lanes.names.includes(lane.lane);
  // --agreed accepts a breaking contract change, so it belongs only to a lane's wf done.
  const flagsFit = flags.every((flag) => flag === "--agreed") && (!flags.length || (phase === "done" && track === "chunk" && lane));
  if (!TRACKS.includes(track) || (chunk !== undefined && !CHUNK.test(chunk)) || !known || !flagsFit) {
    const byRef = refPattern(config) ? ", or the chunk's Ref" : "";
    log(`Usage: wf ${phase} <${TRACKS.join(" | ")}> [chunk] [--agreed], a chunk such as CH-01 or a lane such as CH-01-fe (${config.lanes.names.join(", ")})${byRef}; --agreed only with wf done chunk <lane>`);
    return 2;
  }
  let failed = 0;
  const judgement = [];
  for (const step of steps(root, config, track, phase, chunk, io, flags)) {
    if (typeof step === "string") {
      judgement.push(step);
      continue;
    }
    const [label, check] = step;
    const { status, note } = check();
    if (status === "FAIL") failed += 1;
    log(`${status.padEnd(4)} ${label}${note ? `: ${note}` : ""}`);
  }
  for (const question of judgement) log(`ASK  ${question}`);
  log(failed ? `${failed} to fix before ${phase === "ready" ? "starting" : "the pull request"}.` : `Ready for ${phase === "ready" ? "work" : "the pull request"}; answer each ASK yourself.`);
  return failed ? 1 : 0;
}
