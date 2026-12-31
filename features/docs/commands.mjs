// The wf commands of the docs, always on: `wf doc:find`, `wf doc:facts`, and `wf doc:check`, the docs' entries, facts,
// and checks; `wf docs sync | languages`, the kit's docs kept in step; `wf id`, where an ID is defined and cited, its
// clashes, and the next one; and `wf decision` and `wf question`, the logs. bin/wf.mjs takes them in; each loads its code only when
// run.

import { relative, resolve, sep } from "node:path";

import { loadConfig, project, projectRoot } from "../config/lib/config.mjs";
import { strayArgs } from "../../shared/process.mjs";

export const commands = {
  async "doc:find"([query, ...paths]) {
    const { findEntries } = await import("./lib/shape.mjs");
    if (!query) {
      console.log("Usage: wf doc:find <ID, date, or heading> [file or folder ...]   (default: docs)");
      return 2;
    }
    // A path given is from the folder it was run in, as a shell's are.
    const root = projectRoot();
    const found = findEntries(root, query, paths.map((path) => relative(root, resolve(path)).split(sep).join("/") || "."));
    for (const entry of found) console.log(`${entry.path}:${entry.line}\n${entry.text}\n`);
    console.log(found.length ? `${found.length} found.` : `Nothing starts with "${query}". Try grep for a word inside an entry.`);
    return 0;
  },

  async "doc:facts"([which]) {
    const { growth, status } = await import("./lib/facts.mjs");
    const context = project();
    const parts = which === "status" ? [status] : which === "growth" ? [growth] : [status, growth];
    const lines = [];
    for (const part of parts) lines.push(...(await part(context)));
    console.log(lines.join("\n"));
    return 0;
  },

  async "doc:check"() {
    const { problems, warnings } = await import("./lib/check.mjs");
    const context = project();
    const found = await problems(context);
    const { cleanLine } = await import("../../shared/words.mjs");
    for (const problem of found) console.log(cleanLine(problem));
    const noted = warnings(context);
    for (const warning of noted) console.log(`WARN ${cleanLine(warning)}`);
    const also = noted.length ? `, and ${noted.length} ${noted.length === 1 ? "warning" : "warnings"} to judge` : "";
    console.log(found.length === 0 ? `Docs are in step${also}.` : `${found.length} to look at${also}.`);
    return found.length === 0 ? 0 : 1;
  },

  async docs([sub, ...rest]) {
    const stray = strayArgs(rest, () => false, "wf docs sync | wf docs languages");
    if (stray) return stray;
    const { syncDocs } = await import("./lib/sync/sync.mjs");
    if (sub === "languages") {
      const { detectLanguages } = await import("./lib/languages.mjs");
      const { config, tracked, files, start } = project();
      const found = detectLanguages(tracked, files, start);
      console.log(`review.languages, from this project's files:\n${JSON.stringify(found, null, 2)}`);
      console.log(Object.keys(config.review.languages).length ? `Set now: ${Object.keys(config.review.languages).join(", ")}.` : "Not set yet: narrow the globs to where each language's code is, set review.languages in .workflow/config.json, then run wf docs sync.");
      return 0;
    }
    if (sub !== "sync") {
      console.log("Usage: wf docs sync | wf docs languages");
      return 2;
    }
    const root = projectRoot();
    const notes = [];
    const changed = syncDocs(root, loadConfig(root), undefined, { note: (line) => notes.push(line) });
    for (const line of [...changed.map((file) => `${file}: written`), ...notes]) console.log(line);
    if (!changed.length && !notes.length) console.log("Workflow docs already match the kit.");
    return 0;
  },

  /** `wf id`: where an ID is defined and cited, or with a word first, its clashes, the next one, and renumbering. */
  async id(args) {
    if (args.includes("--clashes")) {
      const { idClashes, clashLines } = await import("./lib/ids/clash.mjs");
      const root = projectRoot();
      const found = idClashes(root, loadConfig(root), { fetch: !args.includes("--no-fetch") });
      for (const line of clashLines(found)) console.log(line);
      return found.clashes.length ? 1 : 0;
    }
    if (args[0] === "next") {
      const { runNext } = await import("./lib/ids/next.mjs");
      const root = projectRoot();
      return runNext(root, loadConfig(root), args.slice(1));
    }
    if (args[0] === "renumber") {
      const stray = strayArgs(args.slice(1), (arg) => arg === "--write" || arg === "--no-fetch", "wf id renumber [--write] [--no-fetch]");
      if (stray) return stray;
      const { renumber } = await import("./lib/ids/renumber.mjs");
      const root = projectRoot();
      const { lines, left } = renumber(root, loadConfig(root), { write: args.includes("--write"), fetch: !args.includes("--no-fetch") });
      for (const line of lines) console.log(line);
      return left ? 1 : 0;
    }
    const target = args.find((a) => !a.startsWith("--"));
    if (!target) {
      console.log("Usage: wf id <ID> [--all]   such as R-GM-119, C-GM-41, GM-07, D-GM-101, Q-113, or a fixture's name; the patterns are in docs/workflow/ids.md\n       wf id --clashes [--no-fetch]   the IDs this branch adds that main or an open branch adds too\n       wf id next <kind> [area] [--count <n>]   reserve the next ID of a kind, so no other branch takes it\n       wf id renumber [--write]   give this branch's clashing IDs new ones, where this branch wrote them");
      return 2;
    }
    const { findId, idLines } = await import("./lib/ids/find.mjs");
    const { config, tracked, files, links } = project();
    const found = findId({ config, tracked: tracked.filter((path) => !links.has(path)), files }, target);
    for (const line of idLines(found, { all: args.includes("--all") })) console.log(line);
    return found.defined.length || found.cited.length ? 0 : 1;
  },

  async decision([sub, ...args]) {
    const { localToday } = await import("../../shared/dates.mjs");
    const { addDecision, supersedeAll } = await import("./lib/logs/decisions.mjs");
    const root = projectRoot();
    const config = loadConfig(root);
    if (sub === "add" && args.length === 3) {
      console.log(addDecision(root, config, args[0], args[1], args[2], localToday()));
      return 0;
    }
    if (sub === "supersede" && args.length >= 2) {
      // Every ID before the last is superseded by the last, so none given is dropped.
      const by = args.at(-1);
      supersedeAll(root, config, args.slice(0, -1), by);
      for (const id of args.slice(0, -1)) console.log(`${id} superseded by ${by}`);
      return 0;
    }
    console.log('Usage: wf decision add <file> "<decision>" "<why>"   or   wf decision supersede <ID> [<ID> ...] <by ID>');
    return 2;
  },

  async question(args) {
    if (args[0] === "inbox" || args[0] === "pull" || args[0] === "publish") {
      // wf refuses these while team is off; team's asks.mjs holds them.
      const { hook } = await import("../index.mjs");
      const { featuresOn } = await import("../config/lib/switches.mjs");
      const root = projectRoot();
      return hook("team", "asks", featuresOn(loadConfig(root), root)).runTeamQuestion(args);
    }
    if (args[0] === "ask") {
      // Asked again on this machine, each as it was asked: ask pages are always on, so this needs no feature.
      const { runAskAgain } = await import("../ask/lib/command/record.mjs");
      return runAskAgain(args.slice(1));
    }
    if (args[0] === "table" && args.length === 1) {
      const { runQuestionTable } = await import("./lib/logs/chunkQuestions.mjs");
      const root = projectRoot();
      return runQuestionTable(root, loadConfig(root));
    }
    const { localToday } = await import("../../shared/dates.mjs");
    const { runQuestion } = await import("./lib/logs/questions.mjs");
    const root = projectRoot();
    const config = loadConfig(root);
    const code = runQuestion(root, config, args, localToday());
    // A resolved question's page leaves the team server too, so it waits in no one's inbox; with team off there is none.
    if (code === 0 && args[0] === "resolve") {
      const { hook } = await import("../index.mjs");
      const { featuresOn } = await import("../config/lib/switches.mjs");
      await hook("team", "asks", featuresOn(config, root))?.closeQuestion(root, config, args[1]);
    }
    return code;
  },
};
