// `wf ask answers`, `import`, `export`, and `history`: the answers to a page,
// shown, brought back from an exported page, written out as one file, and
// every round kept.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { writeWhole } from "../../../../shared/files.mjs";
import { answersMarkdown, checkAnswers } from "../life/answers.mjs";
import { everyAsk, historyMarkdown, keepRound, readLive, readReplies, rounds } from "../life/live.mjs";
import { askLines, pendingAsks } from "../life/more.mjs";
import { answersPath, askDir } from "../life/store.mjs";
import { exportHtml } from "../page.mjs";
import { current, flag, specOrFail } from "./context.mjs";

/** Pull the answers JSON out of what the page's Copy answers gives, or a plain file. */
export function answersFromText(text) {
  const fenced = text.match(/```json\s*([\s\S]*?)```/);
  return JSON.parse(fenced ? fenced[1] : text);
}

/** `wf ask import`: answers from an exported page, or pasted from the chat. */
export function importAnswers(c, [file], log) {
  const raw = answersFromText(readFileSync(file, "utf8"));
  const spec = specOrFail(c.view, raw?.id);
  const { answers, problems } = checkAnswers(spec, raw, c.kinds);
  if (problems) {
    for (const problem of problems) log(problem);
    return 1;
  }
  mkdirSync(join(c.view, "answers"), { recursive: true, mode: 0o700 });
  writeWhole(answersPath(c.view, spec.id), `${JSON.stringify(answers, null, 2)}\n`);
  keepRound(c.view, spec, answers);
  log(answersMarkdown(spec, answers, readReplies(c.view, spec.id), { brief: true }).trimEnd());
  return 0;
}

/** `wf ask answers <id> [--all | --json]`: the answers saved so far, and the asks for more not answered yet. */
export function showAnswers(c, args, log) {
  const { spec, answers, raw } = current(c, args[0]);
  if (args.includes("--json")) {
    log(JSON.stringify(raw ?? null, null, 2));
    return 0;
  }
  const waiting = pendingAsks(c.view, spec);
  log(`${answersMarkdown(spec, answers, readReplies(c.view, spec.id), { brief: !args.includes("--all") }).trimEnd()}${waiting.length ? `\n\nAsked for more, not answered yet:\n${askLines(spec, waiting).join("\n")}` : ""}`);
  return 0;
}

/** `wf ask history`: every ask with answers kept, or one page's rounds. */
export function history(c, args, log) {
  const id = args[0] && !args[0].startsWith("--") ? args[0] : null;
  if (!id) {
    const all = everyAsk(c.view);
    if (args.includes("--json")) log(JSON.stringify(all, null, 2));
    else if (!all.length) log("No answers kept yet. Each send to an ask page keeps a round here.");
    else for (const a of all) log(`${a.id.padEnd(28)} ${String(a.rounds).padStart(3)} ${a.rounds === 1 ? "round " : "rounds"}  last ${a.last.replace("T", " ").slice(0, 16)}  ${a.title}`);
    return 0;
  }
  log(args.includes("--json") ? JSON.stringify(rounds(c.view, id), null, 2) : historyMarkdown(c.view, id).trimEnd());
  return 0;
}

/** `wf ask export <id> [--out <dir>]`: the page as one HTML file, with its answers as JSON and Markdown, its rounds, and its status. */
export function exportPage(c, args, log) {
  const id = args[0];
  const { spec, answers } = current(c, id);
  const out = flag(args, "--out") ?? join(askDir(c.view, id), "export");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${id}.html`), exportHtml(c.view, spec, c.kinds, answers));
  writeFileSync(join(out, `${id}.md`), answersMarkdown(spec, answers));
  writeFileSync(join(out, `${id}.answers.json`), `${JSON.stringify(answers, null, 2)}\n`);
  const kept = rounds(c.view, id).length;
  if (kept) writeFileSync(join(out, `${id}.history.md`), historyMarkdown(c.view, id));
  const live = spec.live ? readLive(c.view, id) : null;
  if (live) writeFileSync(join(out, `${id}.status.json`), `${JSON.stringify(live, null, 2)}\n`);
  log(`${relative(c.root, out) || out}: ${id}.html (one file, pictures inside; answered offline, it saves an answers file for npx wf ask import), ${id}.md, ${id}.answers.json${kept ? `, ${id}.history.md (${kept} ${kept === 1 ? "round" : "rounds"})` : ""}${live ? `, ${id}.status.json` : ""}`);
  return 0;
}
