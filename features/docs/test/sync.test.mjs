import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { docProblems, fill, fromDisk, kitDocs, parts, placeOf, planDocs, render, slots, syncDocs, withoutRoles } from "../lib/sync/sync.mjs";
import { indexProblems, logRows, SUMMARIES, table, withIndex } from "../lib/sync/index.mjs";

const KIT = "# Steps\n\nGeneric.\n\n<!-- wf:local extra -->\n\n## End\n\n<!-- wf:local empty -->\n\nDone.\n";

test("a doc renders with the project's part in its slot, and an empty pair where it has none", () => {
  const out = render("steps", KIT, new Map([["extra", "Project part."]]));
  assert.deepEqual(slots(KIT), ["extra", "empty"]);
  assert.match(out, /^<!-- From the freeorbit-workflow kit's docs\/workflow\/steps\.md\./);
  assert.match(out, /<!-- wf:local extra -->\nProject part\.\n<!-- \/wf:local extra -->/);
  assert.match(out, /<!-- wf:local empty -->\n<!-- \/wf:local empty -->/);
  assert.deepEqual(parts(out), new Map([["extra", "Project part."], ["empty", ""]]));
});

test("an older opening line with a note after the name is still read as the part", () => {
  assert.deepEqual(parts("<!-- wf:local x: docs/workflow/local/s/x.md -->\nKept.\n<!-- /wf:local x -->\n"), new Map([["x", "Kept."]]));
});

/** A project with one synced doc, and a kit docs folder holding the doc above. */
function fixture() {
  const base = mkdtempSync(join(tmpdir(), "wf-docs-"));
  const kit = join(base, "kit");
  mkdirSync(join(kit, "workflow"), { recursive: true });
  writeFileSync(join(kit, "workflow", "steps.md"), KIT);
  const root = join(base, "project");
  mkdirSync(join(root, "docs/workflow"), { recursive: true });
  return { root, kit, config: merge(DEFAULTS, { docs: { synced: ["steps"] } }) };
}

test("sync keeps a part edited in place, and check fails an edit outside the parts", () => {
  const { root, kit, config } = fixture();
  const file = join(root, "docs/workflow/steps.md");
  const read = (p) => readFileSync(join(root, p), "utf8");
  syncDocs(root, config, kit);
  writeFileSync(file, read("docs/workflow/steps.md").replace("<!-- wf:local extra -->\n", "<!-- wf:local extra -->\nOurs.\n"));
  assert.deepEqual(docProblems(config, fromDisk(root), kit), []);
  assert.deepEqual(syncDocs(root, config, kit), []);
  assert.match(read("docs/workflow/steps.md"), /<!-- wf:local extra -->\nOurs\.\n/);
  writeFileSync(file, read("docs/workflow/steps.md").replace("Generic.", "Changed here."));
  assert.deepEqual(docProblems(config, fromDisk(root), kit), [
    "docs/workflow/steps.md: differs from the kit outside its wf:local parts; change the kit, or run wf docs sync",
  ]);
});

test("a synced doc checked out with Windows line endings is in step, and sync leaves it alone", () => {
  const { root, kit, config } = fixture();
  syncDocs(root, config, kit);
  const file = join(root, "docs/workflow/steps.md");
  writeFileSync(file, readFileSync(file, "utf8").replace(/\n/g, "\r\n"));
  assert.deepEqual(docProblems(config, fromDisk(root), kit), []);
  assert.deepEqual(syncDocs(root, config, kit), []);
});

test("a part whose slot the kit dropped stops sync, so its text is not lost", () => {
  const { root, kit, config } = fixture();
  writeFileSync(join(root, "docs/workflow/steps.md"), "<!-- wf:local gone -->\nKeep me.\n<!-- /wf:local gone -->\n");
  assert.deepEqual(planDocs(config, fromDisk(root), kit).orphans, ["docs/workflow/steps.md: a part for gone, which the kit doc no longer has"]);
  assert.throws(() => syncDocs(root, config, kit), /a part for gone/);
});

test("a hand-written root file is kept in docs/archive before sync replaces it, once; one sync wrote is not", () => {
  const { root, kit } = fixture();
  mkdirSync(join(kit, "root"), { recursive: true });
  writeFileSync(join(kit, "root", "AGENTS.md"), "# Rules\n\n<!-- wf:local notes -->\n");
  const config = merge(DEFAULTS, { docs: { synced: ["steps", "root/AGENTS"] } });
  const read = (p) => readFileSync(join(root, p), "utf8");
  writeFileSync(join(root, "AGENTS.md"), "# Our own rules\n\nNever push to main.\n");
  const changed = syncDocs(root, config, kit, { date: "2026-12-08" });
  assert.ok(changed.includes("docs/archive/agent-rules-2026-12-08/AGENTS.md"));
  assert.equal(read("docs/archive/agent-rules-2026-12-08/AGENTS.md"), "# Our own rules\n\nNever push to main.\n");
  assert.match(read("AGENTS.md"), /<!-- wf:local notes -->/);
  // Synced now, with a part edited in: never backed up again.
  writeFileSync(join(root, "AGENTS.md"), read("AGENTS.md").replace("<!-- wf:local notes -->\n", "<!-- wf:local notes -->\nNever push to main.\n"));
  assert.deepEqual(syncDocs(root, config, kit, { date: "2026-12-09" }), []);
  // The same hand-written text again keeps one copy; a different one the same day takes -2.
  writeFileSync(join(root, "AGENTS.md"), "# Our own rules\n\nNever push to main.\n");
  assert.ok(!syncDocs(root, config, kit, { date: "2026-12-08" }).some((p) => p.startsWith("docs/archive")));
  writeFileSync(join(root, "AGENTS.md"), "# Other rules\n");
  assert.ok(syncDocs(root, config, kit, { date: "2026-12-08" }).includes("docs/archive/agent-rules-2026-12-08/AGENTS-2.md"));
});

test("a hand-written root file git ignores is kept in .cache, never in a folder that is committed", () => {
  const { root, kit } = fixture();
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(kit, "root"), { recursive: true });
  writeFileSync(join(kit, "root", "CLAUDE.md"), "@AGENTS.md\n");
  writeFileSync(join(root, ".gitignore"), "CLAUDE.md\n");
  writeFileSync(join(root, "CLAUDE.md"), "My own notes.\n");
  const config = merge(DEFAULTS, { docs: { synced: ["steps", "root/CLAUDE"] } });
  const changed = syncDocs(root, config, kit, { date: "2026-12-08" });
  assert.ok(changed.includes(".cache/agent-rules-2026-12-08/CLAUDE.md"));
  assert.ok(!changed.some((p) => p.startsWith("docs/archive")));
});

