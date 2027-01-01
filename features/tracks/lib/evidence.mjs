// `wf evidence --chunk <id>`: one page of everything that shows a chunk works, with what is missing first: its plan, its
// runs of the real thing, how each acceptance line was checked, its code review, screens, pull requests, and questions. It is
// built from the repository each time, into .cache, so it cannot go out of date, and it is no gate: nothing reads it back.
//
// Each part is { title, said, todo, body }: `said` one plain sentence for a person who is no developer, `todo` what is still
// missing, and `body` the team's Markdown, with a shorter `brief` for a part that has one, and `also` what
// is nobody's to do and is said even of a part left out, such as a check that was bypassed. `tracks.evidence` says how much
// of each is shown. Words from the project's docs are made plain as the page is written, and a link is
// built from a path the project holds, or a pull request's number and the repository's own address. Review, screens, and testdata give theirs through the hook evidence.mjs while on.

import { posix } from "node:path";

import { featuresOn } from "../../config/lib/switches.mjs";
import { cellPieces, chunkPlan, isShared, readPlanDoc } from "../../docs/lib/chunkplan.mjs";
import { escapeRe } from "../../docs/lib/ids/ids.mjs";
import { CHUNK_ID, chunkId, laneOf } from "../../docs/lib/lanes.mjs";
import { TABLE_HEADING, textAt } from "../../docs/lib/logs/chunkQuestions.mjs";
import { loggedDecisions } from "../../docs/lib/logs/decisions.mjs";
import { asWritten, proofPath, readProofFile } from "../../docs/lib/logs/proof.mjs";
import { questionRows } from "../../docs/lib/logs/questions.mjs";
import { namedAfter, recordDocs } from "../../docs/lib/logs/records.mjs";
import { readRuns } from "../../docs/lib/logs/runs.mjs";
import { lineWords } from "../../docs/lib/logs/live.mjs";
import { chunkRows, findChunk, lanesIn, openChunks, section, storiesIn } from "../../docs/lib/shape.mjs";
import { projectStories, riskLines } from "../../docs/lib/stories.mjs";
import { cellsOf, isSeparator } from "../../docs/lib/table.mjs";
import { branchNames, runGit, trackedPrs } from "../../git/lib/prs.mjs";
import { repoUrl } from "../../git/lib/remote.mjs";
import { hooks } from "../../index.mjs";
import { byTest, latestWalks, proofFiles, rowKind, ruleOf, standsAs } from "../../proof/lib/files.mjs";
import { provingTests, testsCiting } from "../../proof/lib/cites.mjs";
import { NOTHING_CITES } from "../../proof/lib/part.mjs";
import { closedRows, liveRows, lostSince, misreadOn, objectedOn } from "../../proof/lib/plain.mjs";
import { plainProof, sentencesShown, specHolds } from "../../proof/lib/rule.mjs";
import { sayLine, sayer } from "../../proof/lib/said.mjs";
import { chunkSentencesNow } from "../../proof/lib/sentences.mjs";
import { specFor } from "../../proof/lib/spec.mjs";
import { latestToday, localToday } from "../../../shared/dates.mjs";
import { writeInside } from "../../../shared/files.mjs";
import { mergeBase } from "../../../shared/process.mjs";
import { fileLink, listed, plain as flat, table } from "../../../shared/markdown.mjs";
import { cleanLine, plural } from "../../../shared/words.mjs";

const FOLDER = ".cache/evidence";
const USAGE = "Usage: wf evidence --chunk <id>   one page of what shows a chunk works, with what is missing first, written to .cache/evidence/<id>.md";

/** A doc's words made plain, a cell's bullets kept apart by a dot. */
const plain = (text, max) => flat(String(text ?? "").replace(/<br\s*\/?>\s*(?:•\s*)?/gi, " • "), max);

/** The chunk's plan, its steps, and what a done chunk left in one. */
function planPart(ctx) {
  const { plans, decisions, reason, wrong: wrongPlans, wrongRunbooks } = chunkPlan(ctx, ctx.chunk);
  const wrong = [...wrongPlans, ...wrongRunbooks];
  const mandatory = ctx.config.tracks.plan === "mandatory";
  const title = "Plan";
  // What was agreed on an ask page is its decisions, each with its day.
  const log = decisions.length ? loggedDecisions(ctx) : new Map();
  const agreed = decisions.map((id) => log.get(id));
  const agreedIn = agreed.length ? `Agreed in ${plural(agreed.length, "decision")}.` : "";
  const agreedTable = agreed.length ? [...table(["Decision", "Date", "What was agreed"], agreed.map((each) => [each.id, each.date, each.decision.replaceAll("\\|", "|")].map((cell) => plain(cell, 300)))), ""] : [];
  if (!plans.length && agreed.length) return { title, said: agreedIn, todo: wrong, body: agreedTable };
  if (!plans.length) {
    const said = reason ? `None: ${reason}` : "None is written down.";
    return { title, said, none: !reason, todo: [...wrong, ...(mandatory && !reason ? [`Write its plan, or why it needs none: npx wf plan ${ctx.chunk} says where`] : [])], body: [plain(said, 400)] };
  }
  const read = plans.map((path) => ({ path, ...readPlanDoc(ctx, path) }));
  // A plan two chunks share, or a step put off to later, is not this chunk's to finish, nor a lane's while another is open.
  const owed = ctx.whole || ctx.waiting ? read.filter((plan) => !isShared(ctx, plan.path, ctx.chunk)).flatMap((plan) => plan.steps).filter((step) => !["done", "later"].includes(step.key)) : [];
  // Each plan's own count, since a chunk may have several.
  const each = read.map((plan) => `${plan.title || posix.basename(plan.path)}${plan.steps.length ? `, ${plan.steps.filter((step) => step.key === "done").length} of ${plural(plan.steps.length, "step")} done` : ""}`);
  return {
    title,
    said: `${read.length > 1 ? `${read.length} plans: ` : ""}${each.join("; ")}.${agreedIn ? ` ${agreedIn}` : ""}`,
    todo: [...wrong, ...(owed.length ? [ctx.whole ? `Put right the Status of ${listed(owed.map((step) => step.id))} in the plan: the chunk is done, and they say otherwise` : `Finish what is left in the plan: ${listed(owed.map((step) => step.id))}`] : [])],
    body: [...agreedTable, ...read.flatMap((plan) => [ctx.link(plan.path), "", ...(plan.steps.length ? [...table(["ID", "Step", "Who", "Status", "Leaves behind"], plan.steps.map((step) => [step.id, step.name, step.who, step.status, step.leaves].map((each) => plain(each, 300)))), ""] : [])])],
  };
}

