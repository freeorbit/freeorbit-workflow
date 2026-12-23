// `wf ask page`, `templates`, `example`, and `fields`: a spec checked, its templates expanded, and its page built with its pictures.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { runAsk } from "../lib/command.mjs";
import { EXAMPLE_PICTURES, EXAMPLES } from "../lib/command/build.mjs";
import { projectTemplates } from "../lib/command/context.mjs";
import { BLOCK_FIELDS, fieldsOf, TYPE_FIELDS } from "../lib/fields.mjs";
import { placeholderPng } from "../lib/placeholder.mjs";
import { BLOCK_KINDS } from "../lib/blocks.mjs";
import { buildPage, checkPage, imageSize, pictureFile } from "../lib/page.mjs";
import { answersPath } from "../lib/life/store.mjs";
import { QUESTION_FIELDS } from "../lib/fieldnames.mjs";
import { TYPES } from "../lib/questions.mjs";
import { normalize } from "../lib/spec.mjs";
import { checkTemplate, TEMPLATES } from "../lib/templates.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { answerSteps, example, PNG, PNG2, project } from "./fixtures/ask.mjs";

test("every template has an example, and every example is a whole spec", () => {
  assert.deepEqual(readdirSync(EXAMPLES).map((f) => f.replace(/\.json$/, "")).sort(), Object.keys(TEMPLATES).sort());
  for (const name of Object.keys(TEMPLATES)) {
    const raw = example(name);
    assert.equal(raw.template, name);
    const { spec, problems } = normalize(raw);
    assert.deepEqual(problems, [], name);
    assert.ok(spec.questions.length > 0 || TEMPLATES[name].optional, name);
    assert.equal(spec.layout, TEMPLATES[name].layout);
  }
});

test("a spec names what is wrong with it", () => {
  const bad = (raw) => normalize(raw).problems.join("\n");
  assert.match(bad({ id: "Bad Id", title: "t", questions: [{ id: "a", text: "x" }] }), /lowercase letters/);
  assert.match(bad({ id: "a", title: "t", template: "nope" }), /template is one of/);
  assert.match(bad({ id: "a", title: "t", questions: [{ id: "q", text: "x", options: ["a", "b"], recommended: "c" }] }), /recommended names its options/);
  assert.match(bad({ id: "a", title: "t", questions: [{ id: "q", text: "x", type: "one", options: ["a"] }] }), /at least two options/);
  assert.match(bad({ id: "a", title: "t", questions: [{ id: "q", text: "x" }, { id: "q", text: "y" }] }), /question ids repeat: q/);
  assert.match(bad({ id: "a", title: "t", template: "batch", questions: [{ id: "q", text: "x" }] }), /names the role/);
  assert.match(bad({ id: "a", title: "t", template: "compare", pairs: [{ left: { image: "a.png" } }] }), /compare is two pictures/);
  assert.match(bad({ id: "a", title: "t", questions: [{ id: "q", text: "x", record: "app" }] }), /only a one or many question records/);
});

test("a choice recommends one and says why, or says why it cannot", () => {
  const problems = (raw) => normalize({ id: "a", title: "t", ...raw }).problems;
  const q = (more) => ({ questions: [{ id: "q", text: "x", options: [{ id: "a", why: "what a means" }, { id: "b", why: "what b means" }], ...more }] });
  assert.match(problems({ questions: [{ id: "q", text: "x", options: ["a", { id: "b", why: "w" }], recommended: "b", why: "w" }] }).join(), /q: every option says what it means, in why; a does not/);
  assert.match(problems(q({})).join(), /q: a recommendation: name the option in recommended, or say in noPick/);
  assert.match(problems(q({ recommended: "a" })).join(), /q: a recommendation says why/);
  assert.deepEqual(problems(q({ recommended: "a", why: "because" })), []);
  assert.deepEqual(problems(q({ noPick: "a product call with no data yet" })), []);
  assert.match(problems(q({ noPick: "none", recommended: "a" })).join(), /noPick says there is no recommendation/);
  assert.deepEqual(problems({ questions: [{ id: "q", text: "x" }] }), [], "a text question asks for a fact");
  assert.match(problems({ template: "rank", items: ["a", "b"] }).join(), /a suggested order says why/);
  assert.match(problems({ template: "triage", items: [{ id: "Q-001", text: "x" }] }).join(), /Q-001: a recommendation/);
  assert.deepEqual(problems({ template: "frame-review", frames: [{ image: "a.png" }] }), [], "a review's verdicts are the person's own");
});

