// `wf ask live`, `reply`, and `more`: what the agent says on a page still
// open, a live page's status, a reply under a question, and more where the
// person asked for it, each drawn in place.

import { readFileSync } from "node:fs";

import { addReply, readLive, updateLive, writeLive } from "../life/live.mjs";
import { addMore, moreBlocks, PAGE, pendingAsks } from "../life/more.mjs";
import { markdownProblems } from "../markdown.mjs";
import { projectReaders, sourcesFor } from "../sources.mjs";
import { flag, projectParts, specOrFail, teamClient, teamOf, USAGE } from "./context.mjs";

/** `wf ask live`: lay an update over a live page's status; the open page redraws it. */
export function live(c, args, log) {
  const id = args[0];
  const spec = specOrFail(c.view, id);
  if (!spec.live) throw new Error(`the page ${id} is not live; give its spec "live": true, or use the status template, and build it again`);
  const all = (name) => args.flatMap((a, i) => (a === name && args[i + 1] != null ? [args[i + 1]] : []));
  const blocksArg = flag(args, "--blocks");
  const change = {
    state: flag(args, "--state"),
    step: flag(args, "--step"),
    progress: flag(args, "--progress")?.split("/"),
    log: all("--log"),
    clear: args.includes("--clear"),
    blocks: blocksArg == null ? undefined : JSON.parse(blocksArg === "-" ? readFileSync(0, "utf8") : readFileSync(blocksArg, "utf8")),
  };
  if (change.blocks && !Array.isArray(change.blocks)) change.blocks = change.blocks.blocks;
  const team = teamOf(c, spec);
  const parts = projectParts(c.root);
  const { live: next, problems } = updateLive(readLive(c.view, id), change, { off: new Set(spec.off ?? []), parts: parts.parts, source: sourcesFor(c.root, c.config), ...projectReaders(c.root) });
  if (problems.length) {
    for (const problem of problems) log(problem);
    return 1;
  }
  writeLive(c.view, id, next);
  if (team) return teamClient(c).sendLive(team, id, next).then(() => { log(`${id}: ${next.state}${next.step ? `, ${next.step}` : ""}${next.progress ? ` (${next.progress[0]} of ${next.progress[1]})` : ""}, on the team server`); return 0; });
  log(`${id}: ${next.state}${next.step ? `, ${next.step}` : ""}${next.progress ? ` (${next.progress[0]} of ${next.progress[1]})` : ""}`);
  return 0;
}

/** `wf ask reply`: the agent's reply under one question. */
export function reply(c, [id, question, ...words], log) {
  const spec = specOrFail(c.view, id);
  if (spec.off?.includes("replies")) throw new Error(`replies are turned off on the page ${id}`);
  const team = teamOf(c, spec);
  if (team) return teamClient(c).sendReply(team, id, question, words.join(" ")).then(({ count }) => { log(`${id}: replied under ${question} on the team server (${count} ${count === 1 ? "reply" : "replies"}). The page waits for a send again; run npx wf ask wait ${id}.`); return 0; });
  const n = addReply(c.view, spec, question, words.join(" "));
  log(`${id}: replied under ${question} (${n} ${n === 1 ? "reply" : "replies"}). The page waits for a send again; run npx wf ask wait ${id}.`);
  return 0;
}

/**
 * `wf ask more`: more under a question, or the page, that the person asked
 * about: Markdown (`--md`, a file or -; `--text`, words), blocks, options
 * added to the question, and on a settings page settings it recommends. The page draws it in place; the person's answers stay.
 */
export async function more(c, args, log) {
  const id = args[0];
  const spec = specOrFail(c.view, id);
  const page = args.includes("--page");
  const question = page ? PAGE : args[1];
  if (!question || question.startsWith("--")) {
    log(USAGE);
    return 2;
  }
  const values = (name) => args.flatMap((a, i) => (a === name && args[i + 1] != null ? [args[i + 1]] : []));
  const read = (from) => readFileSync(from === "-" ? 0 : from, "utf8");
  // --text takes every word after it, up to the next flag.
  const at = args.indexOf("--text");
  const next = args.findIndex((a, i) => i > at && a.startsWith("--"));
  const words = at < 0 ? "" : args.slice(at + 1, next < 0 ? args.length : next).join(" ");
  const sources = [...values("--md").map(read), words].filter((t) => t.trim());
  const md = sources.join("\n\n");
  const blocks = values("--blocks").flatMap((from) => {
    const raw = JSON.parse(read(from));
    return Array.isArray(raw) ? raw : raw?.blocks ?? [];
  });
  const options = values("--option").map((raw) => JSON.parse(raw));
  // Inline, or from a file or stdin for one with a long value, such as a list of checks.
  const wanted = values("--recommend").flatMap((from) => [JSON.parse(/^\s*[[{]/.test(from) ? from : read(from))].flat());
  if (!md && !blocks.length && !options.length && !wanted.length) {
    log("A reply shows something: --md <file | ->, --text <words>, --blocks <file | ->, --option <json>, or on a settings page --recommend <json | file | ->.");
    return 2;
  }
  let recommend = [];
  if (wanted.length) {
    const { suggestions } = await import("../../../config/lib/suggest.mjs");
    const found = suggestions(c.root, spec, wanted);
    for (const warning of found.warnings) log(warning);
    if (found.problems.length) {
      for (const problem of found.problems) log(problem);
      log("Not sent: nothing of this reply is on the page.");
      return 1;
    }
    recommend = found.recommend;
  }
  // Markdown read as the page will draw it: refused when it came through the shell as one line, a warning for a fence left open.
  // Each source on its own, so one that came as one line is caught before the sources are joined.
  const said = [...sources, ...blocks.filter((b) => b?.type === "text").map((b) => String(b.text ?? ""))].filter(Boolean).map(markdownProblems);
  const refused = said.find((p) => p.refuse);
  if (refused) {
    log(`Not sent: ${refused.refuse}.`);
    return 1;
  }
  for (const warning of new Set(said.flatMap((p) => p.warnings))) log(`Markdown: ${warning}.`);
  const parts = projectParts(c.root);
  const checked = moreBlocks({ md: md || null, blocks }, { off: new Set(spec.off ?? []), parts: parts.parts, source: sourcesFor(c.root, c.config), ...projectReaders(c.root) });
  if (checked.problems.length) {
    for (const problem of checked.problems) log(problem);
    return 1;
  }
  const team = teamOf(c, spec);
  const answering = team ? [] : pendingAsks(c.view, spec).filter((a) => a.question === question).map((a) => `“${a.text.replace(/\s+/g, " ")}”`);
  if (team) await teamClient(c).sendMore(team, id, question, checked.blocks, options);
  else addMore(c.view, spec, question, { blocks: checked.blocks, options, recommend });
  const n = (count, one) => `${count} ${one}${count === 1 ? "" : "s"}`;
  const shows = [checked.blocks.length ? n(checked.blocks.length, "block") : "", options.length ? n(options.length, "added option") : "", recommend.length ? n(recommend.length, "recommendation") : ""].filter(Boolean).join(" and ");
  log(`${id}: more ${page ? "on the page" : `under ${question}`}${team ? " on the team server" : ""}${answering.length ? `, answering ${answering.join(", ")}` : ""}, with ${shows}. The page shows it now; run npx wf ask wait ${id} again.`);
  return 0;
}
