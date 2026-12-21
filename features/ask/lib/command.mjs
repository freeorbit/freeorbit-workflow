// `wf ask`: ask a person on a page beside the chat. `wf view`, which serves
// the pages, is features/ask/lib/view/command.mjs.
//
//   wf ask templates                   the templates, what each is for
//   wf ask example <template>          an example spec to start from, with stand-in pictures so it builds as it is
//   wf ask fields <part>               one template's, question type's, or block's fields and limits
//   wf ask page <spec.json | -> [--check] [--local]   build the page and print its address; --check only checks the spec;
//                                      --local keeps it on this machine, though the config names a team server
//   wf ask open <id>                   open the page where the person looks: Orca's browser, Claude's pane, or the system's (ask.open)
//   wf ask wait <id> [--timeout <s>]   block until the page's answers are sent; prints them
//   wf ask answers <id> [--all | --json]  the answers saved so far; --all lists the ones as recommended too
//   wf ask record <id>                 "later" answers to the open questions, recorded choices to the decisions log
//   wf ask export <id> [--out <dir>]   the page as one HTML file, with the answers as JSON and Markdown
//   wf ask import <answers.json>       answers sent back from an exported page, or pasted from the chat
//   wf ask live <id> [--state s] [--step "…"] [--progress 3/8] [--log "…"] [--blocks <file | ->] [--clear]
//                                      update a live page while a step runs; it redraws in place
//   wf ask reply <id> <question> <text>   the agent's reply under a question; the page waits for a send again
//   wf ask more <id> <question | --page> [--md <file | ->] [--text <words>] [--blocks <file | ->] [--option <json>]
//                                      more under a question the person asked about, in place; the draft stays
//   wf ask history [<id>] [--json]     every ask with answers kept, or one page's rounds as Markdown
//   wf ask remove <id> [--force]       remove a page, its answers, and its rounds, here and on the team server; --force for one still asked
//   wf ask prune [--days <n>] [--dry-run]   remove the pages answered, archived, or finished, untouched for ask.keep days
//   wf ask model-check <id> | --chunk <chunk>   whether the migrations build each data model the person approved
//
// Each subcommand is in features/ask/lib/command/: build.mjs, talk.mjs, wait.mjs, answers.mjs, record.mjs, and remove.mjs.

import { checkModels, example, fields, listTemplates, open, page } from "./command/build.mjs";
import { context, USAGE } from "./command/context.mjs";
import { record } from "./command/record.mjs";
import { prune, remove } from "./command/remove.mjs";
import { live, more, reply } from "./command/talk.mjs";
import { exportPage, history, importAnswers, showAnswers } from "./command/answers.mjs";
import { wait } from "./command/wait.mjs";

const IN_PROJECT = { page, open, wait, answers: showAnswers, record, export: exportPage, import: importAnswers, live, reply, more, history, remove, prune, "model-check": checkModels };

/** `wf ask ...`; resolves to the exit code. */
export async function runAsk([sub, ...args], log = console.log) {
  if (sub === "templates") return listTemplates(args, log);
  if (sub === "example") return example(args, log);
  if (sub === "fields") return fields(args, log);
  const run = Object.hasOwn(IN_PROJECT, sub) ? IN_PROJECT[sub] : null;
  if (!run || (!args[0] && sub !== "history" && sub !== "prune")) {
    log(USAGE);
    return 2;
  }
  return run(context(), args, log);
}