test("templates expand into plain questions", () => {
  const { spec: plan } = normalize(example("plan"));
  assert.deepEqual(plan.questions.map((q) => q.id), ["step-1", "step-2", "step-3", "plan"]);
  const { spec: rows } = normalize(example("testdata"));
  assert.deepEqual(rows.questions.map((q) => `${q.id} ${q.table} ${q.cells.length}`), ["R-ACC.R-ACC-01 Account names 3", "R-ACC.R-ACC-02 Account names 3"]);
  const { spec: rank } = normalize(example("rank"));
  assert.equal(rank.questions[0].type, "rank");
  const { spec: pairs } = normalize(example("compare"));
  assert.equal(pairs.questions[0].compare.length, 2);
  assert.equal(pairs.questions[0].pins, true);
});

test("the steps say which options sit in one row, and which three or more questions share", () => {
  const S = answerSteps();
  // A plan's verdicts describe nothing, so each question's options are one row.
  const { spec: plan } = normalize(example("plan"));
  assert.equal(S.sharedOptions(plan.questions), null, "the plan's last question has its own options");
  assert.ok(plan.questions.every((q) => S.optionsInRow(q, null)));
  // A decision's options each say what they mean, so they stay stacked.
  const { spec: decision } = normalize(example("decision"));
  assert.equal(S.optionsInRow(decision.questions[0], null), false);
  // Three or more questions with the same described options: described once, then one row each.
  const raw = example("triage");
  assert.equal(S.sharedOptions(normalize(raw).spec.questions), null, "two questions describe their own");
  raw.items.push({ ...raw.items[1], id: "Q-040" });
  const { spec: triage } = normalize(raw);
  const shared = S.sharedOptions(triage.questions);
  assert.deepEqual(shared.map((o) => o.id), ["answer", "defer", "drop"]);
  assert.equal(S.optionsInRow(triage.questions[0], shared), true);
  // "Something else" brings its own description, so the options stay stacked.
  assert.equal(S.optionsInRow({ ...plan.questions[0], other: true }, null), false);
});

test("a field the kit does not know stops the build, with the nearest name", () => {
  const raw = example("decision");
  raw.intro2 = "x";
  raw.questions[0].typ = "one";
  raw.questions[0].options[0].preveiw = "x";
  raw.questions[0].pictures[0].caption = "x";
  const { problems } = normalize(raw);
  assert.deepEqual(problems.filter((p) => p.includes("no field")), [
    "the spec: no field intro2; did you mean intro?",
    "questions 1 (layout): no field typ; did you mean type?",
    "questions 1 (layout) option 1: no field preveiw; did you mean preview?",
    "questions 1 (layout) picture 1: no field caption",
  ]);
  const triage = example("triage");
  triage.items[0].contxt = "x";
  assert.match(normalize(triage).problems.join("\n"), /items 1 \(Q-031\): no field contxt; did you mean context\?/);
  const rows = example("testdata");
  rows.tables[0].rows[0].recomended = "ok";
  assert.match(normalize(rows).problems.join("\n"), /tables 1 \(R-ACC\) row 1: no field recomended; did you mean recommended\?/);
  // Every example, block example, and answer example carries only fields the kit knows.
  for (const dir of ["examples", "blocks", "answers"]) {
    for (const file of readdirSync(join(EXAMPLES, "..", dir)).filter((f) => f.endsWith(".json"))) {
      const each = JSON.parse(readFileSync(join(EXAMPLES, "..", dir, file), "utf8"));
      if (!each.title) continue;
      assert.deepEqual((normalize(each, {}, { parts: { "release-checks": [] } }).problems ?? []).filter((p) => p.includes("no field")), [], file);
    }
  }
});

