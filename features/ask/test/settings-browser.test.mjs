// A settings page in a real browser: rows open in place, a switch brings what
// it needs, what will change keeps up, and what is sent is only what changed.

import assert from "node:assert/strict";
import { test } from "node:test";

import { click, example, js, openPage, press, theBrowser, type, until } from "./fixtures/page-browser.mjs";

const open = (id) => js(`document.querySelector("#q-${id}").classList.contains("open")`);
const flip = (id) => click(`#q-${id} [role="switch"]`);
const pick = (id, value) => click(`#q-${id} input[value="${value}"]`);
const changes = () => js(`[...document.querySelectorAll(".change-rows li b")].map((el) => el.textContent)`);
const send = () => js(`document.querySelector("footer.commit .btn.primary").textContent.replace(/Ctrl.*/, "")`);

test("the page opens on the row asked for, with nothing to change and no list of questions", async () => {
  await openPage(example("settings"));
  assert.equal(await open("review"), true);
  assert.equal(await open("app"), false);
  assert.deepEqual(await changes(), []);
  assert.equal(await send(), "Keep it as it is");
  assert.deepEqual(await js(`[...document.querySelectorAll("#q-review .set-opt")].map((el) => [...el.querySelectorAll(".set-tag")].map((t) => t.textContent))`), [["Now", "Default"], ["★ Recommended"], []]);
  // A closed row's controls take no focus.
  assert.equal(await js(`getComputedStyle(document.querySelector("#q-app .set-fold")).visibility`), "hidden");
});

test("a switch turns on what it needs, says so in both rows, and Apply goes to what must be filled in", async () => {
  const page = await openPage(example("settings"));
  await flip("e2e");
  assert.deepEqual(await changes(), ["App driver", "End-to-end tests"]);
  assert.match(await js(`document.querySelector("#q-app .set-chips").textContent`), /On for End-to-end tests/);
  assert.match(await js(`document.querySelector("#q-e2e .set-chips").textContent`), /Turned on, with App driver/);
  assert.equal(await js(`document.activeElement === document.body || document.querySelector("#q-e2e").contains(document.activeElement)`), true);
  await until(`/End-to-end tests is on\\. App driver turned on too, as it needs it\\. 2 changes\\./.test(document.querySelector(".set-page > .sr").textContent)`, "what the switch did, said");
  await click("#q-app .set-name");
  await pick("app", "web");
  assert.equal(await js(`document.querySelector('[data-setting="app.web.url"]').hidden`), false, "web asks for its address");
  await click("footer.commit .btn.primary");
  assert.equal(await js(`document.activeElement.id`), "s-app-app.web.url");
  assert.throws(() => page.sent(), "nothing was sent");
  await type(`[id="s-app-app.web.url"]`, "http://localhost:3000/");
  assert.equal(await send(), "Apply 4 changes");
  await click("footer.commit .btn.primary");
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  assert.deepEqual(page.sent().answers, { app: { fields: { "app.kind": "web", "app.web.url": "http://localhost:3000/" } }, e2e: { fields: { "features.e2e": "on" } } });
});

test("Undo on a change, Use it, and Ctrl+Z each put things back or in place, and the rows stay where they are", async () => {
  await openPage(example("settings"));
  const top = () => js(`Math.round(document.querySelector("#q-app").getBoundingClientRect().top)`);
  const before = await top();
  await click("#q-review .set-why .link", "Use it");
  assert.deepEqual(await changes(), ["Review on every pull request"]);
  assert.equal(await js(`document.querySelector("#q-review .set-opt input:checked").value`), "light");
  assert.equal(await top(), before, "a pick moves nothing below it");
  await click(".change-rows .link", "Undo");
  assert.deepEqual(await changes(), []);
  await click(".set-lead .btn", "Use 1 recommendation");
  assert.deepEqual(await changes(), ["Review on every pull request"]);
  await press("z", { ctrl: true });
  assert.deepEqual(await changes(), []);
});

test("typing keeps what is typed, says what is wrong, and empty is said as empty", async () => {
  await openPage(example("settings"));
  await flip("e2e");
  const field = `[id="s-e2e-e2e.journeysPerAgent"]`;
  await js(`document.querySelector('${field}').focus(), null`);
  // What is no number stays as it was typed, and is still wrong after an undo or a reload.
  await type(field, "abc");
  await pick("review", "deep");
  await js(`document.activeElement.blur(), null`);
  await press("z", { ctrl: true });
  assert.equal(await js(`document.querySelector('${field}').value`), "abc");
  assert.match(await js(`document.querySelector("#q-e2e .field-err").textContent`), /A number/);
  assert.ok(!(await changes()).includes("Journeys for one tester"));
  await type(field, "0");
  assert.equal(await js(`document.querySelector('${field}').getAttribute("aria-invalid")`), "true");
  assert.match(await js(`document.querySelector("#q-e2e .field-err").textContent`), /At least 1/);
  await type(field, "12");
  assert.equal(await js(`document.querySelector('${field}').value`), "12");
  assert.ok((await changes()).includes("Journeys for one tester"));
});

