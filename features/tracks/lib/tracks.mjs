// `wf ready <track> [chunk]` and `wf done <track> [chunk]`: the facts a track
// needs before work starts and before its pull request, each OK, WARN, FAIL,
// SKIP, or BYPASS, then the judgement items for the agent to answer itself. Three
// tracks fit the ceremony to the change:
//
//   quick  a docs or tool fix: no chunk start or end, no review
//   chunk  a few whole stories: chunk start, build, chunk end; with --follow-up,
//          a fix to a chunk already done, its row left in the done list; with
//          --bypass-full-check "<reason>", an admin's word past a full check that
//          cannot pass here, kept in the chunk's proof file
//   area   a new area: the four steps, then its chunks
//
// It runs the project's own commands, from `tracks` and the rest of the
// config, and knows no project's stack; the review's and the test data's
// gates come from their features, and skip while those are off. The acceptance
// lines are test data's gate while an area has a test-data spec, and the
// tracks' own, linesProven, while none has or test data is off.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { insideReader, lf, matcher, projectWith } from "../../config/lib/config.mjs";
import { chunkPlan, openPlanProblems, plansFolder } from "../../docs/lib/chunkplan.mjs";
import { chunkRows, findChunk } from "../../docs/lib/shape.mjs";
import { CHUNK_ID, chunkId, laneOf, waitsOn } from "../../docs/lib/lanes.mjs";
import { proofPath, readProofFile, withBypass } from "../../docs/lib/logs/proof.mjs";
import { nameForm } from "../../git/lib/hooks.mjs";
import { branchChanges } from "../../git/lib/changes.mjs";
import { gitProgram, shell } from "../../../shared/shell.mjs";
import { featuresOn } from "../../config/lib/switches.mjs";
import * as proof from "../../proof/lib/plain.mjs";
import { plainProof, specHolds } from "../../proof/lib/rule.mjs";
import { sentenceGate } from "../../proof/lib/sentences.mjs";
import { specFor } from "../../proof/lib/spec.mjs";
import { localToday } from "../../../shared/dates.mjs";
import { fail, ok, passes, skip, warn } from "../../../shared/checkresult.mjs";
import { changeInside } from "../../../shared/files.mjs";
import { cleanLine } from "../../../shared/words.mjs";
import { everyHook, hooks } from "../../index.mjs";
import { fullCheckBypass } from "./bypass.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));

export const TRACKS = ["quick", "chunk", "area"];

const git = (root, ...args) => spawnSync(gitProgram(), args, { cwd: root, encoding: "utf8" });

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


/** The outside calls a check makes; a test passes stand-ins in `io`. `bypass` is the full check's, { who, date, reason }, or null. */
function context(root, config, track, phase, chunk, io, flags = [], bypass = null) {
  // The chunk wf done is closing, so a doc:check among the checks it runs asks for no proof yet: it is written once they all pass.
  const { WF_CLOSING: _, ...outer } = process.env;
  const env = phase === "done" && track === "chunk" && chunk ? { ...outer, WF_CLOSING: chunk } : outer;
  // The project's files are listed only once something asks for the plan, and the plan is looked for once.
  let plan = null;
  let listed = null;
  const project = () => (git(root, "rev-parse", "--git-dir").status === 0 ? projectWith(root, config) : { root, config, tracked: [], files: () => "" });
  return {
    config,
    track,
    phase,
    chunk,
    flags,
    bypass,
    sh: io.sh ?? ((command) => spawnSync(shell(), ["-c", command], { cwd: root, encoding: "utf8", env })),
    // The kit's own steps run with no shell, so an argument is never parsed as a command.
    // This kit's own wf, run by this Node: no npx, which Windows has only as npx.cmd, and no second package lookup.
    wf: io.wf ?? ((args) => spawnSync(process.execPath, [WF, ...args], { cwd: root, encoding: "utf8", env })),
    read: io.read ?? ((path) => (existsSync(join(root, path)) ? lf(readFileSync(join(root, path), "utf8")) : "")),
    // For the proof file, which the chunk end writes too: a link that leads out of the project is not followed.
    inside: io.read ?? insideReader(root),
    branch: io.branch ?? (() => git(root, "branch", "--show-current").stdout.trim()),
    head: io.head ?? (() => git(root, "rev-parse", "--short", "HEAD").stdout.trim()),
    plan: () => (plan ??= chunkPlan((listed ??= project()), chunk)),
    plansFolder: () => plansFolder((listed ??= project()), chunk),
    planProblems: () => openPlanProblems((listed ??= project()), chunk, { closing: phase === "done" }),
    on: io.featuresOn ?? featuresOn(config, root),
    // The project as it is now, each time: a check that ran before may have written files. `files` are the changed ones.
    project,
    files: io.files ?? (() => branchChanges(root, config.design.base)),
    root,
    // A test's stand-ins, for a feature's gate to read, such as which commits only edit the ledger for review's.
    io,
  };
}