test("the agent's side: every example builds as printed, fields lists a part, and --check builds nothing", async () => {
  // A stand-in picture is a real PNG of the size its name asks for.
  assert.deepEqual(imageSize(placeholderPng("accounts-wide.png")), [960, 600]);
  assert.deepEqual(imageSize(placeholderPng("accounts-narrow.png", 1)), [390, 700]);
  const root = mkdtempSync(join(tmpdir(), "wf-ask-agent-"));
  spawnSync("git", ["init", "-q", root]);
  mkdirSync(join(root, ".workflow"), { recursive: true });
  writeFileSync(join(root, ".workflow/config.json"), "{}");
  const cwd = process.cwd();
  const before = { no: process.env.WF_ASK_NO_SERVER, state: process.env.WF_STATE_DIR };
  process.chdir(root);
  process.env.WF_ASK_NO_SERVER = "1";
  process.env.WF_STATE_DIR = join(root, ".state");
  try {
    for (const name of Object.keys(TEMPLATES)) {
      const out = [];
      assert.equal(await runAsk(["example", name], (line) => out.push(line)), 0);
      const raw = JSON.parse(out.join("\n"));
      // Printed in a project, the example names pictures the kit wrote, so it checks and builds as it is.
      const { spec } = checkPage(root, raw);
      assert.equal(spec.template, name);
      for (const image of out.join("\n").matchAll(/"image":\s*"([^"]+)"/g)) assert.ok(image[1].startsWith(`${EXAMPLE_PICTURES}/`) && existsSync(join(root, image[1])), image[1]);
    }
    // --check says the spec is right and writes no page; with a field it does not know, it fails like a build.
    const spec = join(root, "plan.json");
    writeFileSync(spec, JSON.stringify(example("plan")));
    const said = [];
    assert.equal(await runAsk(["page", spec, "--check"], (line) => said.push(line)), 0);
    assert.match(said.join("\n"), /chunk-14-plan: the spec is right, 4 questions \(plan\)\. Nothing was built\./);
    assert.equal(existsSync(join(root, ".cache/view/ask/chunk-14-plan")), false);
    writeFileSync(spec, JSON.stringify({ ...example("plan"), stepz: [] }));
    await assert.rejects(() => runAsk(["page", spec, "--check"], () => {}), /no field stepz; did you mean steps\?/);
  } finally {
    process.chdir(cwd);
    for (const [key, value] of [["WF_ASK_NO_SERVER", before.no], ["WF_STATE_DIR", before.state]]) { if (value == null) delete process.env[key]; else process.env[key] = value; }
    rmSync(root, { recursive: true, force: true });
  }
  // fields knows every template, question type, and block, and names only fields the check takes.
  for (const part of [...Object.keys(TEMPLATES), ...TYPES, ...BLOCK_KINDS]) assert.ok(fieldsOf(part)?.length, part);
  assert.match(fieldsOf("settings").join("\n"), /normal \(the default\), recommended of value, why, and from/, "a template of one question type gives the type's fields too");
  assert.equal(fieldsOf("nope"), null);
  assert.deepEqual(Object.keys(TYPE_FIELDS).sort(), [...TYPES].sort());
  assert.deepEqual(Object.keys(BLOCK_FIELDS).sort(), [...BLOCK_KINDS].sort());
  for (const t of Object.values(TYPE_FIELDS)) for (const f of t.fields) assert.ok(QUESTION_FIELDS.includes(f), f);
  assert.match(fieldsOf("triage").join("\n"), /Each of items: id, text, context, needs, role, chunk, recommended, why, noPick/);
  // Every block in the kit's examples carries only the fields its line lists.
  for (const dir of ["examples", "blocks", "answers"]) {
    for (const file of readdirSync(join(EXAMPLES, "..", dir)).filter((f) => f.endsWith(".json"))) {
      const data = JSON.parse(readFileSync(join(EXAMPLES, "..", dir, file), "utf8"));
      const blocks = Array.isArray(data) ? data : [...(data.blocks ?? []), ...(data.sections ?? []).flatMap((sec) => sec.blocks ?? [])];
      for (const block of blocks) for (const key of Object.keys(block)) assert.ok(["type", "title", "note", ...(BLOCK_FIELDS[block.type] ?? [])].includes(key), `${file}: ${block.type}.${key}`);
    }
  }
});

test("a page copies its pictures, hashes them, and keeps answers to the same page", () => {
  const raw = example("frame-review");
  const { root, view } = project(raw);
  const { page, spec } = buildPage(root, view, raw, KIT_KINDS);
  const html = readFileSync(page, "utf8");
  assert.match(html, /<meta name="wf-token" content="__WF_ASK_TOKEN__">/);
  assert.doesNotMatch(html.split('id="ask-data">')[1].split("</script>")[0], /</, "the data has no raw <");
  assert.ok(existsSync(join(dirname(page), "p/1.png")));
  assert.equal(spec.questions[0].pictures[0].src, "p/1.png");
  // The same spec with a new picture is a new page.
  writeFileSync(join(root, raw.frames[0].image), PNG2);
  const again = buildPage(root, view, raw, KIT_KINDS);
  assert.notEqual(again.spec.hash, spec.hash);
  mkdirSync(dirname(answersPath(view, raw.id)), { recursive: true });
  writeFileSync(answersPath(view, raw.id), JSON.stringify({ id: raw.id, hash: again.spec.hash, answers: { "accounts-wide": { choice: "ok" } } }));
  assert.equal(buildPage(root, view, raw, KIT_KINDS).kept, true);
});

