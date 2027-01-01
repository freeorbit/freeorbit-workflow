// Setting a new project up, in a real browser: the settings' own pages, begun with what the repository shows. What to
// check first, what must be filled in, the last look, and what is sent, which is only what the person changed.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { settingsSpec, statesOf } from "../../config/lib/settingspage.mjs";
import { answerProblems } from "../../setup/lib/init.mjs";
import { initAnswers, setupSpec } from "../../setup/lib/setuppage.mjs";
import { addMore } from "../lib/life/more.mjs";
import { click, js, openPage, press, theBrowser, type, until } from "./fixtures/page-browser.mjs";

const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** The page of a new project: a git folder with a README, of a person git knows by `name`, and one folder in apps/ for each of `parts`. */
function setup({ name = "Ana Silva", parts = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-setup-page-"));
  roots.push(root);
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.name", name);
  git("config", "user.email", name ? "ana@example.com" : "");
  writeFileSync(join(root, "README.md"), "# Acme Notes\n");
  for (const part of parts) mkdirSync(join(root, "apps", part), { recursive: true });
  return setupSpec(root, "2027-01-01T10:00:00Z");
}

const PROJECT = `[id="s-project-project"]`;
const cell = (field, row, column) => `[id="s-project-${field}-${row}-${column}"]`;
const person = (n) => `[data-setting="people"] .set-item:nth-child(${n})`;
const text = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).innerText`);
const value = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).value`);
const focused = () => js(`document.activeElement.id`);
const shownPage = () => js(`document.querySelector('.set-side [aria-current="page"] span').textContent`);
const goTo = (name) => click(".set-side a", name);
const sendBtn = "footer.commit .btn.primary";
const primary = () => js(`document.querySelector("${sendBtn}").textContent.replace(/Ctrl.*/, "")`);
const looking = () => js(`document.querySelector(".set-look").open`);
const LOOK = ".set-look .btn.primary";
/** What is said to be wrong, where a person can see it. */
const errors = () => js(`[...document.querySelectorAll(".field-err")].filter((e) => e.getClientRects().length).map((e) => e.textContent).filter(Boolean)`);
const changes = () => js(`[...document.querySelectorAll(".set-changes .change-name")].map((e) => e.textContent)`);
const leaveField = () => js(`document.activeElement.blur(), null`);
const receipt = () => until(`!document.querySelector(".receipt").hidden`, "the receipt");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const labelOf = (spec, id) => spec.questions.flatMap((q) => q.fields).find((f) => f.id === id).label;
/** Load the page again, once its draft is kept. */
async function reload() {
  await wait(400);
  await js(`window.before = true, null`);
  await js(`location.reload(), null`);
  await wait(200);
  await until(`!window.before && document.querySelector("footer.commit") !== null`, "the page again");
}
/** Check it all, and say yes. */
async function checkAndSend() {
  await click(sendBtn);
  assert.equal(await looking(), true);
  await click(LOOK);
  await receipt();
}

test("a new project starts at what to check first, each with where it was seen and a way to it", async () => {
  await openPage(setup());
  assert.equal(await shownPage(), "Start here");
  assert.deepEqual(await js(`[...document.querySelectorAll('.set-pane [data-group="first"] li')].map((li) => li.querySelector("b").textContent)`), ["Project name", "People on the project", "Parts of the product", "What kind of project this is", "AI coding tools the team uses"]);
  const said = await text('.set-pane [data-group="first"]');
  for (const words of ["Acme Notes From README.md", "Ana Silva From your git settings", "An example name: change it, or add more parts", "Claude Code"]) assert.ok(said.includes(words), words);
  assert.match(await text(".set-pane"), /Nothing is written until you have checked it all/);
  assert.match(await text("footer.commit"), /Not set up yet/);
  assert.equal(await primary(), "Check and set up");
  assert.deepEqual(await changes(), [], "what was found is no change of the person's");
  await click(`[aria-label="Change Project name"]`);
  assert.equal(await shownPage(), "Project and people");
  assert.equal(await focused(), "s-project-project");
  assert.match(await text(`[data-setting="project"] .set-head`), /From README\.md/, "where it was seen is at the setting too");
  await type(PROJECT, "Acme Two");
  assert.match(await text(`[data-setting="project"] .set-head`), /You changed this/);
  assert.deepEqual(await changes(), ["Project name"]);
  await goTo("Start here");
  assert.match(await text('.set-pane [data-group="first"]'), /Acme Two/);
  assert.doesNotMatch(await text('.set-pane [data-group="first"]'), /From README\.md/, "what was typed was not seen there");
});