test("the kit ships its workflow docs", () => {
  assert.ok(kitDocs().includes("four-steps"));
});

test("a synced doc not yet written, and a synced name the kit lacks, are listed together", () => {
  const { root, kit } = fixture();
  const config = merge(DEFAULTS, { docs: { synced: ["steps", "nope"] } });
  assert.deepEqual(docProblems(config, fromDisk(root), kit), [
    ".workflow/config.json: docs.synced names nope, which the kit does not ship",
    ".gitattributes: its wf:union block is missing or out of date, run wf docs sync",
    "docs/workflow/steps.md: missing, run wf docs sync",
    "docs/workflow/config.md: missing, run wf docs sync",
    ".workflow/config.schema.json: missing, run wf docs sync",
  ]);
  assert.throws(() => syncDocs(root, config, kit), /names nope/);
});

test("a root doc lands at the project's root, with config values and the Who decides block filled", () => {
  const { root, kit } = fixture();
  mkdirSync(join(kit, "root"));
  writeFileSync(join(kit, "root", "AGENTS.md"), "# {{project}}\n\n<!-- wf:roles -->\nold\n<!-- /wf:roles -->\n\nData from `{{testdata.dir}}`.\n<!-- wf:local notes -->\n");
  const config = merge(DEFAULTS, { project: "Demo", team: "solo", people: [{ name: "Ana", roles: ["owner"] }], docs: { synced: ["root/AGENTS"] } });
  assert.equal(placeOf(config, "root/AGENTS", kit).file, "AGENTS.md");
  writeFileSync(join(root, "AGENTS.md"), "<!-- wf:local notes -->\nOur note.\n<!-- /wf:local notes -->\n");
  syncDocs(root, config, kit);
  const text = readFileSync(join(root, "AGENTS.md"), "utf8");
  assert.match(text, /^<!-- From the freeorbit-workflow kit's docs\/root\/AGENTS\.md\./);
  assert.match(text, /# Demo\n/);
  assert.match(text, /<!-- wf:roles -->\n## Who decides\n\nSolo: Ana holds every role/);
  assert.ok(!text.includes("\nold\n"));
  assert.match(text, /Data from `tools\/testdata`\./);
  assert.match(text, /<!-- wf:local notes -->\nOur note\.\n<!-- \/wf:local notes -->/);
  assert.deepEqual(docProblems(config, fromDisk(root), kit), []);
  assert.throws(() => fill("{{nope.key}}", config), /names \{\{nope\.key\}\}/);
});

test("the index's kit tables are written from the synced docs and the logs that exist, and checked", () => {
  const config = merge(DEFAULTS, {
    areas: [{ id: "app", prefix: "APP", docs: "docs/app" }],
    docs: { words: { Journey: "One user's path." } },
  });
  const files = {
    "docs/README.md": "# Docs\n\n<!-- wf:index words -->\n<!-- /wf:index words -->\n\n<!-- wf:index workflow -->\n<!-- /wf:index workflow -->\n\n<!-- wf:index logs -->\n<!-- /wf:index logs -->\n",
    "docs/workflow/four-steps.md": "x",
    "docs/log/build-order.md": "x",
    "docs/log/build-order/app.md": "x",
    "docs/log/decisions/app.md": "x",
    "docs/log/decisions/workflow.md": "x",
  };
  const read = (file) => files[file] ?? null;
  const places = kitDocs().map((name) => placeOf(config, name));
  const text = withIndex(files["docs/README.md"], config, read, places);
  assert.match(text, /\| Journey \| One user's path\. \|/);
  assert.match(text, /\| \[workflow\/four-steps\.md\]\(workflow\/four-steps\.md\) \| The four steps/);
  assert.ok(!text.includes("asking.md"));
  assert.match(text, /\| \[log\/build-order\/app\.md\]\(log\/build-order\/app\.md\) \| The app area's chunk notes: what a chunk row holds that its row has no room for\./);
  assert.match(text, /`D-APP-`/);
  assert.match(text, /`D-WF-`/);
  assert.ok(!text.includes("troubleshooting"));
  assert.deepEqual(indexProblems(config, read, places).length, 3);
  files["docs/README.md"] = text;
  assert.deepEqual(indexProblems(config, read, places), []);
  files["docs/README.md"] = text + "\n<!-- wf:index nope -->\n<!-- /wf:index nope -->\n";
  assert.match(indexProblems(config, read, places)[0], /no kit table is called nope/);
});

test("every kit doc has a summary for the index", () => {
  for (const name of kitDocs()) assert.ok(name in SUMMARIES, `${name} has no summary in features/docs/lib/sync/index.mjs`);
});

test("a config value must be a set, one-line string under a plain key", () => {
  const config = merge(DEFAULTS, { project: "Demo", docs: { words: {} } });
  assert.equal(fill("{{project}} and {{docs.workflow}}", config), "Demo and docs/workflow");
  assert.throws(() => fill("{{2fa}}", config), /not a config key/);
  assert.throws(() => fill("{{ project }}", config), /not a config key/);
  assert.throws(() => fill("{{project}}", merge(DEFAULTS, { project: "Demo\n<!-- wf:local x -->" })), /holds a line break/);
});

test("a kit doc whose value is unset, and a missing root doc, are listed and stop sync", () => {
  const { root, kit } = fixture();
  mkdirSync(join(kit, "root"));
  writeFileSync(join(kit, "root", "AGENTS.md"), "# {{project}}\n");
  const config = merge(DEFAULTS, { docs: { synced: ["root/AGENTS", "root/NOPE"] } });
  const { unknown } = planDocs(config, fromDisk(root), kit);
  assert.deepEqual(unknown, [
    "docs/root/AGENTS.md: the kit doc names {{project}}, which the config does not set",
    ".workflow/config.json: docs.synced names root/NOPE, which the kit does not ship",
  ]);
  assert.throws(() => syncDocs(root, config, kit), /does not set/);
});

test("the roles block is cut to its start marker, and one with no end is refused", () => {
  assert.equal(withoutRoles("a\n<!-- wf:roles -->\nold\n<!-- /wf:roles -->\nb"), "a\n<!-- wf:roles -->\nb");
  assert.equal(withoutRoles("plain"), "plain");
  assert.throws(() => withoutRoles("<!-- wf:roles -->\nold"), /no <!-- \/wf:roles -->/);
});

test("the logs table lists each kit log that exists, and words are escaped", () => {
  const config = merge(DEFAULTS, { areas: [], docs: { words: { "A | B": "one\ntwo" } } });
  const has = (file) => [config.logs.e2eRuns, config.logs.questionsResolved, config.buildOrder.done, `${config.logs.decisions}/stack.md`].includes(file);
  const rows = logRows(config, has).map(([file]) => file);
  assert.deepEqual(rows, [config.logs.questionsResolved, config.buildOrder.done, config.logs.e2eRuns, `${config.logs.decisions}/stack.md`]);
  assert.match(logRows(config, has).at(-1)[1], /in `log\/decisions-closed\/`/);
  // A feedback log kept out of git is on one computer, so no index names it.
  const kept = (feedback) => logRows(merge(config, { logs: { feedback } }), (file) => file === feedback).map(([file]) => file);
  assert.deepEqual([kept("docs/log/feedback.md"), kept(".cache/board/feedback.md")], [["docs/log/feedback.md"], []]);
  assert.ok(table("words", config, () => null, []).includes("| A \\| B | one two |"));
});

test("an unclosed or misnamed index block is a problem", () => {
  const config = merge(DEFAULTS, {});
  const read = (file) => (file === config.docs.index ? "<!-- wf:index logs -->\nno end\n<!-- wf:index Logs -->\n<!-- /wf:index Logs -->\n" : null);
  assert.match(indexProblems(config, read, [])[0], /no matching end, or its name is not lowercase/);
});

test("a project's own performance rules move with their slot from code-standards to performance-standards", () => {
  const config = merge(DEFAULTS, {});
  const own = "- **PERF-OURS.** Our own rule.";
  const old = `# Code standards\n\n<!-- wf:local performance -->\n${own}\n<!-- /wf:local performance -->\n`;
  const read = (file) => (file === "docs/workflow/code-standards.md" ? old : null);
  const { docs, orphans } = planDocs(config, read);
  assert.deepEqual(orphans, [], "a moved part is not an orphan");
  assert.match(docs.get("docs/workflow/performance-standards.md"), new RegExp(`<!-- wf:local performance -->\\n${own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n<!-- /wf:local performance -->`));
  assert.doesNotMatch(docs.get("docs/workflow/code-standards.md"), /PERF-OURS/, "and the old copy loses it");
  // A project that syncs only code-standards keeps the part flagged, so it is not lost.
  const only = merge(DEFAULTS, { docs: { synced: ["code-standards"] } });
  assert.match(planDocs(only, read).orphans.join(), /a part for performance/);
});

/** The fixture with a kit doc that holds the database's conventions, two engines, and one language. */
function withParts() {
  const at = fixture();
  writeFileSync(join(at.kit, "workflow", "data.md"), "# Data\n\n## The database's own\n\n<!-- wf:engines -->\n\n## This project's\n\n<!-- wf:local data -->\n");
  mkdirSync(join(at.kit, "data-engines"));
  writeFileSync(join(at.kit, "data-engines", "pg.md"), "### Pg\n\n- **PG-KEY.** Keys are identities.\n");
  writeFileSync(join(at.kit, "data-engines", "lite.md"), "### Lite\n\n- **LITE-FK.** Foreign keys on.\n");
  mkdirSync(join(at.kit, "languages"));
  writeFileSync(join(at.kit, "languages", "rust.md"), "# Rust\n\n- **RS-ERR.** No unwrap.\n\n<!-- wf:local rust -->\n");
  return at;
}
const using = (given) => merge(DEFAULTS, { docs: { synced: ["data"] }, ...given });

test("the database's conventions are the kit's, written from review.dataEngines on every sync", () => {
  const { root, kit } = withParts();
  const config = using({ review: { dataEngines: ["pg", "lite"] } });
  const read = (p) => readFileSync(join(root, p), "utf8");
  syncDocs(root, config, kit);
  assert.match(read("docs/workflow/data.md"), /## The database's own\n\n### Pg\n\n- \*\*PG-KEY\.\*\* Keys are identities\.\n\n### Lite\n\n- \*\*LITE-FK\.\*\* Foreign keys on\.\n\n## This project's/);
  writeFileSync(join(kit, "data-engines", "pg.md"), "### Pg\n\n- **PG-KEY.** Keys are identities, never serial.\n");
  assert.deepEqual(docProblems(config, fromDisk(root), kit).filter((p) => p.startsWith("docs/workflow/data.md")), [
    "docs/workflow/data.md: differs from the kit outside its wf:local parts; change the kit, or run wf docs sync",
  ], "a kit fix reaches the project at its next sync");
  syncDocs(root, config, kit);
  assert.match(read("docs/workflow/data.md"), /never serial/);
  syncDocs(root, using({}), kit);
  assert.match(read("docs/workflow/data.md"), /## The database's own\n\nNo database is named yet: `review\.dataEngines` lists the project's, such as `postgres`, and `wf docs sync` writes its conventions here\.\n/);
  assert.deepEqual(planDocs(using({ review: { dataEngines: ["nope"] } }), fromDisk(root), kit).unknown, [
    ".workflow/config.json: review.dataEngines names nope, which the kit has no conventions for; it has lite, pg",
  ]);
});

test("a project part that repeats a rule the kit's text now holds stops sync, naming the rule", () => {
  const { root, kit } = withParts();
  const config = using({ review: { dataEngines: ["pg"] } });
  syncDocs(root, using({}), kit);
  const file = join(root, "docs/workflow/data.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("<!-- wf:local data -->\n", "<!-- wf:local data -->\n- **Table names.** Plural.\n- **PG-KEY.** Keys are identities.\n- PG-KEY is ours to keep.\n"));
  assert.deepEqual(planDocs(config, fromDisk(root), kit).orphans, [
    "docs/workflow/data.md: its data part repeats PG-KEY, which the kit's text now holds; delete it from the part",
  ]);
  assert.throws(() => syncDocs(root, config, kit), /repeats PG-KEY/);
});

test("a language's rubric is synced for each language in review.languages, with its project part kept", () => {
  const { root, kit } = withParts();
  const config = using({ review: { languages: { rust: ["**/*.rs"] } } });
  const file = "docs/workflow/languages/rust.md";
  syncDocs(root, config, kit);
  const text = readFileSync(join(root, file), "utf8");
  assert.match(text, /^<!-- From the freeorbit-workflow kit's docs\/languages\/rust\.md\./);
  writeFileSync(join(root, file), text.replace("<!-- wf:local rust -->\n", "<!-- wf:local rust -->\n- **RS-OURS.** Ours.\n"));
  assert.deepEqual(syncDocs(root, config, kit).filter((f) => f === file), []);
  assert.match(readFileSync(join(root, file), "utf8"), /RS-OURS/);
  assert.equal(planDocs(using({}), fromDisk(root), kit).docs.has(file), false, "a language not set is not synced");
  assert.equal(planDocs(merge(DEFAULTS, { docs: { synced: [] }, review: { languages: { rust: ["**/*.rs"] } } }), fromDisk(root), kit).docs.has(file), false, "nor when the project takes no kit docs");
  assert.deepEqual(planDocs(using({ review: { languages: { cobol: ["**/*.cob"] } } }), fromDisk(root), kit).unknown, [
    ".workflow/config.json: review.languages names cobol, which the kit has no rubric for; it has rust",
  ]);
});

test("sync neither reads nor writes through a link that leads out of the project", () => {
  const { root, kit } = withParts();
  const config = using({ review: { languages: { rust: ["**/*.rs"] } } });
  const outside = join(root, "..", "outside.md");
  writeFileSync(outside, "<!-- wf:local rust -->\nsomeone's file\n<!-- /wf:local rust -->\n");
  mkdirSync(join(root, "docs/workflow/languages"), { recursive: true });
  symlinkSync(outside, join(root, "docs/workflow/languages/rust.md"));
  assert.throws(() => planDocs(config, fromDisk(root), kit), /docs\/workflow\/languages\/rust\.md leads out of the project/);
  assert.throws(() => syncDocs(root, config, kit), /leads out of the project/);
  assert.equal(readFileSync(outside, "utf8"), "<!-- wf:local rust -->\nsomeone's file\n<!-- /wf:local rust -->\n", "left as it was");
  const away = mkdtempSync(join(tmpdir(), "wf-away-"));
  const linked = fixture();
  symlinkSync(away, join(linked.root, "docs/workflow/languages"));
  assert.throws(() => syncDocs(linked.root, merge(DEFAULTS, { docs: { synced: ["steps"] }, review: { languages: { rust: ["**/*.rs"] } } }), kit), /leads out of the project/, "nor through a linked folder");
  assert.deepEqual(readdirSync(away), [], "nothing written there");
});

test("the docs index lists each language rubric sync writes, so doc:check finds a row for it", () => {
  const { root, kit } = withParts();
  writeFileSync(join(kit, "languages", "rust.md"), "# Rust standards\n\n<!-- wf:local rust -->\n");
  writeFileSync(join(root, "docs/README.md"), "# Docs\n\n<!-- wf:index workflow -->\n<!-- /wf:index workflow -->\n");
  const config = using({ review: { languages: { rust: ["**/*.rs"] } } });
  syncDocs(root, config, kit);
  assert.match(readFileSync(join(root, "docs/README.md"), "utf8"), /\| \[workflow\/languages\/rust\.md\]\(workflow\/languages\/rust\.md\) \| Rust standards: the rules that sharpen the generic ones, for the files review\.languages names\. \|/);
  assert.deepEqual(docProblems(config, fromDisk(root), kit).filter((p) => p.startsWith("docs/README.md")), []);
});

test("a kit doc's links follow the paths the config names, from where the doc is written", async () => {
  const { fill } = await import("../lib/sync/sync.mjs");
  const { merge } = await import("../../config/lib/config.mjs");
  const { DEFAULTS } = await import("../../config/lib/defaults.mjs");
  const text = "See [the log]({{path:logs.openQuestions}}), [the order]({{path:buildOrder.file}}#chunks), and [AGENTS.md]({{path:/AGENTS.md}}).";
  assert.equal(fill(text, merge(DEFAULTS, {}), "docs/workflow/x.md"), "See [the log](../log/open-questions.md), [the order](../log/build-order.md#chunks), and [AGENTS.md](../../AGENTS.md).");
  const moved = merge(DEFAULTS, { logs: { openQuestions: "notes/questions.md" } });
  assert.equal(fill(text, moved, "handbook/process/x.md"), "See [the log](../../notes/questions.md), [the order](../../docs/log/build-order.md#chunks), and [AGENTS.md](../../AGENTS.md).");
  assert.throws(() => fill("[x]({{path:logs.nothing}})", moved, "docs/workflow/x.md"), /does not set/);
});

test("sync holds each synced doc, the root ones too, to the kit, and checks find the project's IDs only in its parts", async () => {
  const { ownText, syncedFiles } = await import("../lib/sync/sync.mjs");
  const { merge } = await import("../../config/lib/config.mjs");
  const { DEFAULTS } = await import("../../config/lib/defaults.mjs");
  const synced = syncedFiles(merge(DEFAULTS, {}));
  for (const file of ["docs/workflow/ids.md", "AGENTS.md", "CLAUDE.md"]) assert.ok(synced.has(file), file);
  assert.ok(!synced.has("docs/workflow/development.md"), "a project's own doc beside the kit's is not");
  assert.equal(syncedFiles(merge(DEFAULTS, { docs: { synced: [] } })).size, 0, "a project that takes no kit docs may edit each");
  const doc = "<!-- From the kit. -->\n# IDs\n\nSuch as GM-07.\n\n<!-- wf:local intro -->\nOur GM-12 is first.\n<!-- /wf:local intro -->\n";
  assert.equal(ownText("docs/workflow/ids.md", doc, synced), "Our GM-12 is first.");
  assert.equal(ownText("docs/app/notes.md", doc, synced), doc);
});