/** Whether a text names one of these chunks, or a lane of one, by its ID: `any` text, what a run `tried`, and that in the chunk's own doc, `leads`. */
const naming = (chunks) => {
  const words = chunks.map((chunk) => `${/^\d/.test(chunk) ? "[Cc]hunk " : ""}${escapeRe(chunk)}`);
  const id = new RegExp(words.length ? `(?<![\\w-])(?:${words.join("|")})(?:-[a-z]+)?(?![\\w-])` : "(?!)");
  // What a run Tried may name a bare ID with a letter, 37d, anywhere; one of digits alone only at its start, since elsewhere it is a number.
  const lettered = chunks.filter((chunk) => /^\d+[a-z]/.test(chunk)).map(escapeRe);
  const bare = new RegExp(lettered.length ? `(?<![\\w-])(?:${lettered.join("|")})(?:-[a-z]+)?(?![\\w-])` : "(?!)");
  const first = new RegExp(chunks.length ? `^(?:${chunks.map(escapeRe).join("|")})(?:-[a-z]+)?\\s*(?:[:,.]|$)` : "(?!)");
  return { any: (text) => id.test(text), tried: (text) => id.test(text) || bare.test(text), leads: (text) => id.test(text) || bare.test(text) || first.test(text) };
};

/** The runs of the real thing: a row in a doc that is the chunk's, or one elsewhere that names it, or a story only it builds. */
function runsOf(ctx) {
  const { config, tracked, files, chunk } = ctx;
  const today = latestToday();
  const { plans, runbooks } = chunkPlan(ctx, chunk);
  const mine = new Set([...runbooks, ...plans, ...recordDocs(ctx).filter(namedAfter(chunk, config.lanes.names))]);
  const rows = [config.buildOrder.file, config.buildOrder.done].filter((path) => tracked.includes(path)).flatMap((path) => chunkRows(files(path)));
  const base = (id) => laneOf(id)?.base ?? id;
  const alone = ctx.stories.filter((id) => rows.filter((row) => storiesIn(row.stories).includes(id)).every((row) => base(chunkId(row.chunk)) === base(chunk)));
  const names = naming([base(chunk)]);
  // A runbook several chunks follow has all their runs: a row whose Tried names only another is that one's. What Differed
  // may name another chunk in passing.
  const others = naming([...new Set(rows.map((row) => base(chunkId(row.chunk))))].filter((id) => CHUNK_ID.test(id) && id !== base(chunk)));
  const cellsOfRun = (run) => [run.tried, run.happened, run.differed].join("\n");
  const story = alone.length ? new RegExp(`(?<![\\w-])(?:${alone.join("|")})(?![\\w-])`) : null;
  const found = { runs: [], own: [], none: [], runbooks: [] };
  for (const path of new Set([...mine, ...recordDocs(ctx)])) {
    const text = files(path);
    if (!mine.has(path) && !/What happened\s*\|\s*Differed/i.test(text)) continue;
    const { runs, own, unused } = readRuns(text, today);
    const kept = runs.filter((run) => (mine.has(path) ? names.leads(run.tried) || !others.leads(run.tried) : names.any(cellsOfRun(run)) || names.tried(run.tried) || story?.test(cellsOfRun(run))));
    found.runs.push(...kept.map((run) => ({ ...run, path })));
    if (!mine.has(path)) continue;
    found.own.push(...own.map((each) => ({ ...each, path })));
    if (!runbooks.includes(path)) continue;
    found.runbooks.push({ path, runs: kept.filter((run) => !run.problem).length, own: own.length, unused });
    if (!kept.length && !own.length && !unused) found.none.push(path);
  }
  return found;
}

/** How often and where something was tried, in words: on a system in use or a test one, then practices, which are no such try. */
function tallyOf(rows) {
  const count = (place) => rows.filter((row) => row.where.toLowerCase() === place).length;
  const [live, test, drill] = [count("live"), count("test"), count("drill")];
  const often = (number) => (number === 1 ? "once" : `${number} times`);
  const real = live && test ? `${often(live + test)}: ${live} on the live system, ${test} on a test system` : live + test ? `${often(live + test)}, on ${live ? "the live system" : "a test system"}` : "";
  return [real ? `Tried for real ${real}.` : "", drill ? `Practised ${often(drill)}.` : ""].filter(Boolean).join(" ");
}