test("nothing is said to be wrong before sending is tried, and what is missing is gone to after, one at a time", async () => {
  const page = await openPage(setup());
  await goTo("Project and people");
  await type(PROJECT, "");
  await click(`[data-setting="people"] .btn`, "Add a person");
  assert.deepEqual(await errors(), []);
  assert.doesNotMatch(await text("footer.commit"), /to fill in/);
  await goTo("Start here");
  await click(sendBtn);
  assert.equal(await looking(), false, "nothing to look over while something is missing");
  assert.equal(await shownPage(), "Project and people");
  assert.equal(await focused(), "s-project-project");
  assert.deepEqual(await errors(), ["Needed.", "Needed."], "the project's name, and the second person's");
  await type(PROJECT, "Acme");
  await click(sendBtn);
  assert.equal(await focused(), "s-project-people-1-name");
  await type(cell("people", 1, "name"), "Fen");
  assert.deepEqual(await errors(), []);
  await click(sendBtn);
  assert.equal(await looking(), true);
  assert.throws(() => page.sent(), "nothing is sent yet");
});

test("once sending was tried, the line beside the button says at once how much is left to fill in", async () => {
  await openPage(setup());
  await goTo("Project and people");
  await type(PROJECT, "");
  assert.doesNotMatch(await text("footer.commit"), /to fill in/);
  await click(sendBtn);
  assert.match(await text("footer.commit"), /1 to fill in/);
});

test("where git does not say who the person is, their name is asked for before anything is sent", async () => {
  await openPage(setup({ name: "" }));
  await click(sendBtn);
  assert.equal(await looking(), false, "a person with no name is no one to set up for");
  assert.equal(await focused(), "s-project-people-0-name");
  assert.deepEqual(await errors(), ["Needed."]);
});

test("a second person is given roles, a role nobody holds is said, and one removed comes back with undo", async () => {
  const page = await openPage(setup());
  const roleBoxes = () => js(`[...document.querySelectorAll('[data-setting="people"] fieldset.set-cell')].filter((e) => e.getClientRects().length).length`);
  await goTo("Project and people");
  assert.equal(await roleBoxes(), 0, "one person holds every role, so none is asked");
  await click(`[data-setting="people"] .btn`, "Add a person");
  assert.equal(await focused(), "s-project-people-1-name");
  assert.equal(await roleBoxes(), 2);
  await type(cell("people", 1, "name"), "Fen");
  await js(`document.querySelector('${cell("people", 1, "email")}').focus(), null`);
  await type(cell("people", 1, "email"), "nope");
  assert.deepEqual(await errors(), [], "not while it is typed");
  await leaveField();
  assert.deepEqual(await errors(), ["An email address."]);
  await type(cell("people", 1, "email"), "fen@example.com");
  await click(`${person(2)} input[value="developer"]`);
  assert.deepEqual(await js(`[...document.querySelectorAll('${person(1)} .set-boxes input:checked')].map((e) => e.value)`), ["owner", "designer", "developer", "reviewer"], "the first keeps every role until some are taken");
  await click(`${person(1)} input[value="owner"]`);
  assert.deepEqual(await errors(), ["Nobody has Owner. Tick it for somebody: one person may have several."]);
  await click(`${person(1)} input[value="owner"]`);
  await click(`${person(1)} input[value="developer"]`);
  assert.deepEqual(await errors(), []);
  // With two people, each question goes to whoever has the role, which is set with the second.
  assert.deepEqual((await changes()).sort(), ["people", "team"].map((id) => labelOf(page.spec, id)).sort());
  await click(`${person(2)} .set-gone`);
  assert.equal(await js(`document.querySelectorAll('[data-setting="people"] .set-item').length`), 1);
  assert.equal(await roleBoxes(), 0);
  assert.deepEqual(await changes(), ["people"].map((id) => labelOf(page.spec, id)).filter((_, i) => i < 1), "and goes back with them");
  await leaveField();
  await press("z", { ctrl: true });
  assert.equal(await value(cell("people", 1, "email")), "fen@example.com");
  await checkAndSend();
  assert.deepEqual(page.sent().answers, { project: { fields: { people: [{ name: "Ana Silva", email: "ana@example.com", roles: ["owner", "designer", "reviewer"] }, { name: "Fen", email: "fen@example.com", roles: ["developer"] }], team: "team" } } });
});

