// A settings page in three steps, in a real browser: going on is held by what
// a step needs, a list of people grows and shrinks, a part's folder follows
// its name, and the last step shows it all and sends it.

import assert from "node:assert/strict";
import { test } from "node:test";

import { click, example, js, openPage, press, theBrowser, type, until } from "./fixtures/page-browser.mjs";

/** The settings example, with a first step that asks for a name, people, and parts. */
const setup = () => {
  const spec = example("settings");
  const roles = ["Owner", "Developer"].map((label) => ({ id: label.toLowerCase(), label, why: "Does it" }));
  return {
    ...spec, id: "setup-example", steps: true, open: undefined, notes: ["Nothing is committed."],
    features: [
      { id: "project", text: "Project", step: 1, fields: [{ id: "project", label: "Project name", must: "always" }] },
      { id: "people", text: "People", step: 1, fields: [{ id: "people", label: "People", kind: "rows", must: "always", add: "Add a person", start: { value: [{ name: "Ana" }], from: "From your git settings" }, columns: [{ id: "name", label: "Name", must: true }, { id: "email", label: "Email", shape: "email" }, { id: "roles", label: "Roles", must: true, cover: true, options: roles }] }] },
      { id: "areas", text: "Parts", step: 1, fields: [{ id: "areas", label: "Parts", kind: "rows", must: "always", add: "Add a part", start: { value: [{ id: "app", prefix: "APP", docs: "docs/app" }] }, columns: [{ id: "id", label: "Short name", must: true, unique: true }, { id: "prefix", label: "Prefix", must: true, derive: "prefix" }, { id: "docs", label: "Docs", must: true, derive: "docs" }] }] },
      ...spec.features,
    ],
  };
};
const step = () => js(`document.querySelector(".stepper [aria-current]").textContent`);
const next = () => click("footer.commit .btn.primary");
const primary = () => js(`document.querySelector("footer.commit .btn.primary").textContent.replace(/Ctrl.*/, "")`);
const errors = () => js(`[...document.querySelectorAll(".field-err")].filter((e) => e.getClientRects().length).map((e) => e.textContent).filter(Boolean)`);
const cell = (field, row, column) => `[id="s-${field}-${field}-${row}-${column}"]`;

test("a step holds what it needs, and says so only once going on was tried", async () => {
  await openPage(setup());
  assert.equal(await step(), "1This project");
  assert.equal(await primary(), "Next: Features");
  assert.deepEqual(await errors(), [], "nothing is wrong before anything was tried");
  await next();
  assert.equal(await step(), "1This project");
  assert.deepEqual(await errors(), ["Needed."]);
  assert.equal(await js(`document.activeElement.id`), "s-project-project");
  await type(`[id="s-project-project"]`, "Acme Notes");
  await next();
  assert.equal(await step(), "2Features");
  assert.equal(await js(`document.activeElement.textContent`), "Features", "the focus is on the step's heading");
  assert.match(await js(`document.title`), /Features, step 2 of 3/);
});

test("a second person is asked for a role, the first keeps every one, and a role nobody holds is said", async () => {
  const page = await openPage(setup());
  await type(`[id="s-project-project"]`, "Acme");
  assert.equal(await js(`[...document.querySelectorAll("#q-people .set-boxes")].filter((e) => e.getClientRects().length).length`), 0, "one person holds every role, so none is asked");
  await click("#q-people .btn", "Add a person");
  assert.equal(await js(`document.activeElement.id`), "s-people-people-1-name");
  await type(cell("people", 1, "name"), "Fen");
  await type(cell("people", 1, "email"), "nope");
  await next();
  assert.deepEqual(await errors(), ["An email address.", "Needed."]);
  await type(cell("people", 1, "email"), "fen@example.com");
  await click(`#q-people .set-item:nth-child(2) input[value="developer"]`);
  await click(`#q-people .set-item:nth-child(1) input[value="owner"]`);
  assert.deepEqual(await errors(), ["Nobody has Owner."]);
  await click(`#q-people .set-item:nth-child(1) input[value="owner"]`);
  // Undo brings a removed row back whole.
  await click("#q-people .set-item:nth-child(2) .set-gone");
  assert.equal(await js(`document.querySelectorAll("#q-people .set-item").length`), 1);
  await js(`document.activeElement.blur(), null`);
  await press("z", { ctrl: true });
  assert.equal(await js(`document.querySelector('${cell("people", 1, "email")}').value`), "fen@example.com");
  await next();
  await next();
  await next();
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  assert.deepEqual(page.sent().answers.people.fields.people, [{ name: "Ana", roles: ["owner", "developer"] }, { name: "Fen", email: "fen@example.com", roles: ["developer"] }]);
  assert.deepEqual(page.sent().answers.areas.fields.areas, [{ id: "app", prefix: "APP", docs: "docs/app" }], "what it started from is sent too");
});

test("a part's prefix and folder follow its name until they are typed", async () => {
  await openPage(setup());
  const value = (column) => js(`document.querySelector('${cell("areas", 0, column)}').value`);
  await type(cell("areas", 0, "id"), "web-app");
  assert.deepEqual([await value("prefix"), await value("docs")], ["WA", "docs/web-app"]);
  await type(cell("areas", 0, "docs"), "docs/site");
  await type(cell("areas", 0, "id"), "shop");
  assert.deepEqual([await value("prefix"), await value("docs")], ["SHO", "docs/site"]);
});