/** Whether the chunk's acceptance lines are judged by the plain rules, with no test-data spec to say more. */
const plain = (ctx) => plainProof(ctx.config, ctx.on, ctx.read);

/** Whether the run is a follow-up to a chunk already done. */
const followUp = (ctx) => ctx.flags.includes("--follow-up");

function command(ctx, label, cmd) {
  if (!cmd) return skip(`no command set for ${label}`);
  return passes(ctx.sh(cmd)) ? ok() : fail(`\`${cmd}\` failed`);
}

/** The questions of the lists that belong to one feature, by words only they hold, and the feature. */
const QUESTION_OWNERS = [["`wf testdata", "testdata"], ["the screen review", "screens"]];

/** The tracks' own scripted checks, by name: each one's label and how it runs. */
const OWN = {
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
  fullCheck: ["the project's full check passes", (ctx) => {
    const ran = command(ctx, "the full check", ctx.config.tracks.fullCheck);
    const { bypass } = ctx;
    return ran.status === "FAIL" && bypass ? { status: "BYPASS", note: `${ran.note}; bypassed by ${bypass.who} on ${bypass.date}: ${bypass.reason}` } : ran;
  }],
  docCheck: ["docs are in step", (ctx) => (passes(ctx.wf(["doc:check"])) ? ok() : fail("`wf doc:check` failed"))],
  // The chunk named, so its questions and those the branch raised hold its merge; with none, only those the branch raised.
  signoffs: ["no open sign-offs", (ctx) => {
    const run = ctx.wf(["signoffs", ...(ctx.chunk ? ["--chunk", ctx.chunk] : [])]);
    if (passes(run)) return ok();
    // wf signoffs also fails a pull request whose body says no track, which is no sign-off.
    const track = String(run.stdout ?? "").split("\n").find((line) => line.includes("Track: line"));
    return fail(track ? `the pull request's track: ${track.replace(/^[^:]*: /, "")}` : "`wf signoffs` lists open needs lines");
  }],
  followUpDone: ["a follow-up's chunk is done", (ctx) => {
    if (!followUp(ctx)) return skip("not a follow-up");
    const { done } = ctx.config.buildOrder;
    return chunkRow([ctx.read(done)], ctx.chunk) ? ok(ctx.chunk) : fail(`${ctx.chunk} is not in ${done}; leave out --follow-up while it is open`);
  }],
  chunkNamed: ["the chunk is named", (ctx) => (ctx.chunk ? ok(ctx.chunk) : fail(`say the chunk: wf ${ctx.phase} ${ctx.track} <chunk>`))],
  rowFound: ["its row is in the build order", (ctx) => {
    const { file, done } = ctx.config.buildOrder;
    if (!ctx.chunk) return skip("no chunk named");
    const open = chunkRow([ctx.read(file)], ctx.chunk);
    const closed = chunkRow([ctx.read(done)], ctx.chunk);
    // A follow-up fixes a chunk already done, so its row is in the done list and stays there.
    if (followUp(ctx)) return closed ? ok(`${ctx.chunk} is done: a follow-up`) : fail(`${ctx.chunk} is not in ${done}; leave out --follow-up while it is open`);
    if (open) return ok();
    if (closed) return fail(`${ctx.chunk} is already done; a fix to it is a follow-up: wf ${ctx.phase} chunk ${ctx.chunk} --follow-up`);
    return fail(`no row for ${ctx.chunk} in ${file}`);
  }],
  waitsDone: ["every row it waits on is done", (ctx) => {
    if (followUp(ctx)) return skip("a follow-up: the chunk is done");
    const row = ctx.chunk ? rowOf(ctx) : null;
    const waits = waitsOn(row?.waitsOn);
    if (!waits.length) return skip("it waits on nothing");
    const doneIds = chunkRows(ctx.read(ctx.config.buildOrder.done)).map((done) => chunkId(done.chunk));
    const unmet = waits.filter((wait) => !doneIds.includes(wait));
    return unmet.length ? fail(`${unmet.join(" and ")} must be merged first`) : ok(waits.join(", "));
  }],
  planned: ["the chunk's work beyond its stories is planned", (ctx) => {
    const mode = ctx.config.tracks.plan;
    if (mode === "off") return skip("tracks.plan is off");
    if (!ctx.chunk) return skip("no chunk named");
    if (followUp(ctx)) return skip("a follow-up: the chunk is done");
    const { plans, decisions, reason, wrong, wrongRunbooks, place } = ctx.plan();
    // A runbook the chunk is still to write holds nothing up.
    const also = wrongRunbooks.map((why) => `; ${why}`).join("");
    const agreed = decisions.length ? [`agreed in ${decisions.join(", ")}`] : [];
    const problems = plans.length ? ctx.planProblems() : [];
    const lacks = problems.length ? `${problems.slice(0, 3).join("; ")}${problems.length > 3 ? `; and ${problems.length - 3} more, which npx wf plan ${ctx.chunk} lists` : ""}` : "";
    if ((plans.length || agreed.length) && !wrong.length) {
      const said = [...plans, ...agreed].join(", ");
      // The plan is there, so what it lacks holds nothing up, under mandatory too; it is said where the agent looks.
      return lacks ? warn(`${said}: ${lacks}${also}`) : ok(`${said}${also}`);
    }
    if (reason && !wrong.length) return ok(`no plan: ${reason}${also}`);
    // Under suggest the question below says what to do; what is written wrong is said at either.
    if (mode !== "mandatory") return wrong.length ? warn([...wrong, ...(lacks ? [lacks] : [])].join("; ")) : skip("no plan written down");
    return fail(`${wrong.length ? wrong.join("; ") : "it has neither a plan nor a reason for none"}; write "Plan: <path>", for one in ${ctx.plansFolder()}, "Plan: <IDs>" for the decisions it was agreed in, or "Plan: none, <why>", ${place}${lacks ? `. And ${lacks}` : ""}`);
  }],
  linesProven: ["each acceptance line of its stories is shown by a test or a person, or left to a walk or a later chunk", (ctx) => proof.gate(ctx.project(), ctx.chunk, { read: ctx.inside, followUp: followUp(ctx) })],
  sentencesWritten: ["each acceptance line a test shows has a plain sentence of what the test tried", (ctx) => sentenceGate(ctx.project(), ctx.chunk, { read: ctx.inside, followUp: followUp(ctx), ...specFor(ctx.config, ctx.on, ctx.inside) })],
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
  modelMatches: ["each data model the chunk approved is the one its migrations build", (ctx) => {
    if (!ctx.chunk) return skip("no chunk named");
    const run = ctx.wf(["ask", "model-check", "--chunk", ctx.chunk]);
    const out = String(run.stdout ?? "").trim().split("\n").filter(Boolean);
    if (passes(run)) return out[0]?.startsWith("No data model page") ? skip("no data model page in this chunk") : ok(out.filter((l) => l.startsWith("SKIP")).join("; "));
    const fails = out.filter((l) => l.startsWith("FAIL ")).map((l) => l.slice(5));
    return fail(fails.length ? `${fails.slice(0, 3).join("; ")}${fails.length > 3 ? `; and ${fails.length - 3} more` : ""}; \`wf ask model-check --chunk ${ctx.chunk}\` lists them` : `\`wf ask model-check --chunk ${ctx.chunk}\` could not run: ${String(run.stderr || `exit ${run.status}`).trim().split("\n").pop()}`);
  }],
  // At chunk start a frame waiting on this chunk is the plan; at chunk end it is one not reached.
};