test("a new person's empty fields are not said to be wrong, whatever was left in the one before", async () => {
  await openPage(setup());
  await goTo("Project and people");
  await click(`[data-setting="people"] .btn`, "Add a person");
  await leaveField();
  assert.deepEqual(await errors(), ["Needed."], "one left empty is");
  await click(`${person(2)} .set-gone`);
  await click(`[data-setting="people"] .btn`, "Add a person");
  assert.deepEqual(await errors(), []);
  await leaveField();
  await press("z", { ctrl: true });
  await click(`[data-setting="people"] .btn`, "Add a person");
  assert.deepEqual(await errors(), [], "after an undo too");
});

test("a part's prefix and folder follow its name until they are typed, and a part may be of its own kind", async () => {
  const page = await openPage(setup());
  await goTo("Project and people");
  const at = (row, column) => value(cell("areas", row, column));
  await type(cell("areas", 0, "id"), "web-app");
  assert.deepEqual([await at(0, "prefix"), await at(0, "docs")], ["WA", "docs/web-app"]);
  await type(cell("areas", 0, "docs"), "docs/site");
  await type(cell("areas", 0, "id"), "shop");
  assert.deepEqual([await at(0, "prefix"), await at(0, "docs")], ["SHO", "docs/site"]);
  assert.equal(await js(`document.querySelector('${cell("areas", 0, "kind")}').selectedOptions[0].textContent`), "The same as the project");
  await click(`[data-setting="areas"] .btn`, "Add a part");
  await type(cell("areas", 1, "id"), "feeds");
  await js(`(() => { const el = document.querySelector('${cell("areas", 1, "kind")}'); el.value = "data-pipeline"; el.dispatchEvent(new Event("change", { bubbles: true })); return null; })()`);
  await click(sendBtn);
  assert.match(await text(".set-look"), /feeds · FEE · docs\/feeds · Data pipeline/);
  await click(LOOK);
  await receipt();
  assert.deepEqual(page.sent().answers.project.fields.areas, [{ id: "shop", prefix: "SHO", docs: "docs/site" }, { id: "feeds", prefix: "FEE", docs: "docs/feeds", kind: "data-pipeline" }]);
});

