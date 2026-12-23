// What every `wf ask` subcommand starts from: the project, its own templates
// and parts, the page asked about, and the team server it went to, if any.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { loadConfig, projectRoot } from "../../../config/lib/config.mjs";
import { featuresOn } from "../../../config/lib/switches.mjs";
import { hook } from "../../../index.mjs";
import { kindsFor } from "../../../../shared/kinds.mjs";
import { flagValue } from "../../../../shared/process.mjs";
import { readAnswers } from "../page.mjs";
import { withMore } from "../life/more.mjs";
import { readSpec } from "../life/store.mjs";
import { checkTemplate } from "../templates.mjs";
import { VIEW_DIR } from "../view/view.mjs";

/** The team server's client, through team's asks.mjs, or null while team is off. */
export const teamClient = (c) => hook("team", "asks", featuresOn(c.config, c.root));

/** The team server a page goes to: null while team is off, without a server, or for a page kept on this computer. */
export const teamOf = (c, spec) => teamClient(c)?.teamOf(c, spec) ?? null;

export const PROJECT_TEMPLATES = ".workflow/ask-templates";

export const PROJECT_PARTS = ".workflow/ask-parts";

/** The project's parts, by name: each a block list kept as data, or `{ blocks }`. Problems name a file that is not right. */
export function projectParts(root) {
  const dir = join(root, PROJECT_PARTS);
  const parts = {};
  const problems = [];
  if (!existsSync(dir)) return { parts, problems };
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const name = file.replace(/\.json$/, "");
    try {
      const raw = JSON.parse(readFileSync(join(dir, file), "utf8"));
      const blocks = Array.isArray(raw) ? raw : raw?.blocks;
      if (!Array.isArray(blocks)) problems.push(`${PROJECT_PARTS}/${file}: a part is a list of blocks, or { "blocks": [...] }`);
      else parts[name] = blocks;
    } catch (err) {
      problems.push(`${PROJECT_PARTS}/${file}: not JSON (${err.message})`);
    }
  }
  return { parts, problems };
}

/** The project's own templates, by name, and the problems with any that are not right. */
export function projectTemplates(root) {
  const dir = join(root, PROJECT_TEMPLATES);
  const out = {};
  const problems = [];
  if (!existsSync(dir)) return { templates: out, problems };
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    let raw;
    try {
      raw = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch (err) {
      problems.push(`${PROJECT_TEMPLATES}/${file}: not JSON (${err.message})`);
      continue;
    }
    const { template, problems: found } = checkTemplate(raw, `${PROJECT_TEMPLATES}/${file}`);
    if (found) problems.push(...found);
    else if (out[template.name]) problems.push(`${PROJECT_TEMPLATES}/${file}: ${template.name} is named twice`);
    else out[template.name] = template;
  }
  return { templates: out, problems };
}

export const USAGE = `Usage: wf ask templates | example <template> | fields <part> | page <spec.json | -> [--check] [--local] [--replace] | open <id> | wait <id> [--timeout <s>]
       wf ask answers <id> [--all | --json] | record <id> | export <id> [--out <dir>] | import <answers.json>
       wf ask live <id> [--state running|waiting|done|failed] [--step <text>] [--progress <n>/<of>] [--log <line>] [--blocks <file | ->] [--clear]
       wf ask reply <id> <question> <text> | history [<id>] [--json] | remove <id> [--force] | prune [--days <n>] [--dry-run]
       wf ask more <id> <question | --page> [--md <file | ->] [--text <words>] [--blocks <file | ->] [--option <json>]... [--recommend <json | file | ->]
       wf ask model-check <id> | --chunk <chunk>`;

/** Whether no shared server is started, as tests ask with WF_ASK_NO_SERVER=1. */
export const noServer = () => process.env.WF_ASK_NO_SERVER === "1";

/** A flag's value, or undefined when it is not given. */
export const flag = (args, name) => flagValue(args, name) ?? undefined;

/** What a subcommand in a project starts from: the root, its config, the served folder, the pin kinds, and its own templates. */
export function context() {
  const root = projectRoot();
  const config = loadConfig(root);
  return { root, config, view: join(root, VIEW_DIR), kinds: kindsFor(config), custom: projectTemplates(root) };
}

/** The page's spec, with the options the agent added since it was built. */
export function specOrFail(view, id) {
  const spec = readSpec(view, id);
  if (!spec) throw new Error(`no ask page ${id}; build it with npx wf ask page <spec.json>`);
  return withMore(view, spec);
}

/** The answers to the page as it is now, or null. */
export function current(c, id) {
  const spec = specOrFail(c.view, id);
  const answers = readAnswers(c.view, id);
  return { spec, answers: answers?.hash === spec.hash ? answers : null, raw: answers };
}
