import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { chunkPlan, chunkPlanWarnings, isShared, plansFolder, readPlanDoc } from "../../docs/lib/chunkplan.mjs";
import { readStatus } from "../../docs/lib/plan.mjs";
import { runPlan } from "../lib/planprint.mjs";
import { runTrack } from "../lib/tracks.mjs";
import { DONE, NOTES, ORDER, done, order, plan, repo, row } from "./fixture.mjs";

const note = (chunk, ...lines) => `# uplink\n\n## Chunk notes\n\n### ${chunk}\n\n${lines.join("\n")}\n`;
const found = (files, chunk = "CH-02") => {
  const { plans, runbooks, reason, wrong } = chunkPlan(repo({ files }).project(), chunk);
  return { plans, runbooks, reason, wrong };
};
const DECISIONS = "docs/log/decisions/uplink.md";
const CLOSED = "docs/log/decisions-closed/uplink.md";
/** A decisions file with a row for each number, newest on top. */
const decided = (numbers, status = "active") => `# uplink decisions\n\n| ID | Date | Decision | Why | Status |\n| --- | --- | --- | --- | --- |\n${numbers.map((number) => `| D-GM-${number} | 2027-01-01 | Keep a \\| b in ${number} | It is safe | ${status} |\n`).join("")}`;
/** What a `Plan:` line gives, with decisions 101 to 104, 106, and 107 in force and 100 closed. */
const agreed = (...lines) => {
  const files = { [DECISIONS]: decided(["107", "106", "104", "103", "102", "101"]), [CLOSED]: decided(["100"], "superseded by D-GM-101"), "docs/a.md": plan("A", "Done"), [NOTES]: note("CH-02", ...lines) };
  const { plans, decisions, wrong, reason } = chunkPlan(repo({ files }).project(), "CH-02");
  return { plans, decisions, wrong, reason };
};

test("a chunk has as many plans and runbooks as its lines name and are named after it, and one named hides no other", () => {
  const files = {
    "docs/plans/ch-02-move.md": plan("Move", "Done"),
    "docs/plans/ch-02-03-split.md": plan("Split", "Next"),
    "docs/plans/people.md": plan("People", "Now"),
    "docs/runbooks/ch-02-cut-over.md": "# Cut-over\n",
    "docs/runbooks/restore.md": "# Restore\n",
    "docs/ch-02-settings.md": "# Settings\n",
    [NOTES]: note("CH-02. Move it", "- Plan: [people](../../plans/people.md)", "- Runbook: [restore](../../runbooks/restore.md)"),
  };
  assert.deepEqual(found(files), { plans: ["docs/plans/people.md", "docs/plans/ch-02-03-split.md", "docs/plans/ch-02-move.md"], runbooks: ["docs/runbooks/restore.md", "docs/runbooks/ch-02-cut-over.md"], reason: "", wrong: [] });
  assert.deepEqual(found(files, "CH-03").plans, ["docs/plans/ch-02-03-split.md"]);
});

test("a line names several docs, one a bullet, or in the row's Detail for a chunk of no area", () => {
  const docs = { "docs/plans/a.md": plan("A", "Done"), "docs/plans/b.md": plan("B", "Done") };
  const both = ["docs/plans/a.md", "docs/plans/b.md"];
  assert.deepEqual(found({ ...docs, [NOTES]: note("CH-02", "Plans: docs/plans/a.md, `plans/b.md`") }).plans, both, "from the root, and from the docs folder");
  assert.deepEqual(found({ ...docs, [NOTES]: note("CH-02", "- **Plan:**", "  - [a](../../plans/a.md)", "  - [b](../../plans/b.md)", "- Else, see [c](c.md)") }), { plans: both, runbooks: [], reason: "", wrong: [] });
  assert.deepEqual(found({ ...docs, [ORDER]: order(row("CH-02", { detail: "Moves it<br>• Plan: plans/a.md<br>• Plan: plans/b.md" })) }).plans, both);
});

test("no plan is needed with a reason, and a line that says nothing of use is named", () => {
  assert.equal(found({ [NOTES]: note("CH-02", "Plan: none, it only builds its story") }).reason, "it only builds its story");
  assert.deepEqual(found({ [NOTES]: note("CH-02", "Plan: none") }).wrong, [`${NOTES} says "Plan: none" and not why`]);
  assert.deepEqual(found({ [NOTES]: note("CH-02", "Plan: none, <why>") }).reason, "", "an example's words are no reason");
  assert.deepEqual(found({ [NOTES]: note("CH-02", "Plan: ../../../../etc/hosts.md") }).wrong, [`${NOTES} names "../../../../etc/hosts.md" as its plan, which is no Markdown doc of this project`]);
});

test("a lane has its chunk's plan, or its own", () => {
  const files = { [ORDER]: order(row("CH-02-fe"), row("CH-02-be")), "docs/p.md": plan("P", "Done"), "docs/q.md": plan("Q", "Done"), [NOTES]: `${note("CH-02", "Plan: docs/p.md")}\n### CH-02-be\n\nPlan: docs/q.md\n` };
  assert.deepEqual(found(files, "CH-02-fe").plans, ["docs/p.md"]);
  assert.deepEqual(found(files, "CH-02-be").plans, ["docs/q.md"]);
});

test("a plan is shared when another chunk's line names it, or its name has two chunks", () => {
  const context = repo({ files: { "docs/p.md": plan("P", "Done"), "docs/ch-02-03-x.md": plan("X", "Done"), "docs/ch-02-y.md": plan("Y", "Done"), [NOTES]: `${note("CH-02", "Plan: docs/p.md")}\n### CH-03\n\nPlan: docs/p.md\n` } }).project();
  assert.deepEqual(["docs/p.md", "docs/ch-02-03-x.md", "docs/ch-02-y.md"].map((path) => isShared(context, path, "CH-02")), [true, true, false]);
});

/** wf ready or wf done on the chunk, everything else passing: its lines on the plan. */
function track(repository, mode, phase, args = ["chunk", "CH-02"]) {
  const lines = [];
  const pass = () => ({ status: 0, stdout: "" });
  const config = merge(repository.project().config, { tracks: { plan: mode } });
  runTrack(repository.root, config, phase, args, { sh: pass, wf: pass }, (line) => lines.push(line));
  return lines.filter((line) => /plan|each step|each run/i.test(line));
}

