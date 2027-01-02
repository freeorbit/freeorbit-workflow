// `wf plan <chunk or path> [--paste]`: a plan's steps with where each stands, and what is wrong in its shape, whether or not
// a board shows it. With --paste, its rows with a tab between the cells, to paste into monday or a sheet: only what a client
// may read, and nothing at all while a cell holds what the board would refuse, or what a sheet would run as a formula.

import { featuresOn } from "../../config/lib/switches.mjs";
import { chunkPlan, planGaps, plansFolder, readPlanDoc } from "../../docs/lib/chunkplan.mjs";
import { CHUNK_ID } from "../../docs/lib/lanes.mjs";
import { listedPlans } from "../../docs/lib/plan.mjs";
import { findChunk, lanesIn } from "../../docs/lib/shape.mjs";
import { cleanLine, plural } from "../../../shared/words.mjs";

const USAGE = "Usage: wf plan <chunk | path.md> [--paste]   a plan's steps and where each stands; --paste gives rows for monday or a sheet: Step, ID, Status, Who";

// The most characters a pasted cell has; past it nothing reads one at a glance.
const MOST = 2000;

/** Why a cell cannot be pasted, or null. */
function cellProblem(text) {
  if (text.length > MOST) return `is over ${MOST} characters`;
  // A sheet takes a cell's quotes off and reads what is inside, over several rows when one is left open.
  if (/^\s*"/.test(text)) return "starts with a double quote, which a sheet takes off, reading on from there";
  // A sheet runs a cell that starts with one of these, and some their full-width forms.
  if (/^\s*[=+\-@＝＋－＠]/.test(text)) return `starts with "${text.trim()[0]}", which a sheet runs as a formula`;
  return /[\p{C}\p{Default_Ignorable_Code_Point}]/u.test(text) ? "holds a character that does not show, such as a tab" : null;
}

const CELLS = [["Step", "name"], ["ID", "id"], ["Status", "status"], ["Who", "who"]];

/** The rows to paste, and why any cannot be. */
export function pasteRows(steps) {
  const wrong = steps.flatMap((step) => CELLS.flatMap(([name, key]) => {
    const why = cellProblem(step[key]);
    return why ? [`${step.id}'s ${name} ${why}`] : [];
  }));
  return { rows: steps.map((step) => CELLS.map(([, key]) => step[key]).join("\t")), wrong };
}

/** What a plan's print says of it: its title, its counts, and each phase with its steps. */
function planLines(path, { title, phases, steps }) {
  const by = new Map();
  for (const step of steps) by.set(step.key ?? "unread", (by.get(step.key ?? "unread") ?? 0) + 1);
  return [
    `${title || "A plan"}, ${path}: ${plural(steps.length, "step")}${steps.length ? `, ${[...by].map(([key, count]) => `${count} ${key}`).join(", ")}` : ""}.`,
    ...phases.flatMap((phase) => ["", phase.title, ...phase.steps.map((step) => `  ${step.id}  ${step.name}  [${step.status}; ${step.who}]`)]),
  ];
}

/** The plans an argument names, a doc by its path or a chunk by its ID: { paths } or { code, lines } when there are none. */
function plansNamed(context, name) {
  const { config, tracked, files } = context;
  if (name.endsWith(".md")) return tracked.includes(name) ? { paths: [name] } : { code: 2, lines: [`${name} is no doc of this project; give its path from the project's root.`] };
  if (!CHUNK_ID.test(name)) return { code: 2, lines: [USAGE] };
  const texts = [config.buildOrder.file, config.buildOrder.done].filter((path) => tracked.includes(path)).map((path) => files(path));
  const lanes = lanesIn(texts, name);
  if (!findChunk(texts, name) && !lanes.length) return { code: 2, lines: [`No row for ${name} in the build order or the done list.`] };
  const { reason, near, place, ...own } = chunkPlan(context, name);
  // A chunk in lanes has its own and each lane's.
  const all = [own, ...lanes.map((lane) => chunkPlan(context, lane))];
  const every = (key) => [...new Set(all.flatMap((each) => each[key]))];
  const [plans, decisions, runbooks, said] = [every("plans"), every("decisions"), every("runbooks"), [...every("wrong"), ...every("wrongRunbooks")]];
  const agreed = decisions.length ? [`${name} was agreed in ${decisions.join(", ")}`] : [];
  const followed = runbooks.length ? [`${plural(runbooks.length, "runbook")} of ${name}: ${runbooks.join(", ")}`] : [];
  if (plans.length) return { paths: plans, said, more: [...agreed, ...followed] };
  if (own.decisions.length) return { code: said.length ? 1 : 0, lines: [...agreed, ...followed, ...said] };
  // Each lane's own answer, in words, or "" for one with none.
  const answers = lanes.map((lane, i) => {
    const { decisions: ids, reason: why } = all[i + 1];
    return [lane, ids.length ? `${lane} was agreed in ${ids.join(", ")}` : why ? `${lane} has no plan: ${why}` : ""];
  });
  if (!reason && answers.some(([, answer]) => answer)) {
    const without = answers.filter(([, answer]) => !answer).map(([lane]) => lane);
    return { code: without.length || said.length ? 1 : 0, lines: [...said, ...answers.map(([, answer]) => answer).filter(Boolean), ...(without.length ? [`${without.join(", ")}: neither a plan nor a reason for none.`] : [])] };
  }
  if (reason) return { code: 0, lines: [`${name} has no plan: ${reason}`, ...said] };
  return { code: 1, lines: [...said, `${name} has no plan. Start one in ${plansFolder(context, name)} from the kit's features/docs/templates/plan.md, then write "Plan: <path>" ${place}; or there, "Plan: <IDs>" for the decisions it was agreed in, or "Plan: none, <why>" when it needs none.`, ...(near.length ? [`Named after it, and not a plan: ${near.join(", ")}.`] : [])] };
}

/** A line's own indent, which cleanLine would take. */
const indentOf = (line) => line.slice(0, line.length - line.trimStart().length);

/** `wf plan`: 0 when each plan reads right, 1 when one does not or there is none, 2 for words it does not take. */
export function runPlan(context, args, { log: print = console.log, warn: tell = console.error, on = featuresOn(context.config, context.root) } = {}) {
  // Every line but a pasted row, whose tabs stay, may hold a doc's words or a file's name.
  const log = (line) => print(line && indentOf(line) + cleanLine(line.trimStart()));
  const warn = (line) => tell(cleanLine(line));
  const paste = args.includes("--paste");
  const [name, ...more] = args.filter((arg) => arg !== "--paste");
  if (!name || more.length) {
    log(USAGE);
    return 2;
  }
  const { paths, code, lines = [], said = [], more: also = [] } = plansNamed(context, name);
  if (!paths) {
    for (const line of lines) (paste ? warn : log)(line);
    return code;
  }
  // What is pasted a client reads, so it is held to what the board takes.
  const read = paths.map((path) => [path, readPlanDoc(context, path, paste ? { client: true } : {})]);
  // Where the plan is kept holds no paste up.
  const gaps = new Map(paths.map((path) => [path, paste ? [] : planGaps(context, path)]));
  const problems = [...said, ...[...gaps.values()].flat(), ...read.flatMap(([, plan]) => plan.problems)];
  if (!paste) {
    for (const [path, plan] of read) for (const line of plan.phases.length || plan.problems.length || gaps.get(path).length ? planLines(path, plan) : [`${path} has no "## Phase" heading, so no steps to follow: ${plan.title ? "give it one, as in writing-docs.md, Plan docs" : "a runbook, or a doc of its own shape"}.`]) log(line);
    for (const line of also) log(line);
    for (const [path, { wording, left, unread }] of read) {
      for (const what of unread) log(`Not read as steps: ${what}`);
      if (listedPlans(context.config).some((each) => each.path === path)) for (const what of left) log(`Left off the board: ${what}`);
      else if (wording.length) log(`Before a client can read ${path}, ${plural(wording.length, "thing")} in it must be reworded; npx wf plan ${path} --paste lists ${wording.length === 1 ? "it" : "them"}. Until then nothing has to change.`);
    }
    for (const problem of problems) log(problem);
    return problems.length ? 1 : 0;
  }
  // Each plan's steps are numbered from 1.1, and each is a group of its own.
  if (paths.length > 1) {
    warn(`${name} has ${paths.length} plans; paste one at a time with npx wf plan <path> --paste: ${paths.join(", ")}`);
    return 1;
  }
  // Two hands writing one board would give the client each step twice.
  const synced = on.has("board") ? paths.filter((path) => listedPlans(context.config).some((each) => each.path === path)) : [];
  if (synced.length) {
    warn(`${synced.join(", ")} is in board.workItems.plans, so npx wf board sync puts its steps on the board: pasted too, each would be there twice.`);
    return 1;
  }
  const steps = read.flatMap(([, plan]) => plan.steps);
  const { rows, wrong } = pasteRows(steps);
  if (!steps.length || problems.length || wrong.length) {
    for (const problem of [...problems, ...wrong]) warn(problem);
    warn(steps.length ? "Nothing is given to paste until these are put right." : "No steps to paste.");
    return 1;
  }
  for (const row of rows) print(row);
  for (const what of read.flatMap(([, { left, unread }]) => [...left, ...unread])) warn(`Left out: ${what}`);
  warn(`${plural(rows.length, "row")}: Step, ID, Status, Who. Paste them into a monday group or a sheet.`);
  return 0;
}
