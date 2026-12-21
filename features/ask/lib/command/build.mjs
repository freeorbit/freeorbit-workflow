// `wf ask templates`, `example`, `fields`, `page`, `open`, and `model-check`:
// what a page is built from, the page built and opened, and whether the
// migrations build the data model it approved.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { projectRoot } from "../../../config/lib/config.mjs";
import { KIT_ROOT } from "../../../../shared/kit.mjs";
import { modelCheck } from "../erd/model-check.mjs";
import { fieldParts, fieldsOf } from "../fields.mjs";
import { askState } from "../life/answers.mjs";
import { askDir, readSpec } from "../life/store.mjs";
import { buildPage, checkPage } from "../page.mjs";
import { placeholderPng } from "../placeholder.mjs";
import { sourcesFor } from "../sources.mjs";
import { TEMPLATES } from "../templates.mjs";
import { openPage } from "../view/harness.mjs";
import { asker, register, startHub } from "../view/hub.mjs";
import { VIEW_PORT, viewAddress } from "../view/view.mjs";
import { flag, projectParts, projectTemplates, PROJECT_TEMPLATES, specOrFail, teamClient, teamOf, USAGE } from "./context.mjs";

export const EXAMPLES = join(KIT_ROOT, "features", "ask", "skills", "ask-page", "examples");

// Where `wf ask example` writes its stand-in pictures: under the served folder, which a project does not commit.
export const EXAMPLE_PICTURES = ".cache/view/example-pictures";

/** `wf ask templates`: the kit's templates and the project's own. */
export function listTemplates(args, log) {
  for (const [name, t] of Object.entries(TEMPLATES)) log(`${name.padEnd(13)} ${t.use} (${t.items}, ${t.layout})`);
  log(`Start from an example: npx wf ask example <template>. They are in ${relative(process.cwd(), EXAMPLES) || EXAMPLES}.`);
  let custom = { templates: {}, problems: [] };
  try {
    custom = projectTemplates(projectRoot());
  } catch {
    // Outside a project there are only the kit's.
  }
  const own = Object.values(custom.templates);
  if (own.length) log(`\nThis project's, in ${PROJECT_TEMPLATES}:`);
  for (const t of own) log(`${t.name.padEnd(13)} ${t.use} (${t.items}, ${t.layout})`);
  for (const problem of custom.problems) log(problem);
  return custom.problems.length ? 1 : 0;
}