/** The runs written up, and the live checks the proof file holds. */
function runsPart(ctx) {
  const { runs, own, none, runbooks } = runsOf(ctx);
  // A row typed wrong says nothing yet, and wf proof sentences names it.
  const live = ctx.proof.live.filter((row) => row.said !== null);
  const right = runs.filter((run) => !run.problem).sort((a, b) => a.date.localeCompare(b.date));
  const last = right.at(-1);
  // Only a cell that says nothing else is a run as written; any other words are the owner's to judge.
  const asPlanned = last && /^(?:nothing|none|no|no differences?|nothing differed)\.?$/i.test(last.differed);
  const differed = !last ? "" : asPlanned ? ` The last was on ${last.date}, and went as written.` : ` What differed in the last, on ${last.date}: ${last.differed.replace(/[.\s]+$/, "")}.`;
  const said = [
    right.length ? `${tallyOf(right)}${differed}` : "",
    live.length ? `${right.length ? "" : `${tallyOf(live)} `}${plural(live.length, "live check")} of its promises ${live.length === 1 ? "is" : "are"} written up${ctx.shown ? " for the client" : ""}.` : "",
    own.length ? `${plural(own.length, "older record")} ${own.length === 1 ? "is" : "are"} in a shape of ${own.length === 1 ? "its" : "their"} own, not read here.` : "",
  ].filter(Boolean).join(" ") || (runbooks.length ? `${plural(runbooks.length, "runbook")}, and no run written up.` : "No try of the real thing is written up.");
  const blank = runs.filter((run) => run.problem);
  return {
    title: "Runs of the real thing",
    said,
    todo: [...blank.map((run) => `Put right the run at ${run.path}:${run.line}: it ${run.problem}`), ...(ctx.whole ? none.map((path) => `Write up what happened when ${path} was followed, under ## Runs, or write "Not followed" there`) : [])],
    body: [
      ...(runbooks.length ? [...table(["Runbook", "Runs written up"], runbooks.map((each) => [ctx.link(each.path), each.runs ? String(each.runs) : each.own ? "in its own shape" : each.unused ? "not followed" : "none"])), ""] : []),
      ...(right.length ? [...table(["Date", "Where", "Tried", "What happened", "Differed", "Record"], right.map((run) => [...[run.date, run.where, run.tried, run.happened, run.differed].map((each) => plain(asWritten(each), 400)), ctx.link(run.path)])), ""] : []),
      ...(live.length ? ["Live checks, each beside the line it shows:", "", ...table(["Line", "What happened", "Where", "Date", "Record"], live.map((row) => [row.id, asWritten(row.said), row.where, row.date].map((each) => plain(each, 400)).concat(sourceLink(ctx, row.source)))), ""] : []),
      ...own.map((each) => `- ${ctx.link(each.path)}, under "${plain(each.heading, 120)}", line ${each.line}`),
      ...(right.length || live.length || own.length || runbooks.length ? [] : [said]),
    ],
  };
}

/** A live check's source as a link when it is a doc of the project, else its words. */
const sourceLink = (ctx, source) => {
  const [path, at = ""] = String(source).split("#");
  return ctx.tracked.includes(path) ? ctx.link(path, at) : plain(source, 200);
};

/**
 * How a proof row's words sort: checked by a test or a person, left to a later chunk, of low risk, or still wanting. By the
 * plain rules `walk` is the line's latest sign-off in any chunk, so one given since the row was written counts, over an
 * objection too.
 */
function sortOf(row, walk, isDone, plainRules) {
  // By a spec the row says it, but for an objection, which stands over a test, and a walk signed off since.
  const bySpec = () => (walk?.verdict === "object" ? "objected" : rowKind(row) === "walk" && walk?.verdict === "done" ? "person" : rowKind(row));
  const kind = plainRules ? standsAs(row, walk) : bySpec();
  if (kind === "later") return isDone(row.by) ? "overdue" : "later";
  return kind === "nothing" ? "unproven" : kind;
}

const SORTED = {
  objected: (ids) => `Settle ${ids}, which someone objected to on the sign-off page`,
  walk: (ids) => `Ask the owner to try ${ids} by hand and sign off`,
  unproven: (ids) => `Prove ${ids}, which nothing shows yet: a test that cites it, or a walk by hand`,
  disputed: (ids) => `Settle ${ids}, whose words are in dispute`,
  overdue: (ids) => `Say how ${ids} was checked: it was left to a chunk that is now done`,
};

/** By the plain rules a sign-off may be in any chunk's file, so an objection's is named; a line may be left to a later chunk, and why a row does not do that is said; and a chunk a line was left to may be dropped, not done. */
const PLAIN_SORTED = {
  ...SORTED,
  unproven: (_, ctx, each, why) => `Prove ${each.map((id) => (why(id) ? `${id} (${why(id)})` : id)).join(", ")}, which nothing shows yet: a test that names it, a walk by hand, or a row that leaves it to a later open chunk`,
  misread: (_, ctx, each) => each.map((id) => `Put right ${misreadOn({ id, walk: ctx.latest.get(id) })}`),
  objected: (_, ctx, each) => objectedOn(each.map((id) => ({ id, walk: ctx.latest.get(id) }))).map(({ ids, page }) => `Settle ${ids}, which someone objected to on ${page}, then have it signed off again there, or on a later day`),
  overdue: (ids) => `Say how ${ids} was checked: it was left to a chunk that is not open now`,
};