test("wf ready offers a plan under suggest, needs one or a reason under mandatory, and says nothing under off", () => {
  const bare = repo();
  assert.equal(DEFAULTS.tracks.plan, "suggest");
  const [gate, ask] = track(bare, "suggest", "ready");
  assert.match(gate, /^SKIP .*: no plan written down$/);
  assert.match(ask, /^ASK {2}Does this chunk take several pull requests, change a live system, .*or do what cannot easily be undone\? .*a short plan; only they may skip it\. Copy the kit's features\/docs\/templates\/plan\.md to docs\/uplink\/plans\/ch-02-<words>\.md, .*run npx wf plan CH-02, .*write one of these in a note, ### CH-02.*"Plan: none, <why>"/);
  assert.match(track(bare, "mandatory", "ready").join("\n"), /^FAIL .*: it has neither a plan nor a reason for none; write "Plan: <path>", for one in docs\/uplink\/plans\/, "Plan: <IDs>" for the decisions it was agreed in, or "Plan: none, <why>", in a note/);
  assert.match(track(bare, "off", "ready").join("\n"), /^SKIP [^\n]*: tracks\.plan is off$/);

  const reasoned = repo({ files: { [NOTES]: note("CH-02", "Plan: none, it only builds its story") } });
  for (const mode of ["suggest", "mandatory"]) assert.deepEqual(track(reasoned, mode, "ready"), ["OK   the chunk's work beyond its stories is planned: no plan: it only builds its story"]);
});

test("wf done holds mandatory again, reads the line a finished chunk's note keeps, and asks after each plan and runbook", () => {
  const files = { "docs/plans/ch-02-move.md": plan("Move", "Done"), "docs/plans/b.md": plan("B", "Now").replaceAll("W-GM-0", "W-GM-1"), "docs/runbooks/ch-02-go.md": "# Go\n", [NOTES]: note("CH-02", "Done 2026-12-31. Plan kept below.", "", "Plan: docs/plans/b.md") };
  const closed = repo({ files });
  closed.write({ [ORDER]: order(row("CH-03")), [DONE]: done(row("CH-01", { status: "Done" }), row("CH-02", { status: "Done" })) });
  const lines = track(closed, "mandatory", "done").join("\n");
  assert.match(lines, /OK {3}the chunk's work beyond its stories is planned: docs\/plans\/b\.md, docs\/plans\/ch-02-move\.md/);
  assert.match(lines, /ASK {2}Does each step in docs\/plans\/b\.md and docs\/plans\/ch-02-move\.md have the Status it has now, and is each run written up once, under Runs in docs\/runbooks\/ch-02-go\.md and the plan/);
  assert.match(track(repo(), "mandatory", "done").join("\n"), /^FAIL /);
  assert.doesNotMatch(track(repo(), "mandatory", "done", ["chunk", "CH-01", "--follow-up"]).join("\n"), /FAIL|ASK/, "a follow-up's chunk is done");
});

test("doc:check warns of an open chunk's plan out of its shape or not there, and never of a done one's, nor one the board lists", () => {
  const files = { "docs/plans/ch-02-x.md": plan("X", "Maybe"), "docs/ch-01-old.md": plan("Old", "Maybe"), [NOTES]: note("CH-03", "Plan: docs/gone.md") };
  const wrong = [`docs/plans/ch-02-x.md:9: W-GM-01's Status starts "Maybe", not one of Done, Now, Next, Later, Waiting`, `CH-03: ${NOTES} names "docs/gone.md" as its plan, which is no Markdown doc of this project`];
  assert.deepEqual(chunkPlanWarnings(repo({ files }).project()), wrong);
  assert.deepEqual(chunkPlanWarnings(repo({ files, config: { tracks: { plan: "off" } } }).project()), []);
  assert.deepEqual(chunkPlanWarnings(repo({ files, config: { board: { workItems: { plans: { uplink: "docs/plans/ch-02-x.md" } } } } }).project()), wrong.slice(1));
});

/** A plan as an agent writes it by copying an older one: the work is there, and no step to follow. */
const PROSE = "# Bringing back: plan\n\n## What was measured\n\n| What | Seen |\n| --- | --- |\n| Room | 753 GB |\n\n## The order\n\n1. Look.\n2. Swap.\n";

test("an open chunk's plan out of its place or with no steps is warned of at wf ready, wf done, wf plan, and doc:check, and fails none", () => {
  const files = { "docs/uplink/ch-02-back.md": PROSE };
  const place = "docs/uplink/ch-02-back.md is a plan kept outside a plans/ folder: move it to docs/uplink/plans/ch-02-back.md, and put right the links to it";
  const steps = /^docs\/uplink\/ch-02-back\.md has no steps to follow: add a "## Phase 1\. <Title>" heading .*wf id next work <area>/;
  const project = repo({ files });
  const warned = chunkPlanWarnings(project.project());
  assert.deepEqual([warned.length, warned[0]], [2, place]);
  assert.match(warned[1], steps);
  for (const mode of ["suggest", "mandatory"]) for (const phase of ["ready", "done"]) {
    const lines = track(project, mode, phase);
    assert.ok(lines[0].startsWith(`WARN the chunk's work beyond its stories is planned: docs/uplink/ch-02-back.md: ${place}; `), lines[0]);
    assert.doesNotMatch(lines.join("\n"), /FAIL/);
  }
  for (const arg of ["CH-02", "docs/uplink/ch-02-back.md"]) {
    const { code, out } = print(files, [arg]);
    assert.deepEqual([code, out.slice(0, 2), out.length], [1, ["Bringing back, docs/uplink/ch-02-back.md: 0 steps.", place], 3], arg);
    assert.match(out[2], steps);
  }
});

test("a plan in any area's folder or docs/plans is in place, and a done chunk's, a listed one, and a design a line names are left alone", () => {
  const warned = (files, config) => chunkPlanWarnings(repo({ files, config }).project());
  const good = plan("X", "Done");
  for (const path of ["docs/uplink/plans/ch-02-x.md", "docs/plans/ch-02-x.md", "docs/plans/old/ch-02-x.md"]) assert.deepEqual(warned({ [path]: good }), [], path);
  assert.deepEqual(warned({ "docs/uplink/ch-01-x.md": PROSE }), [], "a done chunk's need not move");
  assert.equal(print({ "docs/uplink/ch-01-x.md": PROSE }, ["CH-01"]).code, 0);
  assert.deepEqual(warned({ "docs/uplink/x.md": good, [NOTES]: note("CH-02", "Plan: docs/uplink/x.md") }, { board: { workItems: { plans: { uplink: "docs/uplink/x.md" } } } }), []);
  assert.equal(warned({ "docs/uplink/x.md": good, [NOTES]: note("CH-02", "Plan: docs/uplink/x.md") }).length, 1, "a titled plan named by its line alone is one too");
  assert.deepEqual(warned({ "docs/uplink/design.md": "# Design\n\n## Parts\n", [NOTES]: note("CH-02", "Plan: docs/uplink/design.md") }), []);
  assert.match(warned({ "docs/plans/ch-02-x.md": "# The move\n", [NOTES]: note("CH-02", "Plan: docs/plans/ch-02-x.md") }).join("\n"), /does not start with a "# <Title>: plan" heading\n.*has no steps to follow/);
  assert.equal(print({ "docs/uplink/ch-02-x.md": good }, ["CH-02"], { config: { tracks: { plan: "off" } } }).code, 0, "a project that plans nothing is asked nothing");
  // The chunk end is run once the row is moved, and is the last to say it.
  const closing = repo({ files: { "docs/uplink/ch-01-x.md": PROSE } });
  assert.match(track(closing, "suggest", "done", ["chunk", "CH-01"])[0], /^WARN .*move it to docs\/uplink\/plans\/ch-01-x\.md.*has no steps to follow/);
});

test("a plan of open chunks in two areas has one place to go, and a chunk in lanes hears of its lanes' plans", () => {
  const two = { areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }, { id: "down", prefix: "DN", docs: "docs/down" }] };
  const files = { "docs/ch-02-03-move.md": plan("Move", "Done"), [ORDER]: order(row("CH-02"), row("CH-03").replace("| uplink |", "| down |")) };
  const place = ["docs/ch-02-03-move.md is a plan kept outside a plans/ folder: move it to docs/plans/ch-02-03-move.md, and put right the links to it"];
  assert.deepEqual(chunkPlanWarnings(repo({ files, config: two }).project()), place);
  assert.equal(print(files, ["CH-02"], { config: two }).out.at(-1), place[0]);
  const lanes = repo({ files: { [ORDER]: order(row("CH-02-fe"), row("CH-02-be")), "docs/ch-02-x.md": plan("X", "Done") } });
  for (const chunk of ["CH-02", "CH-02-fe"]) assert.match(track(lanes, "suggest", "ready", ["chunk", chunk])[0], /^WARN .*move it to docs\/uplink\/plans\/ch-02-x\.md/, chunk);
});