test("a picture is a file in the project, reached through no link", () => {
  const { root } = project();
  writeFileSync(join(root, "a.png"), PNG);
  symlinkSync(join(root, "a.png"), join(root, "b.png"));
  assert.ok(pictureFile(root, "a.png"));
  assert.throws(() => pictureFile(root, "../x.png"), /outside the project/);
  assert.throws(() => pictureFile(root, "b.png"), /is a link/);
  assert.throws(() => pictureFile(root, "a.txt"), /not a picture/);
  assert.throws(() => pictureFile(root, "c.png"), /does not exist/);
});

test("a run's details problems name the run", () => {
  const raw = example("launch");
  raw.runs[1].details = [{ type: "questions" }];
  assert.match(normalize(raw).problems.join("\n"), /runs 2 details block 1: a run's details holds no questions/);
});

test("a project template is data that expands into questions, checked like the kit's", () => {
  const dir = join(EXAMPLES, "../project-template");
  const raw = JSON.parse(readFileSync(join(dir, "dependency-review.json"), "utf8"));
  const { template, problems } = checkTemplate(raw);
  assert.equal(problems, undefined);
  const spec = JSON.parse(readFileSync(join(dir, "dependency-review.spec.json"), "utf8"));
  const out = normalize(spec, { [template.name]: template });
  assert.deepEqual(out.problems, []);
  assert.deepEqual(out.spec.questions.map((q) => `${q.id} ${q.group} ${q.text} ${q.recommended}`), ["vite Build vite: 5.4 → 6.0 update", "date-fns App date-fns: 3.6 → 4.1 keep", "left-pad App left-pad: 1.3 → 1.3.1 replace"]);
  assert.match(normalize({ ...spec, packages: [{ id: "x", label: "x" }] }, { [template.name]: template }).problems.join(), /x: a recommendation/, "advised holds it to the asking rules");
  assert.match(checkTemplate({ ...raw, name: "decision" }).problems.join(), /a kit template/);
  assert.match(checkTemplate({ ...raw, script: "alert(1)" }).problems.join(), /unknown fields script; a template is data only/);
  assert.match(checkTemplate({ ...raw, layout: "table" }).problems.join(), /lists its columns/);
  assert.match(normalize({ id: "a", title: "t", template: "nope" }).problems.join(), /template is one of decision/);
});

test("a project's templates are read from .workflow/ask-templates, and a bad one is named", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-tpl-"));
  mkdirSync(join(root, ".workflow/ask-templates"), { recursive: true });
  writeFileSync(join(root, ".workflow/ask-templates/deps.json"), readFileSync(join(EXAMPLES, "../project-template/dependency-review.json")));
  writeFileSync(join(root, ".workflow/ask-templates/bad.json"), "{ nope");
  const { templates, problems } = projectTemplates(root);
  assert.deepEqual(Object.keys(templates), ["dependency-review"]);
  assert.match(problems.join(), /bad\.json: not JSON/);
});

test("a picture's size is read from its header, so the page keeps its space", () => {
  assert.deepEqual(imageSize(PNG), [1, 1]);
  const gif = Buffer.from("R0lGODlhAwACAIAAAP///wAAACH5BAEAAAAALAAAAAADAAIAAAICjAsAOw==", "base64");
  assert.deepEqual(imageSize(gif), [3, 2]);
  assert.equal(imageSize(Buffer.from("not a picture")), null);
});

// WCAG contrast of two "H S% L%" triples.

test("wording is held short, unless the question asks for more detail", () => {
  const long = "word ".repeat(60).trim();
  const problems = (more) => normalize({ id: "a", title: "t", questions: [{ id: "q", text: "x", options: [{ id: "a", label: "A", why: long }, { id: "b", label: "B", why: "short" }], recommended: "a", why: "short", ...more }] }).problems.join("\n");
  assert.match(problems({}), /q: option a's why is 299 characters, over 160; say it shorter, or set explain: true/);
  assert.equal(problems({ explain: true }), "");
  assert.match(normalize({ id: "a", title: "t", questions: [{ id: "q", text: long, type: "text" }] }).problems.join(), /q: the question is 299 characters, over 160/);
  assert.match(normalize({ id: "a", title: "t", questions: [{ id: "q", text: "x", options: [{ id: "a", label: long, why: "w" }, { id: "b", label: "B", why: "w" }], recommended: "a", why: "w", explain: true }] }).problems.join(), /label is 299 characters, over 60/, "explain never lengthens a label");
});