/** The lines the proof file has wrong as the code is now, or lacks: how each is shown, and the chunk one is left to. A test that only moved is no such change. */
function outOfDate(live, kept) {
  const said = (row) => row && (row.how === "later" ? `later ${row.by}` : row.how);
  return [...live].filter(([id, row]) => said(row) !== said(kept.get(id))).map(([id]) => id);
}

/**
 * What one line's row says in plain words, for a reader who is no developer, `walk` the line's latest sign-off: as the
 * client's board says it (said.mjs), word for word where the client reads this chunk's file. Anywhere else the page is for the team's own
 * owner, and says more: that a test is there, and not that it passed, while no chunk end ran it or its full check was
 * bypassed; that the test is gone; and that its sentence is still to be written, unless the project asks for none.
 * `unknown` says that how the chunk's lines were checked was never written down.
 */
function inWords(ctx, { id, row, walk }, unknown) {
  if (walk?.bad) return "Not checked yet: the sign-off of it has to be put right first.";
  if (unknown && !row && !walk) return "Not known: how it was checked was not written down.";
  // Another chunk's file may be where the row is from.
  const file = row?.file ?? ctx.proof;
  const say = (bypassed, sentence) => sayLine(ctx.say, ctx.words.get(id), row ? { row, at: 0, bypassed, sentence } : undefined, walk ? { walk, at: 0 } : undefined, true);
  if (ctx.clientReads) return say(file.bypassed, file.sentences.get(id)).said;
  const now = ctx.sentences?.byId.get(id);
  const ran = byTest(file.rows.get(id)) && !file.bypassed && !file.later;
  const { mark, said } = say(!ran, now ? now.row : file.sentences.get(id));
  if (mark !== "checked" || !byTest(row)) return said;
  if (ctx.untested(id, ruleOf(row))) return walk?.verdict === "done" ? sayLine(ctx.say, ctx.words.get(id), { row: { how: "walked" }, at: 0 }, { walk, at: 0 }, true).said : "An automated test showed it before. Nothing in the code shows it now.";
  // Another chunk answers for the line now, so its sentence is that one's to keep.
  if (!now) return said;
  const tries = ran || !now.row ? said : `${said} What it tries: ${asWritten(now.row.sentence)}`;
  if (now.again) return `${tries} Its test or its words changed since, so what it tries is to be read again.`;
  return now.problem && ctx.asks ? `${said} What it tries is still to be written here.` : tries;
}

/** What is still to write, or to put right, of the chunk's sentences and live checks, where testdata's hook does not say it. */
function wordsTodo({ chunk, before, asks, held, sentences }) {
  if (!asks || held || !sentences) return [];
  const run = `npx wf proof sentences --chunk ${chunk}`;
  const { wanting, again, copies, live } = sentences;
  return [
    ...(wanting.length ? [`Write, in a plain sentence each, what the tests of ${wanting.join(", ")} tried and what happened: ${run}`] : []),
    ...(again.length ? [`Read again the sentence for ${again.join(", ")}, since a test or the words of it changed: ${run}`] : []),
    // A chunk done before this branch shows the other's sentence here as well, so nothing is missing for a reader.
    ...(copies.length && !before ? [`Copy in the sentence another chunk's file has for ${copies.join(", ")}, with nothing to write: ${run}`] : []),
    ...(live.length ? [`Put right the live checks of ${live.join(", ")}: ${run}`] : []),
  ];
}

/**
 * How each acceptance line of the chunk's stories was checked, from its proof file, with what test data still holds. By
 * the plain rules (features/proof/lib/rule.mjs), a chunk still open or closed on this branch is read from the code as it is
 * now, in `ctx.live`, since its file is written only as wf done passes. One closed before is read from its file, in
 * `ctx.record`, save for a line its file says nothing shows, which a test, or another chunk, may show since; `ctx.lost` is
 * the lines its file says were shown, and nothing shows any more.
 */