/** Each feature's gates, from its gates.mjs, by name, with the feature each is: every feature's, so one that is off is named. */
const FEATURE_GATES = everyHook("gates").flatMap(({ id, gates }) => Object.entries(gates ?? {}).map(([name, gate]) => [name, gate, id]));
const clash = FEATURE_GATES.find(([name], i) => Object.hasOwn(OWN, name) || FEATURE_GATES.findIndex(([other]) => other === name) !== i);
if (clash) throw new Error(`the gate ${clash[0]} is named twice, by the tracks or by two features' gates.mjs`);

/** Each scripted check, by name: the tracks' own, then each feature's. */
export const CHECKS = { ...OWN, ...Object.fromEntries(FEATURE_GATES.map(([name, gate]) => [name, gate])) };

/** The feature each feature gate is, by the gate's name; a gate of a feature that is off is skipped where it is asked for. */
export const GATE_OWNERS = Object.fromEntries(FEATURE_GATES.map(([name, , id]) => [name, id]));

/** Whether tracks.plan has anything to ask of this chunk: one named, whose work is still open. */
const asksPlan = (ctx) => ctx.config.tracks.plan !== "off" && Boolean(ctx.chunk) && !followUp(ctx);

/** The chunk's plan under suggest while nothing is written of one, neither a doc, a decision, a reason, nor a line that is wrong; else null. */
function unanswered(ctx) {
  if (!asksPlan(ctx) || ctx.config.tracks.plan !== "suggest") return null;
  const found = ctx.plan();
  return found.plans.length || found.decisions.length || found.reason || found.wrong.length ? null : found;
}