test("an untitled plan's steps are read too, and a phase in a code block is an example", () => {
  const warned = (files) => chunkPlanWarnings(repo({ files: { ...files, [NOTES]: note("CH-02", "Plan: docs/plans/ch-02-x.md") } }).project()).join("\n");
  assert.match(warned({ "docs/plans/ch-02-x.md": plan("X", "Maybe").replace(": plan", "") }), /does not start with.*\n.*Status starts "Maybe"/);
  assert.match(warned({ "docs/plans/ch-02-x.md": "# X: plan\n\n```markdown\n## Phase 1. Look\n```\n" }), /has no steps to follow/);
  const open = warned({ "docs/plans/ch-02-x.md": plan("X", "Done").replace("## Phase", "<!-- a note\n\n## Phase") });
  assert.match(open, /:3: the code block or the comment that starts here never ends/);
  assert.doesNotMatch(open, /no steps to follow/, "the steps are there, behind it");
});

test("a table that is not read is named, so no step is lost unsaid, and a header is read whatever its case or marks", () => {
  const path = "docs/plans/ch-02-x.md";
  const two = (table) => ({ [path]: `${plan("X", "Done")}\n${table}\n` });
  const named = print(two("| ID | Task | Owner | Status |\n| --- | --- | --- | --- |\n| W-GM-02 | 1.2 Agree | Sam | Next |"), ["CH-02"]);
  assert.deepEqual([named.code, named.out.slice(-2)], [0, [`Not read as steps: ${path}:11: the table with ID, Task, Owner, Status`, `Not read as steps: ${path}:13: a row with W-GM-02, which is no step of this plan`]]);
  const pasted = print(two("- So:\n\n    | ID | Step | Who | Status |\n    | --- | --- | --- | --- |\n    | W-GM-02 | 1.2 Agree | Sam | Next |"), ["CH-02", "--paste"]);
  assert.match(pasted.err.join("\n"), /Left out: .*:13: the table with ID, Step, Who, Status, which is not at the margin/);
  const steps = (table) => readPlanDoc(repo({ files: two(table) }).project(), path);
  for (const header of ["| id | step | who | status |", "| **ID** | **Step** | `Who` | _Status_ |"]) assert.deepEqual(steps(`${header}\n| --- | --- | --- | --- |\n| W-GM-02 | 1.2 Agree | Sam | Next |`).steps.map((step) => step.id), ["W-GM-01", "W-GM-02"], header);
  assert.match(steps("| W-GM-2 | 1.2 Agree | Sam | Next |").problems.join("\n"), /the row "W-GM-2 \| 1\.2 Agree" is cut off from its table/);
  assert.deepEqual(steps("| ID | Who | Status |\n| --- | --- | --- |\n| T-1 | Sam | ok |").problems, [], "a table of the team's own holds no step");
  for (const recap of ["| ID | Who | Status |\n| --- | --- | --- |\n| W-GM-01 | Sam | 2 days |", "| Step | Who | Status |\n| --- | --- | --- |\n| 1.1 Try | Sam | 2 days |"]) assert.deepEqual([steps(recap).problems, steps(recap).unread.length], [[], 1], "what was read above is no step lost");
  for (const odd of ["> | ID | Step | Who | Status |\n> | --- | --- | --- | --- |\n> | W-GM-02 | 1.2 Agree | Sam | Next |", "ID | Step | Who | Status\n--- | --- | --- | ---\nW-GM-02 | 1.2 Agree | Sam | Next", "# Else\n\n| ID | Step | Who | Status |\n| --- | --- | --- | --- |\n| W-GM-02 | 1.2 Agree | Sam | Next |"]) assert.match(steps(odd).unread.join("\n"), /a row with W-GM-02, which is no step of this plan/, odd);
  for (const heading of ["##  Phase 2. Look", "##\tPhase 2. Look", "## **Phase 2. Look**"]) assert.match(steps(heading).problems.join("\n"), /is not "## Phase N\. Title"/, heading);
});