function checksPart(ctx, held) {
  const title = "Checks";
  const { live, plainRules } = ctx;
  const { rows: kept, walks: own, bypasses, later } = ctx.proof;
  const rows = live ?? ctx.record ?? kept;
  // The rows as the code is now go by the latest sign-offs already, all but one that cannot be read, which is named as such.
  const walks = live ? new Map([...ctx.latest].filter(([, walk]) => walk.bad)) : plainRules ? ctx.latest : own;
  const lines = ctx.lines.map((line) => ({ ...line, row: rows.get(line.id), walk: walks.get(line.id) }));
  const skipped = bypasses.map((each) => `The full check was bypassed by ${each.who} on ${each.date}: ${each.reason}`);
  const note = `${later ? ` Written down on ${later}, once the chunk was done, with no gate run for it.` : ""}${skipped.length ? ` ${skipped.join(" ")}` : ""}`;
  const walked = [...own].filter(([id]) => !ctx.lines.some((line) => line.id === id));
  // A walk is kept as it is signed off, before the rest of the file is written.
  const objected = [...own].filter(([, walk]) => walk.verdict === "object").map(([id]) => id);
  const words = plainRules ? PLAIN_SORTED : SORTED;
  const none = (why, todo = []) => ({ title, also: skipped, said: `${why}${note}`, todo: [...(objected.length ? [SORTED.objected(listed(objected))] : []), ...todo, ...(held?.todo ?? [])], body: [plain(`${why}${note}`, 900), ...(own.size ? ["", ...walkTable(own)] : [])] });
  if (!lines.length) return none(ctx.stories.length ? "Its stories have no acceptance lines to check." : "It builds no story, so there is no acceptance line to check.");
  if (!rows.size && !plainRules) return ctx.closed ? none("How its lines were checked was never written down.", [`Write down how its lines were checked: npx wf proof --chunk ${ctx.chunk}`]) : none("How its lines were checked is written down once npx wf done chunk passes.", wordsTodo(ctx));
  const sorted = new Map();
  for (const line of lines) {
    const kind = line.row ? sortOf(line.row, line.walk, ctx.isDone, plainRules) : plainRules && line.walk ? standsAs(null, line.walk) : "added";
    if (!sorted.has(kind)) sorted.set(kind, []);
    sorted.get(kind).push(line.id);
  }
  const count = (kind) => sorted.get(kind)?.length ?? 0;
  const checked = count("test") + count("person");
  const by = [count("test") && `${count("test")} by a test`, count("person") && `${count("person")} by a person`].filter(Boolean).join(" and ");
  // With no row at all, the chunk was closed before its proof was kept: that is not known, and nothing is missing for it.
  const unknown = plainRules && !live && !kept.size;
  const rest = [count("later") && `${count("later")} left to a later chunk`, count("low") && `${count("low")} of low risk, which nothing checked`, !unknown && count("added") && `${count("added")} not in the record, as one added since`].filter(Boolean);
  const tally = `${checked} of ${plural(lines.length, "promise")} checked${by ? `: ${by}` : ""}.${rest.length ? ` ${rest.join(", ")}.` : ""}`;
  // What the plain rules say of why nothing shows a line is in its row, unless that is all there is to say.
  const why = (id) => { const by = asWritten(rows.get(id)?.by); return by.startsWith(NOTHING_CITES) ? "" : by; };
  // By the plain rules each line is named, since the terminal shows no table of them to look in.
  const names = (each) => (plainRules ? each.join(", ") : listed(each));
  const stale = live && (ctx.closed || kept.size) ? outOfDate(live, kept) : [];
  const notKnown = `Not known: how its lines were checked was not written down when it was closed. To write it from the code as it is now: npx wf proof --chunk ${ctx.chunk}`;
  return {
    title,
    also: [...(unknown ? [notKnown] : []), ...(count("low") ? [`${plural(count("low"), "promise")} of low risk, which nothing checked.`] : []), ...skipped],
    said: `${unknown ? `${checked ? `${tally} ` : ""}${notKnown}` : tally}${note}`,
    todo: [
      ...Object.entries(words).filter(([kind]) => count(kind)).flatMap(([kind, say]) => say(names(sorted.get(kind)), ctx, sorted.get(kind), why)),
      ...(ctx.lost.length ? [`Prove ${names(ctx.lost)}, which nothing shows any more, though ${ctx.proofFile} says what did when the chunk closed`] : []),
      ...(stale.length ? [`Write down how ${kept.size ? `${listed(stale)} ${stale.length === 1 ? "is" : "are"} checked now` : "its lines were checked"}: npx wf done chunk ${ctx.chunk}${kept.size ? " again" : ""}, and commit ${ctx.proofFile}`] : []),
      ...(unknown ? [] : wordsTodo(ctx)),
      ...(held?.todo ?? []),
    ],
    body: [
      // By the plain rules there may be no file yet to open.
      ...(ctx.read(ctx.proofFile) ? [ctx.link(ctx.proofFile), ""] : []),
      ...table(["Line", "What it promises", "How", "By", ctx.clientReads ? "What the client reads" : "In plain words"], lines.map(({ id, text, row, walk }) => [id, text, row?.how ?? "not in the record", walk?.bad ? `its sign-off in ${walk.chunk}'s file ${walk.bad}` : walk ? [walk.verdict, walk.who, walk.date, plainRules ? `in ${walk.chunk}` : "", asWritten(walk.note)].filter(Boolean).join(", ") : asWritten(row?.by ?? ""), inWords(ctx, { id, row, walk: plainRules ? ctx.latest.get(id) : walk }, unknown)].map((each) => plain(each, 400)))),
      ...(walked.length ? ["", ...walkTable(new Map(walked))] : []),
      ...skipped.flatMap((each) => ["", `**${plain(each, 800)}**`]),
    ],
  };
}

const walkTable = (walks) => table(["Walked", "Verdict", "Who", "Date", "Note"], [...walks].map(([id, walk]) => [id, walk.verdict, walk.who, walk.date, asWritten(walk.note)].map((each) => plain(each, 300))));