/** `wf ask example <template>`: an example spec, with stand-in pictures written in a project so it builds as printed. */
export function example([name], log) {
  if (!TEMPLATES[name]) {
    log(name ? `No template ${name}; npx wf ask templates lists them.` : USAGE);
    return 2;
  }
  let text = readFileSync(join(EXAMPLES, `${name}.json`), "utf8").trimEnd();
  // In a project, each picture the example names is a stand-in the kit writes under .cache/view, so the example builds as printed.
  let root = null;
  try {
    root = projectRoot();
  } catch {
    // Outside a project the example is printed as it is.
  }
  const images = [...new Set([...text.matchAll(/"image":\s*"([^"]+)"/g)].map((m) => m[1]))];
  if (root && images.length) {
    mkdirSync(join(root, EXAMPLE_PICTURES), { recursive: true });
    images.forEach((image, i) => {
      const file = `${EXAMPLE_PICTURES}/${image.split("/").pop()}`;
      if (!existsSync(join(root, file))) writeFileSync(join(root, file), placeholderPng(image, i));
      text = text.replaceAll(`"${image}"`, `"${file}"`);
    });
  }
  log(text);
  return 0;
}

/** `wf ask fields <part>`: one template's, question type's, or block's fields. */
export function fields([part], log) {
  const lines = part ? fieldsOf(part) : null;
  if (!lines) {
    const parts = fieldParts();
    log(`Usage: wf ask fields <part>, one of\n  templates: ${parts.templates.join(", ")}\n  question types: ${parts.types.join(", ")}\n  blocks: ${parts.blocks.join(", ")}`);
    return part ? 2 : 0;
  }
  for (const line of lines) log(line);
  return 0;
}

/** `wf ask page`: build it, start the shared server, and say where it is. */
export async function page(c, args, log) {
  // The spec is the one argument that is not a flag, wherever --local or --replace sits.
  const from = args.find((a) => a === "-" || !a.startsWith("--"));
  if (!from) throw new Error("wf ask page takes a spec: a JSON file, or - for one on stdin");
  const raw = JSON.parse(from === "-" ? readFileSync(0, "utf8") : readFileSync(from, "utf8"));
  if (args.includes("--local") && raw && typeof raw === "object" && !Array.isArray(raw)) raw.local = true;
  if (c.custom.problems.length && !TEMPLATES[raw?.template ?? "decision"]) throw new Error(`the project's templates are not right:\n- ${c.custom.problems.join("\n- ")}`);
  if (args.includes("--check")) {
    const parts = projectParts(c.root);
    for (const problem of parts.problems) log(problem);
    const { spec, advice } = checkPage(c.root, raw, c.custom.templates, { config: c.config, parts: parts.parts, source: sourcesFor(c.root, c.config) });
    log(`${spec.id}: the spec is right, ${spec.questions.length} ${spec.questions.length === 1 ? "question" : "questions"} (${spec.template}). Nothing was built.`);
    for (const line of advice) log(`${line}.`);
    return 0;
  }
  // A team server takes the page, unless it stays here (--local, or the spec's local); its token is checked before anything is built.
  // A local that is not true is the spec's own problem, which the build says.
  const team = raw?.local != null ? null : teamOf(c, raw);
  const who = asker(c.root);
  // Another session's page that is not yet answered is never replaced without --replace.
  const before = readSpec(c.view, raw?.id);
  if (before && !args.includes("--replace") && before.asker?.session && who.session && before.asker.session !== who.session && askState(c.view, before.id, before).state !== "answered") {
    throw new Error(`another session (${before.asker.session}) is still waiting on the ask page ${before.id}; give this one another id, or pass --replace`);
  }
  // A page published before and kept here now stays on the team server, where others may answer it; this machine no longer reads it.
  if (raw?.local === true && before && !before.local && c.config.teamServer?.url) log(`${raw.id}: built here only. Its copy on the team server stays, and answers sent there are not read here; archive it in the team's inbox, or build it again without --local.`);
  const key = register(c.root);
  const parts = projectParts(c.root);
  for (const problem of parts.problems) log(problem);
  // What the spec checks read: the config (for ask.off), the project's parts, and the named sources.
  const ctx = { config: c.config, parts: parts.parts, source: sourcesFor(c.root, c.config) };
  const { page: file, spec, kept, advice } = buildPage(c.root, c.view, raw, c.kinds, c.custom.templates, { asker: who, key, ctx });
  log(`${relative(c.root, file)}: ${spec.questions.length} ${spec.questions.length === 1 ? "question" : "questions"} (${spec.template})${kept ? ", with the answers sent before" : ""}`);
  // Advice on grouping and pictures: the page is built; change the spec and build it again if it helps.
  for (const line of advice) log(`${line}.`);
  if (team) {
    // With a team server, the page is answered there alone, so its answers have one writer: no local address.
    log(`Team: ${await teamClient(c).publishPage(team, c.view, spec, { kinds: c.kinds, config: c.config, name: c.config.project?.name || team.project, root: c.root })}`);
    log(spec.questions.length ? `Next: npx wf ask open ${spec.id}, then npx wf ask wait ${spec.id} in the background.` : `Next: npx wf ask open ${spec.id}, then update it with npx wf ask live ${spec.id} --step "…" --progress 1/3.`);
    return 0;
  }
  await startHub(c.root, { register: false });
  log(`Open: ${viewAddress(c.root, file)}`);
  log(`Every ask, from every session: http://127.0.0.1:${VIEW_PORT}/`);
  // A status page with no questions takes updates, never a wait.
  log(spec.questions.length ? `Next: npx wf ask open ${spec.id}, then npx wf ask wait ${spec.id} in the background.` : `Next: npx wf ask open ${spec.id}, then update it with npx wf ask live ${spec.id} --step "…" --progress 1/3.`);
  return 0;
}

/** `wf ask open <id>`: open the page where the person looks, by ask.open and the harness. */
export function open(c, [id], log) {
  const spec = specOrFail(c.view, id);
  const team = teamOf(c, spec);
  const url = team ? teamClient(c).pageAddress(team, id) : viewAddress(c.root, join(askDir(c.view, id), "index.html"));
  const { lines } = openPage(url, c.config.ask.open);
  for (const line of lines) log(line);
  return 0;
}

/** `wf ask model-check <id> | --chunk <chunk>`: whether the migrations build each approved data model; 1 when one does not. */
export function checkModels(c, args, log) {
  const chunk = flag(args, "--chunk");
  const id = chunk ? null : args[0];
  if (!chunk && !id) { log(USAGE); return 2; }
  const { ok, lines } = modelCheck(c.root, c.view, id, chunk ?? null);
  for (const line of lines) log(line);
  return ok ? 0 : 1;
}