test("a plan only the team reads may hold commands, IDs, and tables of its own, and each of its steps is still held", () => {
  const free = (status = "Next") => `# Free: plan

## Phase 1. Bring \`uplink\` back

What GM-01 needs. See [the guide](../runbooks/x.md).

Two paragraphs, and a table of what was seen.

| What | Seen |
| --- | --- |
| Room | 753 GB |

### First

| ID | Step | Who | Status | Takes | Unblocks |
| --- | --- | --- | --- | --- | --- |
| W-GM-01 | 1.1 Run \`server-backup list\`, by D-GM-101 | Sam | Done | 5 min | W-GM-02, CH-03 |

### Then

| ID | Step | Who | Status |
| --- | --- | --- | --- |
| W-GM-02 | 1.2 Read src/uplink/back.mjs | Sam | ${status} |

## Phase 2. Look

| ID | Step | Who | Status |
| --- | --- | --- | --- |
| W-GM-03 | 2.1 Look | Sam | Later |
`;
  const path = "docs/plans/ch-02-free.md";
  const read = (text, config) => readPlanDoc(repo({ files: { [path]: text }, config }).project(), path);
  assert.deepEqual([read(free()).problems, read(free()).steps.map((step) => step.id)], [[], ["W-GM-01", "W-GM-02", "W-GM-03"]]);
  const held = (text) => read(text).problems.join("\n");
  assert.match(held(free("Maybe")), /W-GM-02's Status starts "Maybe"/);
  assert.match(held(free().replace("1.2 Read", "1.1 Read")), /W-GM-02's Step 1\.1 has the number of another step/, "over both tables of the phase");
  assert.match(held(free().replace("W-GM-02, CH-03", "GM-99")), /Unblocks names GM-99, which is not a live story/);
  assert.match(held(free().replaceAll("| ID | Step | Who | Status |\n| --- | --- | --- | --- |\n| W-GM-03 |", "| Step | Who | Status |\n| --- | --- | --- |\n|")), /the steps table has no ID column/);
  assert.match(held("# F: plan\n\n## Phase 1. One\n\n| What | Seen |\n| --- | --- |\n| a | b |\n"), /the phase has no table of steps, with the columns ID, Step, Who, Status/);
  // A table of the team's own is no steps, and a step in none of the right ones is said.
  const own = free().replace("### Then", "| Step | Expected | Status |\n| --- | --- | --- |\n| Swap | 5 min | fine |\n\n| ID | Took |\n| --- | --- |\n| W-GM-01 | 4 min |\n\n| Waits on | Why |\n| --- | --- |\n| W-ST-77 | the other plan |\n\n### Then").replace("## Phase 1.", "## Seen\n\n| ID | Frees |\n| --- | --- |\n| W-ST-04 | the disk |\n\n## Phase 1.");
  assert.deepEqual([read(own).problems, read(own).steps.length], [[], 3]);
  assert.match(held(free().replace("### Then\n\n| ID | Step |", "### Then\n\n| ID | Task |")), /:21: this table has no Step column, so its steps are not read/);
  assert.match(held(free().replace("### Then\n\n| ID | Step | Who | Status |\n| --- | --- | --- | --- |\n| W-GM-02 |", "### Then\n\n| Step | Who | Status |\n| --- | --- | --- |\n|")), /this table has no ID column, so its steps are not read/);
  assert.match(held(free().replace("| W-GM-02 | 1.2", "| W-GM-04 | 1.4 Look | Sam | Next |\n\n| W-GM-02 | 1.2")), /the row "W-GM-02 \| 1\.2 Read [^"]*" is cut off from its table, which ends at the line above it/);
  assert.equal(read(free().replaceAll("\n| W-GM-02", "\n  | W-GM-02")).steps.length, 3, "a row may stand in from the margin");
  // Once a client reads it, on the board or pasted, the client's rules hold.
  assert.match(read(free(), { board: { workItems: { plans: { uplink: path } } } }).problems.join("\n"), /holds a backtick/);
  const pasted = print({ [path]: free() }, ["CH-02", "--paste"]);
  assert.deepEqual([pasted.code, pasted.out], [1, []]);
});

test("a client is given each of a phase's tables of steps, and wf plan counts what must be reworded first", () => {
  const path = "docs/plans/ch-02-two.md";
  const text = `${plan("Two", "Done")}\n### Then\n\n| ID | Step | Who | Status |\n| --- | --- | --- | --- |\n| W-GM-02 | 1.2 Look | Sam | Next |\n`;
  assert.equal(print({ [path]: text }, ["CH-02"]).code, 0);
  const { code, out, err } = print({ [path]: text }, ["CH-02", "--paste"]);
  assert.deepEqual([code, out.length, err[0].startsWith("2 rows")], [0, 2, true]);
  const worded = text.replace("1.2 Look", "1.2 Run `look`").replace("| Next |", "| Next, by D-GM-101 |").replace("Status |\n| --- | --- | --- | --- |\n| W-GM-02", "Status | Takes |\n| --- | --- | --- | --- | --- |\n| W-GM-02");
  const noted = print({ [path]: worded }, ["CH-02"]);
  assert.deepEqual([noted.code, noted.out.at(-1)], [0, `Before a client can read ${path}, 2 things in it must be reworded; npx wf plan ${path} --paste lists them. Until then nothing has to change.`]);
  const config = { board: { workItems: { plans: { uplink: path } } } };
  const shown = print({ [path]: worded }, ["CH-02"], { config });
  assert.deepEqual([shown.code, shown.out.filter((line) => line.startsWith("Left off the board")).length], [1, 1]);
});

test("a wrong Plan: line beside a plan hides nothing the plan lacks, and a step ID two plans have is said before the board is", () => {
  const files = { "docs/uplink/ch-02-back.md": PROSE, [NOTES]: note("CH-02", "Plan: docs/gone.md") };
  for (const [mode, status] of [["suggest", "WARN"], ["mandatory", "FAIL"]]) assert.match(track(repo({ files }), mode, "ready")[0], new RegExp(`^${status} .*names "docs/gone\\.md".*move it to docs/uplink/plans/ch-02-back\\.md.*has no steps`), mode);
  const same = { "docs/plans/ch-01-old.md": plan("Old", "Done"), "docs/plans/ch-02-new.md": plan("New", "Next") };
  const why = /^docs\/plans\/ch-02-new\.md:9: W-GM-01 is also in docs\/plans\/ch-01-old\.md; an ID is unique across the app/;
  const warned = chunkPlanWarnings(repo({ files: same }).project());
  assert.equal(warned.length, 1, "a finished chunk's plan is not warned of itself");
  assert.match(warned[0], why);
  assert.match(print(same, ["CH-02"]).out.at(-1), why);
});

test("a plan crafted to be slow is read at once", () => {
  const start = performance.now();
  readStatus(`Waiting on a${" ".repeat(50000)}b,`);
  assert.ok(performance.now() - start < 500);
  const slow = repo({ files: { "docs/plans/ch-02-x.md": plan("X", "Next").replace("Try part 1", "[".repeat(15000)).replace("Find out early.", `${" ".repeat(9000)}${"<!-- a -->x".repeat(900)}\n`.repeat(20)) } }).project();
  const from = performance.now();
  assert.match(readPlanDoc(slow, "docs/plans/ch-02-x.md").wording.join("\n"), /Step is over 2000 characters/);
  assert.ok(performance.now() - from < 2000, "nor do brackets or comments by the thousand");
  assert.deepEqual([readStatus("Waiting on  Glen : asked").waitsOn, readStatus("Waiting on  Glen : asked").note], ["Glen", "Waiting on  Glen : asked"]);
});

test("a plan is read by the area its IDs name, and a doc with no phase has no steps and no problem", () => {
  const context = repo({ files: { "docs/a.md": plan("A", "Done", "Later: after 1.1"), "docs/b.md": plan("B", "Done").replace("W-GM", "W-ST"), "docs/c.md": "# C\n\n## Steps\n" } }).project();
  assert.deepEqual([readPlanDoc(context, "docs/a.md").steps.map((step) => [step.key, step.leaves]), readPlanDoc(context, "docs/a.md").problems], [[["done", "A note"], ["later", "A note"]], []]);
  assert.match(readPlanDoc(context, "docs/b.md").problems[0], /start W-ST, and no area in the config has the prefix ST/);
  assert.deepEqual(readPlanDoc(context, "docs/c.md"), { title: "", phases: [], steps: [], problems: [], wording: [], left: [], unread: [] });
});

/** wf plan's exit code, what it prints, and what it warns. */
function print(files, args, { config, on = new Set() } = {}) {
  const out = [];
  const err = [];
  const code = runPlan(repo({ files, config }).project(), args, { log: (line) => out.push(line), warn: (line) => err.push(line), on });
  return { code, out, err };
}

test("wf plan prints each plan's steps with no board, and the chunk's runbooks", () => {
  const files = { "docs/plans/ch-02-a.md": plan("A", "Done", "Waiting on Sam: asked"), "docs/plans/ch-02-b.md": plan("B", "Now").replaceAll("W-GM-0", "W-GM-1"), "docs/runbooks/ch-02-go.md": "# Go\n" };
  const { code, out } = print(files, ["CH-02"]);
  assert.equal(code, 0);
  assert.deepEqual(out, ["A, docs/plans/ch-02-a.md: 2 steps, 1 done, 1 waiting.", "", "Phase 1. Try it", "  W-GM-01 1.1 Try part 1 [Done; Sam]", "  W-GM-02 1.2 Try part 2 [Waiting on Sam: asked; Sam]", "B, docs/plans/ch-02-b.md: 1 step, 1 now.", "", "Phase 1. Try it", "  W-GM-11 1.1 Try part 1 [Now; Sam]", "1 runbook of CH-02: docs/runbooks/ch-02-go.md"]);
  assert.deepEqual([["CH-99"], ["../x.md"], ["nope"], [], ["CH-02", "CH-03"]].map((args) => print({}, args).code), [2, 2, 2, 2, 2]);
  assert.match(print({}, ["CH-02"]).out.join("\n"), /^CH-02 has no plan\. Start one in docs\/uplink\/plans\/ from the kit's features\/docs\/templates\/plan\.md/);
});

test("wf plan --paste gives one plan's rows and nothing else to paste, and refuses what a client or a sheet should not take", () => {
  assert.deepEqual(print({ "docs/ch-02-a.md": plan("A", "Done", "Next") }, ["CH-02", "--paste"]), { code: 0, out: ["1.1 Try part 1\tW-GM-01\tDone\tSam", "1.2 Try part 2\tW-GM-02\tNext\tSam"], err: ["2 rows: Step, ID, Status, Who. Paste them into a monday group or a sheet."] });
  const refused = (text, options) => print({ "docs/ch-02-a.md": text }, ["CH-02", "--paste"], options);
  for (const [text, why] of [
    [plan("A", "Done").replace("| Sam |", "| =1+1 |"), /Who starts with "=", which a sheet runs as a formula/],
    [plan("A", "Done").replace("| Sam |", '| "=1+1" |'), /Who starts with a double quote/],
    [plan("A", "Done").replace("| Sam |", "| ＝1+1 |"), /which a sheet runs as a formula/],
    [plan("A", "Done").replace("Try part 1", "Try\tpart"), /Step holds a character that does not show/],
    [plan("A", "Done").replace("Try part 1", "Fix `x`"), /holds a backtick/],
    [plan("A", "Done").replace("Try part 1", "x".repeat(2100)), /Step is over 2000 characters/],
  ]) {
    const { code, out, err } = refused(text);
    assert.deepEqual([code, out], [1, []]);
    assert.match(err.join("\n"), why);
  }
  assert.match(refused(plan("A", "Done"), { config: { board: { workItems: { plans: { uplink: "docs/ch-02-a.md" } } } }, on: new Set(["board"]) }).err[0], /wf board sync puts its steps on the board/);
  assert.match(print({ "docs/ch-02-a.md": plan("A", "Done"), "docs/ch-02-b.md": plan("B", "Done") }, ["CH-02", "--paste"]).err[0], /^CH-02 has 2 plans; paste one at a time with npx wf plan <path> --paste: docs\/ch-02-a\.md, docs\/ch-02-b\.md$/);
});

test("the ways people write several docs on a line are all read, and none is dropped unsaid", () => {
  const docs = { "docs/plans/a.md": plan("A", "Done"), "docs/plans/b.md": plan("B", "Done") };
  const both = { plans: ["docs/plans/a.md", "docs/plans/b.md"], wrong: [] };
  for (const lines of [
    ["Plan: docs/plans/a.md and docs/plans/b.md"],
    ["Plan: [a](../../plans/a.md), docs/plans/b.md"],
    ["- **Plan**: docs/plans/a.md & docs/plans/b.md, agreed in [the call](https://x.test/1)"],
    ["- Plan: docs/plans/a.md", "  - docs/plans/b.md"],
    ["- **Plan:** [a](../../plans/a.md), and", "  [b](../../plans/b.md)"],
    ["Plan: docs/plans/a.md,", "docs/plans/b.md"],
  ]) {
    const { plans, wrong } = found({ ...docs, [NOTES]: note("CH-02", ...lines) });
    assert.deepEqual({ plans, wrong }, both, lines.join("\n"));
  }
  assert.deepEqual(found({ ...docs, [NOTES]: note("CH-02", "Plan: docs/plans/a.md", "", "See docs/plans/b.md too.") }).plans, ["docs/plans/a.md"], "another paragraph is no part of the line");
  assert.deepEqual(found({ "docs/plans/people-and-access.md": plan("P", "Done"), [NOTES]: note("CH-02", "Plan: plans/people-and-access.md") }), { plans: ["docs/plans/people-and-access.md"], runbooks: [], reason: "", wrong: [] }, "an and in a name parts nothing");
  assert.deepEqual(found({ "docs/plans/my move.md": plan("M", "Done"), [NOTES]: note("CH-02", "Plan: docs/plans/my move.md") }).plans, ["docs/plans/my move.md"]);
});

test("no runbook may be said too, the template is no plan, and a line far too long is refused without being read", () => {
  assert.deepEqual(found({ "docs/a.md": plan("A", "Done"), [NOTES]: note("CH-02", "Plan: docs/a.md", "Runbook: none, nothing to follow") }), { plans: ["docs/a.md"], runbooks: [], reason: "", wrong: [] });
  const template = readFileSync(new URL("../../docs/templates/plan.md", import.meta.url), "utf8");
  const bare = repo({ files: { "docs/ch-02-x.md": template } });
  assert.match(track(bare, "mandatory", "ready").join("\n"), /^FAIL .*docs\/ch-02-x\.md is still the plan template/);
  const started = performance.now();
  assert.match(found({ [NOTES]: note("CH-02", `Plan: ${"a".repeat(300_000)}`) }).wrong[0], /names "a{80}" as its plan/);
  found({ [NOTES]: note("CH-02", `Plan: ${"](".repeat(150_000)}`) });
  found({ [NOTES]: note("CH-02", "- Plan: none", `  ${",".repeat(150_000)}x\u2028y`) });
  assert.ok(performance.now() - started < 3000, "a crafted line stalls nothing");
});

test("a lane with one line of its own still has its chunk's other one, and never a doc named for another lane", () => {
  const files = { [ORDER]: order(row("CH-02-fe"), row("CH-02-be")), "docs/plans/p.md": plan("P", "Done"), "docs/r.md": "# R\n", "docs/plans/ch-02-fe-screens.md": plan("Screens", "Done").replaceAll("W-GM-0", "W-GM-1"), [NOTES]: `${note("CH-02", "Plan: docs/plans/p.md")}\n### CH-02-be\n\nRunbook: docs/r.md\n` };
  assert.deepEqual(found(files, "CH-02-be"), { plans: ["docs/plans/p.md"], runbooks: ["docs/r.md"], reason: "", wrong: [] });
  assert.deepEqual(found(files, "CH-02-fe").plans, ["docs/plans/p.md", "docs/plans/ch-02-fe-screens.md"]);
  const context = repo({ files }).project();
  assert.equal(isShared(context, "docs/plans/p.md", "CH-02-fe"), false, "its own chunk's line shares it with no other");
  const { code, out } = print(files, ["CH-02"]);
  assert.equal(code, 0);
  assert.deepEqual(out.filter((line) => line.includes(".md:")).map((line) => line.split(",")[0]), ["P", "Screens"], "a chunk in lanes has its own plans and theirs");
});

test("a version or a day in a plan's name is no chunk it is shared with", () => {
  const files = { "docs/ch-02-postgres-15-16.md": plan("A", "Done"), "docs/ch-02-15-x.md": plan("B", "Done"), "docs/ch-02-03-x.md": plan("C", "Done") };
  const context = repo({ files }).project();
  assert.deepEqual(Object.keys(files).map((path) => isShared(context, path, "CH-02")), [false, false, true]);
});

test("a wrong line is said under suggest too, a follow-up is asked nothing, and words from a note cannot move the terminal", () => {
  assert.match(track(repo({ files: { [NOTES]: note("CH-02", "Plan: docs/gone.md") } }), "suggest", "ready").join("\n"), /^WARN .*names "docs\/gone\.md"/);
  assert.deepEqual(track(repo({ files: { "docs/ch-01-x.md": plan("X", "Done") } }), "suggest", "done", ["chunk", "CH-01", "--follow-up"]), ["SKIP the chunk's work beyond its stories is planned: a follow-up: the chunk is done"]);
  // Windows lets no file name hold a control character, so there only the words are tried.
  const nasty = "\u001b]0;owned\u0007\u001b[2K\u202Eabc";
  const project = repo({ files: { [NOTES]: note("CH-02", `Plan: none, small ${nasty}`), [`docs/ch-03-${process.platform === "win32" ? "x" : nasty}.md`]: plan(`T${nasty}`, "Done") } });
  assert.doesNotMatch([...track(project, "suggest", "ready"), ...track(project, "suggest", "ready", ["chunk", "CH-03"])].join("\n"), /[\u001b\u0007\u202E]/);
  const lines = [];
  for (const args of [["CH-02"], ["CH-03"], ["CH-03", "--paste"]]) runPlan(project.project(), args, { log: (line) => lines.push(line), warn: (line) => lines.push(line), on: new Set() });
  assert.doesNotMatch(lines.join("\n"), /[\u001b\u0007\u202E]/);
});

test("a chunk with no plan is told how to say it needs none", () => {
  assert.match(print({}, ["CH-02"]).out.join("\n"), /or "Plan: none, <why>" when it needs none\./);
});

test("the note's own words after a plan's line are no plan, and none said with no real reason gives none", () => {
  const after = ["", "- Ask Ana for the window first", "- Keep docs/b.md until Friday"];
  assert.deepEqual(found({ "docs/b.md": plan("B", "Done"), [NOTES]: note("CH-02", "Plan: none, it only builds its stories", ...after) }), { plans: [], runbooks: [], reason: "it only builds its stories", wrong: [] });
  assert.deepEqual(found({ "docs/a.md": plan("A", "Done"), "docs/b.md": plan("B", "Done"), [NOTES]: note("CH-02", "Plan: docs/a.md", "- The flow is in docs/b.md") }).plans, ["docs/a.md"]);
  for (const said of ["yet", "needed", "for now.", "is needed", "- TBD"]) assert.equal(found({ [NOTES]: note("CH-02", `Plan: none ${said}`) }).wrong.length, 1, said);
  assert.equal(found({ [NOTES]: note("CH-02", "Plan: none needed, it only builds its stories") }).reason, "it only builds its stories");
});

test("a row's Detail may name the plan after its other words", () => {
  const files = { "docs/plans/a.md": plan("A", "Done"), [DONE]: done(row("CH-01", { status: "Done", detail: "Built 2026-12-31, #8. Plan: [a](../plans/a.md)" })) };
  assert.deepEqual(found(files, "CH-01").plans, ["docs/plans/a.md"]);
});

test("a wrong Plan: line fails mandatory beside a good plan or a reason, and a runbook still to write does not", () => {
  const gate = (files) => track(repo({ files }), "mandatory", "ready").join("\n");
  assert.match(gate({ "docs/ch-02-move.md": plan("Move", "Done"), [NOTES]: note("CH-02", "Plan: docs/gone.md") }), /^FAIL .*names "docs\/gone\.md"/);
  assert.match(gate({ [NOTES]: note("CH-02", "Plan: none, small", "Plan: docs/gone.md") }), /^FAIL .*names "docs\/gone\.md"/);
  assert.match(gate({ [NOTES]: note("CH-02", "- Plan: none, only stories", "- Runbook: docs/runbooks/ch-02-go.md") }), /^OK .*no plan: only stories; .*names "docs\/runbooks\/ch-02-go\.md" as its runbook/);
  assert.deepEqual(track(repo({ files: { "docs/ch-02-x.md": plan("X", "Done") } }), "off", "done"), ["SKIP the chunk's work beyond its stories is planned: tracks.plan is off"]);
});

test("a chunk whose every lane gave its reason needs no plan, and a plan out of its shape is said and exits 1", () => {
  const files = { [ORDER]: order(row("CH-02-fe"), row("CH-02-be")), [NOTES]: "# uplink\n\n### CH-02-fe\n\nPlan: none, screens only\n\n### CH-02-be\n\nPlan: none, stories only\n" };
  assert.deepEqual(print(files, ["CH-02"]), { code: 0, out: ["CH-02-fe has no plan: screens only", "CH-02-be has no plan: stories only"], err: [] });
  const half = print({ ...files, [NOTES]: "# uplink\n\n### CH-02-fe\n\nPlan: none, screens only\n" }, ["CH-02"]);
  assert.deepEqual([half.code, half.out.at(-1)], [1, "CH-02-be: neither a plan nor a reason for none."]);
  const { code, out } = print({ "docs/ch-02-a.md": plan("A", "Maybe") }, ["CH-02"]);
  assert.equal(code, 1);
  assert.match(out.join("\n"), /Status starts "Maybe"/);
});

test("a plan agreed on an ask page is the decisions it was logged as, one by one, as a run, or as links", () => {
  const said = (...lines) => agreed(...lines).decisions;
  assert.deepEqual(agreed("Plan: D-GM-101"), { plans: [], decisions: ["D-GM-101"], wrong: [], reason: "" });
  for (const line of ["D-GM-103 to D-GM-106", "D-GM-103 through D-GM-106, agreed on 2027-01-01", "D-GM-103–D-GM-106", "[D-GM-103](../decisions/uplink.md) to [D-GM-106](../decisions/uplink.md)", "`D-GM-103` to **D-GM-106**", "D-GM-103..D-GM-106", "D-GM-103 to 106", "D-GM-103–106", "agreed on an ask page on 2027-01-01 in decisions D-GM-103 to D-GM-106"])
    assert.deepEqual(agreed(`Plan: ${line}`), { plans: [], decisions: ["D-GM-103", "D-GM-104", "D-GM-106"], wrong: [], reason: "" }, `${line}: 105 was never used`);
  assert.deepEqual(said("Plan: D-GM-104, D-GM-102 and D-GM-104"), ["D-GM-102", "D-GM-104"]);
  assert.deepEqual(said("Plan: D-GM-100"), ["D-GM-100"], "one replaced since was still the plan");
  assert.deepEqual(said("- Plan:", "  - D-GM-101", "  - D-GM-102"), ["D-GM-101", "D-GM-102"]);
  assert.deepEqual(said("- Plan: D-GM-101", "  - D-GM-102", "  - See D-GM-103 for why"), ["D-GM-101", "D-GM-102"]);
  for (const line of ["D-GM-101 to 2027-01-01", "D-GM-101-2027-01-01", "D-GM-101 - 2027-01-01"]) assert.deepEqual(agreed(`Plan: ${line}`), { plans: [], decisions: ["D-GM-101"], wrong: [], reason: "" }, `${line}: a day is no end of a run`);
  for (const line of ["as agreed in [D-GM-101](../decisions/uplink.md)", "see D-GM-101", "agreed 2027-01-01, D-GM-101", "approved on the ask page, D-GM-101", "Decisions: D-GM-101", "(D-GM-101)", "docs/log/decisions/uplink.md, D-GM-101", "D-GM-101, not D-GM-102"])
    assert.deepEqual(agreed(`Plan: ${line}`), { plans: [], decisions: ["D-GM-101"], wrong: [], reason: "" }, line);
  assert.deepEqual(said("Plan: [the move](../decisions/uplink.md#D-GM-101)"), ["D-GM-101"]);
  assert.deepEqual(agreed("Runbook: D-GM-101").decisions, [], "a runbook is a doc");
  const inRow = chunkPlan(repo({ files: { [DECISIONS]: decided(["101"]), [DONE]: done(row("CH-01", { status: "Done", detail: "Built 2027-01-01, #8.<br>• Plan: D-GM-101" })) } }).project(), "CH-01");
  assert.deepEqual([inRow.decisions, inRow.wrong], [["D-GM-101"], []]);
});

test("a decision that is not in the log is said, and one beside a doc or a reason is only its words", () => {
  const gone = `${NOTES} names D-GM-999 in its plan, which is not in the decisions log`;
  assert.deepEqual(agreed("Plan: D-GM-999"), { plans: [], decisions: [], wrong: [gone], reason: "" });
  assert.deepEqual(agreed("Plan: D-GM-104 to D-GM-999").wrong, [gone]);
  assert.deepEqual(agreed("Plan: [D-GM-999](../decisions/uplink.md)"), { plans: [], decisions: [], wrong: [gone], reason: "" });
  assert.match(agreed("Plan: [the log](../decisions/uplink.md)").wrong.join(), /names the decisions log as its plan, and not which decision/);
  for (const line of ["TBD, see D-GM-101", "to be written once D-GM-101 is settled", "not yet; D-GM-101 says we wait"]) {
    const { decisions, wrong } = agreed(`Plan: ${line}`);
    assert.deepEqual([decisions, wrong], [[], [`${NOTES} mentions D-GM-101 in its plan, after other words: if the plan was agreed in it, start with it, as "Plan: D-GM-101"`]], line);
  }
  for (const line of ["docs/a.md. The words follow D-GM-102", "docs/a.md, replaces D-GM-102", "[the move](../../a.md), waits on D-GM-102"])
    assert.deepEqual(agreed(`Plan: ${line}`), { plans: ["docs/a.md"], decisions: [], wrong: [], reason: "" }, `${line}: agreed in nothing`);
  assert.match(agreed("Plan: D-GM-101-move.md").wrong.join(), /names "D-GM-101-move\.md" as its plan, which is no Markdown doc/, "a name that holds an ID is a doc's");
  assert.deepEqual(found({ "docs/log/decisions/move.md": plan("Move", "Done"), [NOTES]: note("CH-02", "Plan: [the move](../decisions/move.md)") }).plans, ["docs/log/decisions/move.md"], "a plan beside the log is no log");
  assert.deepEqual(agreed("Plan: D-GM-101, docs/gone.md").wrong, [`${NOTES} names "docs/gone.md" as its plan, which is no Markdown doc of this project`]);
  assert.deepEqual(agreed("Plan: docs/a.md, agreed in D-GM-101"), { plans: ["docs/a.md"], decisions: ["D-GM-101"], wrong: [], reason: "" });
  assert.deepEqual(agreed("Plan: docs/a.md, agreed in D-GM-999").wrong, []);
  assert.deepEqual(agreed("Plan: none, one change, agreed in D-GM-101"), { plans: [], decisions: [], wrong: [], reason: "one change, agreed in D-GM-101" });
});

test("decisions pass wf ready and wf done, and wf plan and a lane name them", () => {
  const files = { [DECISIONS]: decided(["102", "101"]), [NOTES]: note("CH-02", "Plan: D-GM-101 to D-GM-102") };
  for (const mode of ["suggest", "mandatory"]) for (const phase of ["ready", "done"])
    assert.deepEqual(track(repo({ files }), mode, phase), ["OK   the chunk's work beyond its stories is planned: agreed in D-GM-101, D-GM-102"]);
  assert.deepEqual(print(files, ["CH-02"]), { code: 0, out: ["CH-02 was agreed in D-GM-101, D-GM-102"], err: [] });
  const half = { ...files, [NOTES]: note("CH-02", "Plan: D-GM-101, D-GM-999"), "docs/runbooks/ch-02-go.md": "# Go\n" };
  assert.deepEqual(print(half, ["CH-02"]), { code: 1, out: ["CH-02 was agreed in D-GM-101", "1 runbook of CH-02: docs/runbooks/ch-02-go.md", `${NOTES} names D-GM-999 in its plan, which is not in the decisions log`], err: [] });
  assert.equal(print({ ...files, "docs/plans/ch-02-a.md": plan("A", "Done") }, ["CH-02"]).out.at(-1), "CH-02 was agreed in D-GM-101, D-GM-102");
  const lanes = { [ORDER]: order(row("CH-02-fe"), row("CH-02-be")), [DECISIONS]: decided(["101"]), [NOTES]: "# uplink\n\n### CH-02-fe\n\nPlan: D-GM-101\n\n### CH-02-be\n\nPlan: none, stories only\n" };
  assert.deepEqual(print(lanes, ["CH-02"]), { code: 0, out: ["CH-02-fe was agreed in D-GM-101", "CH-02-be has no plan: stories only"], err: [] });
});

test("wf done asks again under suggest when nothing was written of a plan, and not once something is", () => {
  const asked = (files, mode = "suggest") => track(repo({ files }), mode, "done").filter((line) => line.startsWith("ASK"));
  assert.match(asked({}).join("\n"), /^ASK {2}Nothing says whether this chunk was planned\. Did it take several pull requests, .*it was not, tell the owner, and write "Plan: none, <why it had none>" there\. If not, write "Plan: none, <why it needed none>" there\.$/);
  assert.match(asked({ "docs/runbooks/ch-02-go.md": "# Go\n" })[0], /Nothing says.*If docs\/runbooks\/ch-02-go\.md is its plan/, "a runbook alone is no answer");
  for (const line of ["Plan: none, only stories", "Plan: docs/gone.md"]) assert.deepEqual(asked({ [NOTES]: note("CH-02", line) }), [], line);
  assert.deepEqual([asked({}, "mandatory"), asked({}, "off")], [[], []]);
});

test("a quick change and a follow-up are asked at the start, and never held", () => {
  const small = /^ASK {2}Does this work change a live system, .*Then name the runbook it follows in the pull request, or offer the owner a short plan first/;
  for (const args of [["quick"], ["chunk", "CH-01", "--follow-up"]]) {
    for (const mode of ["suggest", "mandatory"]) {
      const lines = track(repo(), mode, "ready", args);
      assert.match(lines.at(-1), small, `${args} ${mode}`);
      assert.doesNotMatch(lines.join("\n"), /FAIL|Does this chunk/);
      assert.doesNotMatch(track(repo(), mode, "done", args).join("\n"), /FAIL|ASK/);
    }
    assert.doesNotMatch(track(repo(), "off", "ready", args).join("\n"), /ASK/);
  }
  assert.doesNotMatch(track(repo(), "suggest", "ready").join("\n"), /Does this work /, "an open chunk has its own question");
});

test("a plan goes in its area's plans folder, or docs/plans for no one area", () => {
  const folder = (area, config = {}) => plansFolder(repo({ files: { [ORDER]: order(row("CH-02").replace("| uplink |", `| ${area} |`)) }, config }).project(), "CH-02");
  assert.deepEqual(["uplink", "Uplink", "[uplink](build-order/uplink.md)", "None", "", "uplink, app", "nope"].map((area) => folder(area)), ["docs/uplink/plans/", "docs/uplink/plans/", "docs/uplink/plans/", ...Array(4).fill("docs/plans/")]);
  assert.equal(folder("uplink", { areas: [{ id: "uplink", prefix: "GM" }] }), "docs/plans/", "an area with no folder");
  const start = performance.now();
  assert.equal(folder(`[${"](".repeat(40_000)}`), "docs/plans/");
  assert.ok(performance.now() - start < 1000, "a crafted cell stalls nothing");
  const lanes = repo({ files: { [ORDER]: order(row("CH-02-fe"), row("CH-02-be")) } }).project();
  assert.deepEqual(["CH-02", "CH-02-fe", "CH-99"].map((chunk) => plansFolder(lanes, chunk)), ["docs/uplink/plans/", "docs/uplink/plans/", "docs/plans/"]);
});