/** The chunk's pull requests, from the Track: lines of the merged ones, and this branch while it is the chunk's. */
function pullsPart(ctx) {
  const { commits, since, mine, branch, closed, chunk, config } = ctx;
  const { base } = config.design;
  // The remote is the clone's own word, so only a plain web address makes a link.
  const remote = repoUrl(ctx.git, ctx.env) ?? "";
  const address = /^https:\/\/[\w.:-]+(?:\/[\w.~-]+)+$/.test(remote) ? remote : "";
  const last = commits[0]?.at.slice(0, 10);
  const here = mine ? `This branch, ${branch}, is not merged yet.` : "";
  const from = since ? `Pull requests say their chunk since ${since.slice(0, 10)}; an older one is not listed.` : `No pull request merged into ${base} says its chunk, as this branch has it: bring ${base} in for any newer one.`;
  const said = [commits.length ? `${plural(commits.length, "pull request")} merged, the last on ${last}.` : "", here].filter(Boolean).join(" ") || (closed ? `Not known: ${since ? `none names ${chunk}, and they do so only since ${since.slice(0, 10)}` : `no pull request merged into ${base} says its chunk, as this branch has it`}.` : "None is merged yet.");
  const shown = commits.map(({ number, at, subject, hash }) => [number ? (address ? `[#${number}](${address}/pull/${number})` : `#${number}`) : hash.slice(0, 7), at.slice(0, 10), plain(subject, 200)]);
  const others = ctx.git(["for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes"]).split("\n").filter((name) => name && name !== branch && branchNames(name, chunk));
  return { title: "Pull requests", said, todo: [], body: [...(others.length ? [`Other branches named after it, as this clone last saw them: ${plain(listed([...new Set(others)]), 600)}.`, ""] : []), ...(shown.length ? [...table(["Pull request", "Merged", "What"], shown), ""] : []), ...(here ? [plain(here), ""] : []), plain(from, 600)] };
}

/** The questions still open under the chunk's heading, and those its merged pull requests list as asked. */
function questionsPart(ctx) {
  const { config, tracked, files, chunk, commits } = ctx;
  const log = config.logs.openQuestions;
  const base = (id) => (laneOf(id)?.base ?? id).toLowerCase();
  const heading = (row) => row.heading.split(":")[0].trim();
  const open = (tracked.includes(log) ? questionRows(files(log)) : []).filter((row) => row.id && (heading(row) === chunk || (base(heading(row)) === base(chunk) && (!laneOf(chunk) || !laneOf(heading(row))))));
  const settled = commits.flatMap(({ body }) => section(body.replace(/\r\n/g, "\n"), TABLE_HEADING).split("\n").filter((line) => line.startsWith("|") && !isSeparator(line)).map(cellsOf).filter((cells) => /^Q-\d+/.test(cells[0]) && !/^Open: /.test(cells[1] ?? "")));
  const said = [open.length ? `${open.length} still open.` : "", settled.length ? `${settled.length} asked and answered.` : ""].filter(Boolean).join(" ") || "None is open.";
  return {
    title: "Questions",
    said,
    todo: open.map((row) => `${row.id} waits on ${row.needs || "an answer"}: ${row.question}`),
    body: [...(open.length ? [ctx.link(log), ""] : []), ...(settled.length ? table(["Question", "Answer", "Decision"], settled.map((cells) => [cells[0], cells[1] ?? "", cells[2] ?? ""].map((each) => plain(each, 400)))) : [said])],
  };
}