/** What makes work worth a plan, on any track; a chunk that takes several pull requests is worth one too. */
const RISKY = "change a live system, move data, need someone else's hands, or do what cannot easily be undone";

/** Where a doc named after the chunk, and not read as its plan, is said to be one. */
const heldIn = ({ near }) => (near.length ? ` If ${near.join(" or ")} is its plan, write "Plan: <path>" there instead.` : "");

/** The questions about the chunk's plan, each a function of the run: the words to ask, or null when there is nothing to. */
const PLAN_ASKS = {
  offer: (ctx) => {
    const open = unanswered(ctx);
    if (!open) return null;
    return `Does this chunk take several pull requests, ${RISKY}? Then offer the owner a short plan; only they may skip it. Copy the kit's features/docs/templates/plan.md to ${ctx.plansFolder()}${ctx.chunk.toLowerCase()}-<words>.md, never the shape or the place of an older plan, and once it is written run npx wf plan ${ctx.chunk}, which says what it lacks. Before you build, write one of these ${open.place}: "Plan: <path>"; the IDs of the decisions it was agreed in, as "Plan: <IDs>"; or "Plan: none, <why>", saying so when the owner skipped it.${heldIn(open)}`;
  },
  // A change with no chunk start of its own: nothing is written for it, so a runbook answers it, and no gate holds it.
  small: (ctx) => {
    if (ctx.config.tracks.plan === "off" || (ctx.track !== "quick" && !followUp(ctx))) return null;
    return `Does this work ${RISKY}? Then name the runbook it follows in the pull request, or offer the owner a short plan first, as in writing-docs.md, Plan docs; only they may skip it.`;
  },
  // The offer may have gone by unseen, and a record of none is the only sign of it.
  missed: (ctx) => {
    const open = unanswered(ctx);
    if (!open) return null;
    return `Nothing says whether this chunk was planned. Did it take several pull requests, ${RISKY}? If so, and it was planned, write "Plan: <path>", or "Plan: <IDs>" for the decisions it was agreed in, logged first with npx wf decision add, ${open.place}. If so, and it was not, tell the owner, and write "Plan: none, <why it had none>" there. If not, write "Plan: none, <why it needed none>" there.${heldIn(open)}`;
  },
  kept: (ctx) => {
    if (!asksPlan(ctx)) return null;
    const { plans, runbooks } = ctx.plan();
    const asks = [plans.length ? `does each step in ${plans.join(" and ")} have the Status it has now` : "", runbooks.length || plans.length ? `is each run written up once, under Runs in ${[...runbooks, ...(runbooks.length ? ["the plan for a try of a step no runbook has"] : plans)].join(" and ")}, as in writing-docs.md` : ""].filter(Boolean).join(", and ");
    return asks ? `${asks[0].toUpperCase()}${asks.slice(1)}?` : null;
  },
};

/** The question about the lines only a person can show, by where the chunk lists them: by the plain rules, only while one waits for a person. */
function walksAsk(ctx) {
  if (plain(ctx) && !proof.walksLeft(ctx.project(), ctx.chunk, { read: ctx.inside, followUp: followUp(ctx) })) return null;
  return `Are the chunk's walk checks, which \`${plain(ctx) ? "wf evidence" : "wf testdata trace"} --chunk\` lists, on the owner's sign-off page, each done or objected?`;
}

const ROW_MOVED = "Is the chunk's row moved to Waiting or to the done list, and any wasted effort logged?";