test("the parts found in apps/ are there to begin with", async () => {
  await openPage(setup({ parts: ["api", "web"] }));
  assert.match(await text('.set-pane [data-group="first"]'), /api, web From the folders in apps\//);
});

test("the last look says everything once more and what happens next, with a way back to each", async () => {
  const page = await openPage(setup());
  await click('[data-key="switch-release"]');
  await goTo("Code review");
  await click('[data-setting="review.gates.pr"] input[value="light"]');
  await click(sendBtn);
  assert.equal(await js(`document.querySelector(".set-look h2").textContent`), "Set up the project");
  assert.equal(await js(`document.querySelector("${LOOK}").textContent`), "Set up the project");
  const facts = await js(`Object.fromEntries([...document.querySelectorAll(".set-look dl .set-said")].map((el) => [el.querySelector("dt").textContent, el.querySelector("dd").textContent]))`);
  assert.deepEqual([facts["Project name"], facts["People on the project"], facts["Parts of the product"], facts["What kind of project this is"], facts["AI coding tools the team uses"]], ["Acme Notes", "Ana Silva · ana@example.com", "app · APP · docs/app", "App", "Claude Code"]);
  assert.match(facts["Turned on"], /Code review/);
  assert.match(facts["Turned off"], /Releases/);
  const said = await text(".set-look");
  for (const words of ["Code review", "Light", "What happens next", "Nothing is committed or pushed.", "Finished work goes into your main branch"]) assert.ok(said.includes(words), words);
  // Each way back closes it, and goes to where that is changed.
  const back = async (label) => { if (!(await looking())) await click(sendBtn); await click(`.set-look [aria-label="Change ${label}"]`); assert.equal(await looking(), false, label); };
  await back("Project name");
  assert.equal(await focused(), "s-project-project");
  await back("People on the project");
  assert.equal(await focused(), "s-project-people-0-name");
  await back("Turned on");
  assert.equal(await shownPage(), "Start here");
  await back(labelOf(page.spec, "review.gates.pr"));
  assert.equal(await shownPage(), "Code review");
  await click(sendBtn);
  await click(".set-look .btn", "Keep editing");
  assert.equal(await looking(), false);
  assert.throws(() => page.sent(), "looking sends nothing");
});

/** A real press of the mouse on an element, `count` clicks of it, as a double click sends them. */
async function mouse(selector, count) {
  const { x, y } = JSON.parse(await js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
  for (let n = 1; n <= count; n++) for (const kind of ["mousePressed", "mouseReleased"]) await theBrowser().command("Input.dispatchMouseEvent", { type: kind, x, y, button: "left", clickCount: n });
}
/** Ctrl+Enter pressed and held for as many repeats, then let go. */
async function ctrlEnter(repeats = 0) {
  const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 };
  for (let n = 0; n <= repeats; n++) await theBrowser().command("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key, autoRepeat: n > 0 });
  await theBrowser().command("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

test("a double click, or Ctrl+Enter held, opens the last look and never sends unseen; pressed again, it sends", async () => {
  const page = await openPage(setup());
  await mouse(sendBtn, 2);
  await wait(200);
  assert.equal(await looking(), true);
  assert.throws(() => page.sent());
  await click(".set-look .btn", "Keep editing");
  await ctrlEnter(5);
  await wait(200);
  assert.equal(await looking(), true);
  assert.throws(() => page.sent());
  await ctrlEnter();
  await receipt();
  assert.deepEqual(page.sent().answers, {});
});

test("a reload keeps the page shown, the groups open on it, and what was typed", async () => {
  await openPage(setup());
  await goTo("Project and people");
  await type(PROJECT, "Acme Two");
  await js(`document.querySelector('details[data-group="decide"]').open = true, null`);
  await wait(100);
  await reload();
  assert.equal(await shownPage(), "Project and people");
  assert.equal(await js(`document.querySelector('details[data-group="decide"]').open`), true);
  assert.equal(await js(`document.querySelector('details[data-group="roles"]').open`), false);
  assert.equal(await value(PROJECT), "Acme Two");
  assert.ok(await js(`[...document.querySelectorAll(".notice")].some((e) => e.getClientRects().length && /Restored your draft/.test(e.textContent))`), "it says so");
  assert.deepEqual(await errors(), []);
});

test("a discarded draft is the start again, and its Undo brings the draft back", async () => {
  await openPage(setup());
  await goTo("Project and people");
  await type(PROJECT, "Acme Two");
  await type(cell("people", 0, "name"), "Bo");
  await reload();
  await click(".notice .btn", "Discard");
  assert.deepEqual([await value(PROJECT), await value(cell("people", 0, "name"))], ["Acme Notes", "Ana Silva"]);
  assert.deepEqual(await changes(), []);
  await click(".toast button", "Undo");
  assert.deepEqual([await value(PROJECT), await value(cell("people", 0, "name"))], ["Acme Two", "Bo"]);
});

test("with nothing changed nothing is sent but the yes, and a set-up takes what was found", async () => {
  const page = await openPage(setup());
  await checkAndSend();
  assert.match(await text(".receipt"), /Sent to the agent[\s\S]*sets the project up once you agree/);
  assert.deepEqual(page.sent().answers, {});
  const { answers, gaps } = initAnswers(page.spec, page.sent().answers, "v9.9.9");
  assert.deepEqual([gaps, answerProblems(answers), answers.project], [[], [], "Acme Notes"]);
});

test("what is sent is what was changed, and a set-up takes it", async () => {
  const page = await openPage(setup());
  await click('[data-key="switch-release"]');
  await goTo("Project and people");
  await type(PROJECT, "Acme Two");
  await click('[data-setting="ai.tools"] input[value="codex"]');
  await goTo("Code review");
  await click('[data-setting="review.gates.pr"] input[value="light"]');
  await checkAndSend();
  assert.deepEqual(page.sent().answers, { review: { fields: { "review.gates.pr": "light" } }, release: { fields: { "features.release": "off" } }, project: { fields: { project: "Acme Two", "ai.tools": ["claude", "codex"] } } });
  const said = await text(".receipt ol");
  for (const words of ["Acme Two", "Claude Code, Codex", "Light"]) assert.ok(said.includes(words), words);
  const { answers, gaps } = initAnswers(page.spec, page.sent().answers, "v9.9.9");
  assert.deepEqual([gaps, answerProblems(answers), answers.project, answers.plugins.includes("release"), answers.config.review.gates.pr], [[], [], "Acme Two", false, "light"]);
  // More can be changed after, and is checked again the same way.
  await click(".receipt .btn", "Back to the settings");
  assert.equal(await primary(), "Check and send again");
});

test("each page keeps to a narrow window, its groups open and a second person on it, and so does the last look", async () => {
  await openPage(setup(), { width: 400, height: 800 });
  const fits = () => js(`document.documentElement.scrollWidth <= innerWidth`);
  const shown = (selector) => js(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((e) => e.getClientRects().length > 0)`);
  assert.equal(await shown(".set-side a"), false, "the list of pages is put away");
  await click(".set-pages-btn");
  assert.equal(await shown(".set-side a"), true);
  assert.ok(await fits(), "the list of pages");
  const names = await js(`[...document.querySelectorAll(".set-side a > span:first-child")].map((e) => e.textContent)`);
  for (const name of names) {
    await goTo(name);
    assert.equal(await shown(".set-side a"), false, "a page picked puts the list away");
    if (name === "Project and people") await click(`[data-setting="people"] .btn`, "Add a person");
    await js(`document.querySelector(".set-more-head .link")?.click(), null`);
    assert.ok(await fits(), name);
  }
  await goTo("Project and people");
  await type(cell("people", 1, "name"), "Fen");
  await click(sendBtn);
  assert.equal(await looking(), true);
  assert.ok(await js(`(() => { const r = document.querySelector(".set-look").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()`), "the last look");
});

test("a new project has the pages the settings have later, in the same order and under the same headings", async () => {
  const list = () => js(`[...document.querySelectorAll(".set-side h2, .set-side a > span:first-child")].map((e) => e.textContent)`);
  await openPage(setup());
  const [start, ...first] = await list();
  await openPage(settingsSpec(DEFAULTS, statesOf(DEFAULTS, null)));
  const [overview, ...later] = await list();
  assert.deepEqual([start, overview], ["Start here", "Overview"]);
  assert.deepEqual(first, later);
  assert.ok(first.length > 12, "every page is there");
});

test("J and K go from page to page, and no key sets a project up or changes a setting", async () => {
  const page = await openPage(setup());
  await press("J");
  assert.equal(await shownPage(), "Project and people");
  await leaveField();
  for (const key of ["r", "R", "d", "1", "x", "Enter"]) await press(key);
  assert.deepEqual(await changes(), []);
  assert.equal(await looking(), false);
  await press("K");
  assert.equal(await shownPage(), "Start here");
  assert.throws(() => page.sent());
});

test("what the agent suggests, taken at once, leaves what the person typed", async () => {
  const { view, spec } = await openPage(setup());
  await goTo("Project and people");
  await type(PROJECT, "Acme");
  await goTo("Start here");
  addMore(view, spec, "app", { recommend: [{ row: "app", id: "features.app", value: "on", why: "x" }, { row: "review", id: "review.gates.pr", value: "light", why: "x" }] });
  await until(`document.querySelectorAll('[data-group="recommended"] li').length >= 2`, "the suggestions", 9000);
  assert.deepEqual(await changes(), ["Project name"], "nothing is picked by itself");
  await click('[data-key="rec-all"]');
  assert.equal(await js(`document.querySelector('[data-key="switch-app"]').checked`), true);
  await goTo("Project and people");
  assert.equal(await value(PROJECT), "Acme");
});