/** What the parts are made from: the chunk's row, stories, lines, proof file, and commits, and whether this branch is its own. */
function gather(context, chunk, { git, on, env }) {
  const { root, config, tracked, files } = context;
  const read = (path) => (tracked.includes(path) ? files(path) : "");
  const done = read(config.buildOrder.done);
  const row = findChunk([read(config.buildOrder.file), done], chunk);
  const closed = Boolean(findChunk([done], chunk));
  const doneIds = new Set(chunkRows(done).map((each) => chunkId(each.chunk)));
  const stories = storiesIn(row.stories);
  const proofFile = proofPath(config, chunk);
  const branch = git(["branch", "--show-current"]).trim();
  const from = mergeBase(root, config.design.base);
  const parted = branch && branch !== config.design.base ? from : "";
  // The base's own history as far as this branch holds it, which a merge of the base into the branch does not hide, and
  // which agrees with the files read here.
  const { commits, since } = trackedAt(git, chunk, parted || "HEAD");
  const base = laneOf(chunk)?.base ?? chunk;
  const closedHere = closed && Boolean(from) && !findChunk([textAt(root, from, config.buildOrder.done)], chunk);
  // Its own branch is named for it, or is the one that closes it.
  const mine = Boolean(parted) && (branchNames(branch, chunk) || closedHere);
  const plainRules = plainProof(config, on, read);
  const proof = readProofFile(read(proofFile), chunk);
  // Every chunk's file, and by the plain rules the latest sign-off of each line.
  const proofs = proofFiles(config, [done, read(config.buildOrder.file)], read);
  const latest = plainRules ? latestWalks(proofs) : new Map();
  // Each line as the code is now, while the chunk is this branch's to finish.
  const live = plainRules && (!closed || closedHere) ? (liveRows(context, chunk, read)?.rows ?? null) : null;
  // The lines of its stories, and by the plain rules those another chunk left to it, which its rows name too.
  const asked = plainRules ? (live ?? proof.rows) : new Map();
  const lines = projectStories(context).filter((story) => !story.removed).flatMap((story) => story.acceptance.filter((line) => !line.removed && (stories.includes(story.id) || asked.has(line.id))));
  const openIds = openChunks(read(config.buildOrder.file));
  const cites = testsCiting(context, [...new Set(lines.flatMap(({ id }) => [id, ruleOf(proof.rows.get(id))]).filter(Boolean))], { any: plainRules });
  const shown = sentencesShown(config, on);
  const held = specHolds(config, on, read);
  const mode = held ? config.testdata.chunkChecks : config.tracks.sentences;
  const building = new Set(chunkRows(read(config.buildOrder.file)).flatMap((each) => storiesIn(each.stories)));
  const high = new Set(projectStories(context).flatMap((story) => riskLines(story).high.map((line) => line.id)));
  const words = new Map(lines.map((line) => [line.id, { words: lineWords(line), high: high.has(line.id), building: !closed || building.has(line.id.replace(/\.\d+$/, "")) }]));
  return {
    ...context, on, git, env, chunk, row, closed, stories,
    // A lane that is done may leave steps to one that is not.
    whole: closed && !openIds.has(base),
    waiting: !closed && /^waiting\b/i.test(row.status),
    lines, proofFile, proof, plainRules, live, latest, words, held, shown,
    // A chunk still open has nothing on the board of how its lines were checked, and a later chunk's file of the same
    // lines is the one the board goes by.
    clientReads: closed && shown && !proofs.slice(proofs.findIndex((each) => each.chunk === chunk) + 1).some(({ rows }) => lines.some(({ id }) => rows.has(id))),
    // Done where this branch left the base.
    before: closed && !closedHere,
    untested: (id, rule) => !provingTests(cites, id, rule).tests.length,
    // Whether a sentence still to write is asked for here.
    asks: (mode ?? "warn") !== "off",
    say: sayer(config, { plain: plainRules, isOpen: (id) => openIds.has(id) }),
    sentences: chunkSentencesNow(context, chunk, { read, closed, ...specFor(config, on, read) }),
    record: plainRules && !live ? closedRows(context, chunk, { files: proofs, walks: latest, ids: lines.map((line) => line.id) }) : null,
    lost: plainRules && closed && !live ? lostSince(context, chunk, read) : [],
    branch, mine, since, commits,
    // Whether this branch has work of its own to review.
    ahead: Boolean(parted) && Boolean(git(["log", "-1", "--format=%H", `${parted}..HEAD`]).trim()),
    isDone: (id) => (plainRules ? !openIds.has(id) : doneIds.has(id)), read, link: (path, at = "") => fileLink(path, posix.relative(FOLDER, "."), path, at),
  };
}

/** The merged commits in `ref` that name a chunk on their Track: line, and since when any says one. */
function trackedAt(git, chunk, ref) {
  const { commits, since } = trackedPrs(git, ref);
  return { commits: commits.get(chunk) ?? [], since };
}

/** What the page shows of a part: all of it, its sentence and `brief`, or null for one left out. */
function asSet(name, part, { full, leaveOut }) {
  if (leaveOut.includes(name)) return null;
  if (!full.includes(name)) return { ...part, body: part.brief ?? [] };
  return part.body.join("").trim() ? part : { ...part, body: [plain(part.said, 900)] };
}

/** The page's parts as the project's settings show them, in the order a person reads them; those left out, each { title, also }; the features whose part is off; and what every part misses, shown or not. */
export function evidenceParts(ctx) {
  const extra = new Map(hooks("evidence", ctx.on).map(({ id, evidence }) => [id, evidence(ctx)]));
  const plan = planPart(ctx);
  // With the setting off, a chunk with no plan is no gap to show anyone.
  const plans = ctx.config.tracks.plan === "off" && plan.none && !plan.todo.length ? [] : [plan];
  // What keeps a chunk in Waiting is named in its row's Detail (build-order.md).
  const left = ctx.waiting ? cellPieces(ctx.row.detail).map((piece) => piece.replace(/^\s*•\s*/, "").trim()).filter((piece) => piece && !/^\**(?:Plan|Runbook)s?\**:/.test(piece)) : [];
  // By the name each has under tracks.evidence.
  const all = [
    ["checks", checksPart(ctx, extra.get("testdata"))], ["runs", runsPart(ctx)], ["review", extra.get("review")], ["screens", extra.get("screens")],
    ...plans.map((part) => ["plan", part]), ["pullRequests", pullsPart(ctx)], ["questions", questionsPart(ctx)], ["feedback", extra.get("board")],
  ].filter(([, part]) => part).map(([name, part]) => ({ part, shown: asSet(name, part, ctx.config.tracks.evidence) }));
  const parts = all.map(({ shown }) => shown).filter(Boolean);
  const leftOut = all.filter(({ shown }) => !shown).map(({ part: { title, also = [] } }) => ({ title, also }));
  const off = ["testdata", "review", "screens"].filter((id) => !ctx.on.has(id));
  return { parts, leftOut, off, todo: [...left.map((piece) => `Its row says: ${piece}`), ...all.flatMap(({ part }) => part.todo)] };
}

/** Where the chunk stands, said wherever its evidence is, so an empty list of what is missing never reads as done. */
const statusOf = ({ closed, row }) => (closed ? "Done." : `Not done yet: ${row.status || row.group}.`);
const noneMissing = ({ closed }) => (closed ? "Nothing is missing that the repository can show." : "Nothing is missing so far that the repository can show.");