/** Each track's lists: a check's name, a question for the agent to answer, or a function of the run that gives either or null. */
const LISTS = {
  quick: {
    ready: ["onBranch", "Is this a fix to docs, tools, or the workflow, with no story, screen, or app code? If not, use the chunk track.", PLAN_ASKS.small],
    done: ["onBranch", "quickPaths", "quickCheck", "docCheck", "signoffs", "idClashes"],
  },
  chunk: {
    ready: [
      "onBranch",
      "chunkNamed",
      "rowFound",
      "waitsDone",
      "planned",
      "screenGate",
      PLAN_ASKS.offer,
      PLAN_ASKS.small,
      "Has `wf testdata stale <area> --chunks <this>,<next>` run, and each story it lists been refreshed?",
      "Have the stories been checked against the frames, both ways, and each drift raised?",
      "Is each question this chunk raises asked, once, of the role that owns it?",
      "Does an outside service the chunk uses have a real call made and a stand-in built?",
    ],
    done: [
      "onBranch",
      "chunkNamed",
      "followUpDone",
      // Before the full check, which can take long.
      "planned",
      "fullCheck",
      "modelMatches",
      "contractCheck",
      "contractBreaking",
      "docCheck",
      "reviewed",
      "screenGate",
      (ctx) => (plain(ctx) ? "linesProven" : "checksProven"),
      // Where checksProven waits on the sentences the client is shown, it says so itself.
      (ctx) => (specHolds(ctx.config, ctx.on, ctx.read) ? null : "sentencesWritten"),
      "signoffs",
      "idClashes",
      PLAN_ASKS.missed,
      PLAN_ASKS.kept,
      walksAsk,
      "If UI files or frames changed, has the screen review run after the code review's fixes?",
      ROW_MOVED,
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
 * { status: "OK" | "WARN" | "FAIL" | "SKIP" | "BYPASS", note }, and plain strings, the
 * questions for the agent to answer. Only the full check is ever bypassed.
 */
export function steps(root, config, track, phase, chunk, io = {}, flags = [], bypass = null) {
  const lane = track === "chunk" && laneOf(chunk ?? "");
  const base = LISTS[track]?.[phase];
  if (!base) throw new Error(`no ${phase} list for track ${track}; one of ${TRACKS.join(", ")}`);
  const asks = lane && Object.hasOwn(LANE_ASKS[phase], lane.lane) ? LANE_ASKS[phase][lane.lane] : [];
  const ctx = context(root, config, track, phase, chunk, io, flags, bypass);
  const list = [...base, ...asks].map((item) => (typeof item === "function" ? item(ctx) : item)).filter((item) => item !== null);
  const { on } = ctx;
  // A question about a feature that is off is not asked: the test-data refresh with testdata off, say.
  // A follow-up's chunk is done, so its row has nowhere to move.
  const asked = list.filter((item) => CHECKS[item] || (!QUESTION_OWNERS.some(([words, owner]) => item.includes(words) && !on.has(owner)) && !(flags.includes("--follow-up") && item === ROW_MOVED)));
  return asked.map((item) => {
    if (!CHECKS[item]) return item;
    const [label, check] = CHECKS[item];
    // A gate of a feature that is off is not asked for: the code review with review off, say.
    const owner = GATE_OWNERS[item];
    if (owner && !on.has(owner)) return [label, () => skip(`${owner} is off`)];
    return [label, () => check(ctx)];
  });
}

const BYPASS_FLAG = "--bypass-full-check";

/** The words after the track with the bypass and its reason taken out: { rest, reason }, `reason` null when it is not given, or undefined when it has no words after it or is given twice. */
function takeBypass(args) {
  const at = args.indexOf(BYPASS_FLAG);
  if (at < 0) return { rest: args, reason: null };
  const reason = args[at + 1];
  const rest = args.filter((_, i) => i !== at && i !== at + 1);
  return { rest, reason: reason?.startsWith("--") || rest.includes(BYPASS_FLAG) ? undefined : reason };
}

/**
 * Keep the full check's bypass in the chunk's proof file, or take out an earlier one once the check passed; a follow-up
 * leaves how the chunk itself was closed as it is. The file written, or null.
 */
function keepBypass(root, config, chunk, bypass, keep) {
  const path = proofPath(config, chunk);
  // With no bypass to keep, a file that holds none is left alone, and so is a link, which no bypass was written through.
  if (!bypass && (keep || !readProofFile(insideReader(root)(path), chunk).bypassed)) return null;
  const wrote = changeInside(root, path, (text) => {
    const before = lf(text);
    const after = withBypass(before, chunk, bypass, { keep });
    return after === before ? null : after;
  });
  return wrote ? path : null;
}

/** Run a track's list and print it; resolves to 1 when any step failed. */
export function runTrack(root, config, phase, [track, ...args], io = {}, log = console.log) {
  const { rest, reason } = takeBypass(args);
  // A flag may come before or after the chunk.
  const flags = rest.filter((arg) => arg.startsWith("--"));
  const named = rest.filter((arg) => !arg.startsWith("--"));
  const chunk = named[0];
  const lane = chunk && laneOf(chunk);
  const known = !lane || config.lanes.names.includes(lane.lane);
  // --agreed accepts a breaking contract change, so it belongs only to a lane's wf done; --follow-up, to a chunk's.
  const flagFits = (flag) => (flag === "--agreed" ? phase === "done" && track === "chunk" && lane : flag === "--follow-up" && track === "chunk" && chunk !== undefined);
  const bypassFits = reason === null || (reason !== undefined && phase === "done" && track === "chunk" && chunk !== undefined);
  const flagsFit = flags.every(flagFits) && new Set(flags).size === flags.length && bypassFits;
  if (!TRACKS.includes(track) || named.length > 1 || (chunk !== undefined && !CHUNK_ID.test(chunk)) || !known || !flagsFit) {
    log(`Usage: wf ${phase} <${TRACKS.join(" | ")}> [chunk] [--agreed] [--follow-up] [${BYPASS_FLAG} "<reason>"], a chunk such as CH-01 or a lane such as CH-01-fe (${config.lanes.names.join(", ")}); --agreed only with wf done chunk <lane>; --follow-up with a chunk already done; ${BYPASS_FLAG} only with wf done chunk <chunk>, by a repository admin`);
    return 2;
  }
  // Whether the bypass counts is settled before any check runs, since the full check can take long.
  const bypass = reason === null ? null : fullCheckBypass(root, config, reason, { ...(io.gh ? { gh: io.gh } : {}), today: io.today ?? localToday() });
  if (bypass?.problem) {
    log(`The full check is not bypassed: ${bypass.problem}.`);
    return 1;
  }
  let failed = 0;
  let full = null;
  const judgement = [];
  for (const step of steps(root, config, track, phase, chunk, io, flags, bypass)) {
    if (typeof step === "string") {
      judgement.push(step);
      continue;
    }
    const [label, check] = step;
    const { status, note } = check();
    if (status === "FAIL") failed += 1;
    if (label === CHECKS.fullCheck[0]) full = status;
    log(`${status.padEnd(4)} ${label}${note ? `: ${cleanLine(note)}` : ""}`);
  }
  // Once every check passed, each feature that keeps a record of the chunk end writes it, such as testdata's proof file.
  if (!failed && phase === "done") {
    const ctx = context(root, config, track, phase, chunk, io, flags);
    for (const { id, afterDone } of hooks("gates", ctx.on).filter((each) => each.afterDone)) {
      const { status, note, wrote } = afterDone(ctx);
      if (status === "FAIL") failed += 1;
      if (status !== "SKIP") log(`${wrote ? "WROTE" : status.padEnd(4)} ${id}'s record of the chunk end${note ? `: ${note}` : ""}`);
    }
    // With no spec to go by, the tracks keep how each acceptance line was shown, whatever tracks.proof says of a gap.
    if (track === "chunk" && chunk && plain(ctx)) {
      const { status, note, wrote } = proof.writeProof(ctx.project(), chunk, { read: ctx.inside, followUp: followUp(ctx) });
      if (status === "FAIL") failed += 1;
      if (status !== "SKIP") log(`${wrote ? "WROTE" : status.padEnd(4)} ${note}`);
    }
  }
  // The bypass is kept only once every other check passed; a full check that passed needs none, and takes an earlier one out.
  if (!failed && bypass && full !== "BYPASS") log(`NOTE the full check ${full === "OK" ? "passed" : "is not set, in tracks.fullCheck"}, so the bypass is not kept`);
  if (!failed && track === "chunk" && phase === "done" && chunk && (full === "BYPASS" || full === "OK")) {
    const wrote = keepBypass(root, config, chunk, full === "BYPASS" ? bypass : null, flags.includes("--follow-up"));
    if (wrote) log(full === "BYPASS" ? `WROTE ${wrote}: the full check's bypass; commit it with the chunk, and say it in the pull request` : `WROTE ${wrote}: the full check passed, so its earlier bypass is taken out; commit it`);
  }
  for (const question of judgement) log(`ASK  ${cleanLine(question)}`);
  log(failed ? `${failed} to fix before ${phase === "ready" ? "starting" : "the pull request"}.` : `Ready for ${phase === "ready" ? "work" : "the pull request"}; answer each ASK yourself.`);
  return failed ? 1 : 0;
}