test("on a narrow window the page keeps to its width, and the footer's count leads to what will change", async () => {
  await openPage(example("settings"), { width: 400, height: 800 });
  await pick("review", "deep");
  assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth`), "nothing reaches past the window");
  await click(".to-changes", "1 change");
  assert.equal(await js(`document.activeElement.textContent`), "What will change");
});

/** A key as the keyboard sends it, with what the browser does for it. */
async function key(name, modifiers = 0) {
  const code = { ArrowDown: 40, Enter: 13 }[name];
  for (const kind of ["keyDown", "keyUp"]) await theBrowser().command("Input.dispatchKeyEvent", { type: kind, key: name, code: name, windowsVirtualKeyCode: code, modifiers, ...(name === "Enter" && kind === "keyDown" ? { text: "\r" } : {}) });
}

test("the keyboard: arrows pick, Enter opens a row and never goes to Apply, and E and Shift+E open and close every row", async () => {
  await openPage(example("settings"));
  await js(`document.querySelector("#q-review .set-opt input:checked").focus(), null`);
  await key("ArrowDown");
  assert.equal(await js(`document.activeElement.value`), "light", "the next choice, not the next row");
  await key("Enter");
  assert.equal(await js(`document.activeElement.value`), "light", "Enter on a choice goes nowhere");
  await js(`document.querySelector("#q-app").focus(), null`);
  await press("J");
  assert.equal(await js(`document.activeElement.id`), "q-e2e");
  assert.notEqual(await js(`getComputedStyle(document.activeElement).outlineStyle`), "none", "where the focus is shows");
  await key("Enter");
  assert.equal(await open("e2e"), true);
  await press("E");
  assert.deepEqual([await open("review"), await open("git")], [false, false]);
  await press("e");
  assert.deepEqual([await open("review"), await open("git")], [true, true]);
});

test("the page ends where its rows do, opens on a row far down in view, and a reload keeps the rows as they were", async () => {
  const far = example("settings");
  far.open = "git";
  far.features.splice(1, 0, ...Array.from({ length: 12 }, (_, i) => ({ id: `extra${i}`, text: `Extra ${i}`, group: "Features", fields: Array.from({ length: 6 }, (__, n) => ({ id: `extra${i}.s${n}`, label: `Setting ${n}`, help: "A line of help." })) })));
  await openPage(far, { height: 700 });
  const box = `document.querySelector("#q-git").getBoundingClientRect()`;
  await until(`${box}.top >= 0 && ${box}.top < innerHeight`, "the row asked for in view");
  assert.ok(await js(`document.documentElement.scrollHeight - (${box}.bottom + scrollY) < 200`), "no blank page below the last row");
  await click("#q-git .set-name");
  await click("#q-app .set-name");
  await js(`location.reload(), null`);
  await new Promise((r) => setTimeout(r, 300));
  await until(`document.querySelector("footer.commit") !== null`, "the page again");
  assert.deepEqual([await open("git"), await open("app")], [false, true]);
});

test("a second send with a change taken back does not say the first is undone", async () => {
  await openPage(example("settings"));
  await pick("review", "light");
  await click("footer.commit .btn.primary");
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  await click(".receipt .btn", "Back to the settings");
  await click(".change-rows .link", "Undo");
  assert.equal(await send(), "Keep it as it is");
  await click("footer.commit .btn.primary");
  await until(`/may be in the config already/.test(document.querySelector(".receipt").textContent)`, "what the second send does not do");
});

test("the agent's answer leaves a field being typed in where it is, and the word of it leads to its row", async () => {
  const { addAsk, addMore, moreBlocks } = await import("../lib/life/more.mjs");
  const { view, spec } = await openPage(example("settings"));
  addAsk(view, spec, { question: "app", kind: "more", text: "What fits this project?" });
  await click("#q-git .set-name");
  await js(`document.querySelector('[id="s-git-commits.subject"]').focus(), null`);
  // The page learns what is there from its first poll; only what comes after that is news.
  await until(`document.querySelector("#q-app .more-thread").children.length`, "the ask on the page", 9000);
  addMore(view, spec, "app", moreBlocks({ md: "A web app, from your package.json." }, {}));
  await until(`/answered under App driver/.test(document.querySelector(".toast").textContent)`, "word of the answer", 9000);
  assert.equal(await open("app"), false, "nothing opened above the field");
  assert.equal(await js(`document.activeElement.id`), "s-git-commits.subject");
  await click(".toast button", "Show it");
  assert.equal(await open("app"), true);
});