/** The most characters of one thing still missing: by the plain rules it names every line, and a long list cut short would lose what to do. */
const longest = ({ plainRules }) => (plainRules ? 4000 : 500);

/** What is said of the parts the project's settings leave out: their names, and what may not go unsaid of each. */
const leftOutWords = (left) => [`${left.map(({ title }) => title).join(", ")}. What is still missing from ${left.length === 1 ? "it" : "them"} is listed all the same.`, ...left.filter(({ also }) => also.length).map(({ title, also }) => `${title}: ${plain(also.join(" "), 900)}`)].join(" ");

/** The sentence of each part shown, as a list, and the parts left out. */
const glance = ({ parts, leftOut }) => [...parts.map((part) => `- **${part.title}.** ${plain(part.said, 900)}`), ...(leftOut.length ? [`- **Left out by \`tracks.evidence.leaveOut\`.** ${leftOutWords(leftOut)}`] : [])];

/** The page as Markdown. */
export function evidencePage(ctx, { parts, leftOut, off, todo }, { today, head }) {
  const { row, chunk } = ctx;
  // A part shown as its sentence alone has said it at the top.
  const team = parts.filter((part) => part.body.join("").trim());
  return `${[
    `# Evidence for ${plain(`${chunk}${row.title ? `: ${row.title}` : ""}`, 200)}`,
    ...(row.forClient ? [`> ${plain(row.forClient, 600)}`] : []),
    `${plain(statusOf(ctx), 100)} Built on ${today}${ctx.branch ? ` from ${plain(ctx.branch, 100)}` : ""}${head ? ` at ${head}` : ""}, with what is not committed yet. Edit none of it here: run \`npx wf evidence --chunk ${chunk}\` again.`,
    "## At a glance",
    [...glance({ parts, leftOut }), ...(off.length ? [`- **Off in this project.** ${off.join(", ")}.`] : [])].join("\n"),
    "## Still missing",
    todo.length ? todo.map((each) => `- ${plain(each, longest(ctx))}`).join("\n") : noneMissing(ctx),
    ...(team.length ? ["## For the team", ...team.map((part) => `### ${part.title}\n\n${part.body.join("\n").trim()}`)] : []),
  ].join("\n\n")}\n`;
}

/** The page of a chunk built in lanes: each lane's glance and what it misses, with a link to its own page. */
function lanesPage(chunk, pages, today) {
  return `${[
    `# Evidence for ${chunk}`,
    `Built in ${plural(pages.length, "lane")}, each with a page of its own. Built on ${today}: run \`npx wf evidence --chunk ${chunk}\` again for a new one.`,
    ...pages.map(({ ctx, made, todo }) => [
      `## [${plain(`${ctx.chunk}${ctx.row.title ? `: ${ctx.row.title}` : ""}`, 200)}](${ctx.chunk}.md)`,
      plain(statusOf(ctx), 100),
      glance(made).join("\n"),
      todo.length ? `Still missing:\n\n${todo.map((each) => `- ${plain(each, longest(ctx))}`).join("\n")}` : noneMissing(ctx),
    ].join("\n\n")),
  ].join("\n\n")}\n`;
}

/** `wf evidence --chunk <id>`: write the page, and print its top; 2 for words it does not take, or a chunk no row names. */
export function runEvidence(context, args, { log = console.log, git = runGit(context.root), on = featuresOn(context.config, context.root), today = localToday(), env = process.env } = {}) {
  const [flag, chunk, ...more] = args;
  if (flag !== "--chunk" || !CHUNK_ID.test(chunk ?? "") || more.length) {
    log(USAGE);
    return 2;
  }
  const { root, config, tracked, files } = context;
  const texts = [config.buildOrder.file, config.buildOrder.done].filter((path) => tracked.includes(path)).map((path) => files(path));
  const lanes = lanesIn(texts, chunk);
  if (!findChunk(texts, chunk) && !lanes.length) {
    log(`No row for ${chunk} in the build order or the done list; name it as the row does, such as CH-12 or 37d.`);
    return 2;
  }
  const say = (text) => log(cleanLine(text));
  const head = git(["rev-parse", "--short", "HEAD"]).trim();
  const pages = (lanes.length ? lanes : [chunk]).map((id) => {
    const ctx = gather(context, id, { git, on, env });
    const made = evidenceParts(ctx);
    writeInside(root, `${FOLDER}/${id}.md`, evidencePage(ctx, made, { today, head }));
    return { ctx, made, todo: made.todo };
  });
  for (const { ctx, made, todo } of pages) {
    say(`${ctx.chunk}${ctx.row.title ? `: ${ctx.row.title}` : ""}`);
    if (ctx.row.forClient) say(ctx.row.forClient);
    say(statusOf(ctx));
    for (const part of made.parts) say(`${part.title}: ${part.said}`);
    if (made.leftOut.length) say(`Left out by tracks.evidence.leaveOut: ${leftOutWords(made.leftOut)}`);
    log(todo.length ? `Still missing, ${todo.length}:` : noneMissing(ctx));
    for (const each of todo) say(`- ${each}`);
  }
  if (lanes.length) writeInside(root, `${FOLDER}/${chunk}.md`, lanesPage(chunk, pages, today));
  log(`The page: ${FOLDER}/${chunk}.md`);
  return 0;
}