test("the last step shows everything with the way back, any step can be gone back to, and a reload stays on it", async () => {
  await openPage(setup());
  await type(`[id="s-project-project"]`, "Acme Notes");
  await next();
  await click(`#q-review input[value="light"]`);
  await next();
  assert.equal(await primary(), "Set up the project");
  const said = await js(`document.querySelector(".set-check").innerText`);
  for (const words of ["Acme Notes", "Ana", "app · APP · docs/app", "Code review", "Light", "Nothing is committed."]) assert.ok(said.includes(words), words);
  await js(`location.reload(), null`);
  await new Promise((r) => setTimeout(r, 300));
  await until(`document.querySelector("footer.commit") !== null`, "the page again");
  assert.equal(await step(), "3Check");
  await click(`.set-check [aria-label="Change Project name"]`);
  assert.equal(await step(), "✓This project".replace("✓", "1"));
  assert.equal(await js(`document.activeElement.id`), "s-project-project");
  await click("footer.commit .btn", "Next");
  await click("footer.commit .btn", "Back");
  assert.equal(await step(), "1This project");
});

test("each step keeps to a narrow window", async () => {
  await openPage(setup(), { width: 400, height: 800 });
  await type(`[id="s-project-project"]`, "Acme Notes");
  await click("#q-people .btn", "Add a person");
  for (const at of [1, 2, 3]) {
    await click(".stepper .step", ["This project", "Features", "Check"][at - 1]);
    assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth`), `step ${at}`);
  }
});

/** A real press of the mouse on an element, `count` clicks of it, as a double click sends them. */
async function mouse(selector, count) {
  const { x, y } = JSON.parse(await js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`));
  for (let n = 1; n <= count; n++) for (const kind of ["mousePressed", "mouseReleased"]) await theBrowser().command("Input.dispatchMouseEvent", { type: kind, x, y, button: "left", clickCount: n });
}

test("a double click, or Ctrl+Enter held, goes on one step and never sends unseen", async () => {
  const page = await openPage(setup());
  await type(`[id="s-project-project"]`, "Acme");
  await mouse("footer.commit .btn.primary", 2);
  assert.equal(await step(), "2Features");
  for (const autoRepeat of [false, true, true]) await theBrowser().command("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2, autoRepeat });
  assert.equal(await step(), "3Check");
  assert.throws(() => page.sent());
});

test("the keys stay on the step shown, an undo goes to where it shows, and a discarded draft is the start again", async () => {
  await openPage(setup());
  await type(`[id="s-project-project"]`, "Acme");
  await type(cell("people", 0, "name"), "Bo");
  await next();
  await js(`document.activeElement.blur(), null`);
  await press("J");
  assert.equal(await step(), "2Features");
  await js(`document.activeElement.blur(), null`);
  await press("z", { ctrl: true });
  assert.equal(await step(), "1This project");
  await type(`[id="s-project-project"]`, "Acme");
  await click(".stepper .step", "Check");
  await js(`document.activeElement.blur(), null`);
  await press("ArrowDown");
  assert.equal(await step(), "3Check");
  await new Promise((r) => setTimeout(r, 400));
  await js(`location.reload(), null`);
  await new Promise((r) => setTimeout(r, 300));
  await until(`document.querySelector(".notice .btn") !== null`, "the draft's notice");
  await click(".notice .btn", "Discard");
  assert.match(await js(`document.querySelector(".set-check").innerText`), /Ana/, "the person it started with is there again");
});

test("a new row says nothing is wrong yet, whatever was left in the one before it", async () => {
  await openPage(setup());
  await click("#q-people .btn", "Add a person");
  await js(`document.activeElement.blur(), null`);
  assert.deepEqual(await errors(), ["Needed."]);
  await click("#q-people .set-item:nth-child(2) .set-gone");
  await click("#q-people .btn", "Add a person");
  assert.deepEqual(await errors(), []);
  await js(`document.activeElement.blur(), null`);
  await press("z", { ctrl: true });
  await click("#q-people .btn", "Add a person");
  assert.deepEqual(await errors(), [], "after an undo too");
});

test("the features' recommendations taken at once leave what was typed in the first step", async () => {
  const { addMore } = await import("../lib/life/more.mjs");
  const { view, spec } = await openPage(setup());
  await type(`[id="s-project-project"]`, "Acme");
  await next();
  addMore(view, spec, "app", { recommend: [{ row: "project", id: "project", value: "Acme Two", why: "x" }, { row: "app", id: "features.app", value: "on", why: "x" }] });
  await until(`document.querySelectorAll("#q-app .suggested li").length === 2`, "the suggestions", 9000);
  await click(".set-lead .btn", "Pick ");
  assert.equal(await js(`document.querySelector('#q-app [role="switch"]').checked`), true);
  assert.equal(await js(`document.querySelector('[id="s-project-project"]').value`), "Acme");
});
