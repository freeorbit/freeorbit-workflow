// `wf app run` on a web app does only what a person could do (#218): a
// disabled button is not clicked, a button under something else is not
// clicked through it, and typing goes in key by key, so a field's maxlength
// holds and the page sees focus and keys as it would from a person.

import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { pages } from "../lib/page/inspector.mjs";
import { pressClick, pressType } from "../lib/page/input.mjs";
import { said, webApp } from "./fixtures/web-app.mjs";

const PAGE = `<!doctype html><title>input</title>
<style>html { scroll-behavior: smooth; }</style>
<form>
  <label>Digit <input id="digit" maxlength="1"></label>
  <button type="button" disabled onclick="seen('disabled clicked')">Disabled</button>
  <div style="position: relative; display: inline-block">
    <button type="button" onclick="seen('covered clicked')">Covered</button>
    <div style="position: absolute; inset: 0; background: white" onclick="seen('overlay clicked')"></div>
  </div>
  <button type="button" onclick="seen(event.isTrusted ? 'save by a person' : 'save by a script')">Save</button>
  <label style="position: relative">
    <input id="agree" type="checkbox" style="position: absolute; opacity: 0; width: 1px; height: 1px">
    <span>Agree to the terms</span>
  </label>
  <label>Name <input id="name" value="Old name"></label>
  <label>Size <select id="size"><option>Small</option><option>Large</option></select></label>
  <label>Locked <input id="locked" disabled></label>
  <label>Fixed <input id="fixed" readonly value="As is"></label>
  <div style="display: none"><label>Folded <input id="folded"></label></div>
  <div inert><label>Asleep <input id="asleep"></label></div>
  <label>Due <input id="due" type="date"></label>
  <label>Volume <input id="volume" type="range" value="2" min="0" max="10"></label>
  <label>Remember <input id="remember" type="checkbox"></label>
  <label>First <input id="first"></label>
  <label>Second <input id="second"></label>
  <div style="height: 2000px"></div>
  <button type="button" onclick="seen('far clicked')">Far below</button>
</form>
<form id="search" onsubmit="event.preventDefault(); seen('searched ' + document.getElementById('query').value)">
  <label>Query <input id="query"></label>
</form>
<script>
window.seen = (what) => (window.events ??= []).push(what);
const digit = document.getElementById("digit");
for (const kind of ["focus", "keydown", "input"]) digit.addEventListener(kind, () => seen(kind));
document.addEventListener("keydown", (e) => seen("key " + [e.ctrlKey && "Control", e.shiftKey && "Shift", e.key].filter(Boolean).join("+")));
document.title = "ready";
</script>`;

let app;
before(async () => {
  app = await webApp(PAGE, "ready");
});
after(() => app?.close());

/** The page's value of an expression, through the driver's own eval. */
async function read(expression) {
  const [line] = await said(() => app.commands.eval([`JSON.stringify(${expression})`]));
  return JSON.parse(line);
}

test("a long value goes in whole and in order", async () => {
  const long = "The quick brown fox jumps over the lazy dog, 0123456789. ".repeat(8);
  await said(() => app.commands.run([`type Name ${JSON.stringify(long)}`]));
  assert.equal(await read("document.getElementById('name').value"), long);
});

test("type goes in key by key: the field's maxlength holds, and the page sees focus and keys", async () => {
  await said(() => app.commands.run(['type Digit 123']));
  assert.equal(await read("document.getElementById('digit').value"), "1", "maxlength 1 keeps one digit");
  const events = await read("window.events ?? []");
  assert.ok(events.includes("focus"), `the field had focus: ${events}`);
  assert.ok(events.includes("keydown"), `a key went down: ${events}`);
});

test("click fails on a disabled button, as a person's click does nothing", async () => {
  const out = await said(() => app.commands.run(["click Disabled"]));
  assert.match(out[0], /^FAIL 1\. click Disabled: "Disabled" is disabled/, out.join("\n"));
});

test("click fails on a button something else covers, and does not reach it", async () => {
  const out = await said(() => app.commands.run(["click Covered"]));
  assert.match(out[0], /^FAIL 1\. click Covered: "Covered" is under div, so a person's click lands there/, out.join("\n"));
  assert.ok(!(await read("window.events ?? []")).includes("covered clicked"), "the covered button's handler never ran");
});

test("click presses a button as a person does, and a checkbox hidden behind its label through the label", async () => {
  const out = await said(() => app.commands.run(["click Save", "click Agree to the terms"]));
  assert.match(out.join("\n"), /ok 1\. click Save\nok 2\. click Agree to the terms/);
  assert.ok((await read("window.events")).includes("save by a person"), "the page saw a person's click, not a script's");
  assert.equal(await read("document.getElementById('agree').checked"), true);
});

test("type replaces a field's text, clears it with nothing to type, and sets a list's choice", async () => {
  await said(() => app.commands.run(["type Name Ada", "type Size Large"]));
  assert.equal(await read("document.getElementById('name').value"), "Ada", "the old name is replaced");
  assert.equal(await read("document.getElementById('size').value"), "Large");
  await said(() => app.commands.run(['type Name ""']));
  assert.equal(await read("document.getElementById('name').value"), "");
});

test("type fails on a disabled or read-only field, as a person cannot type there", async () => {
  assert.match((await said(() => app.commands.run(["type Locked 1"])))[0], /^FAIL 1\. type Locked 1: "Locked" is disabled/);
  assert.match((await said(() => app.commands.run(["type Fixed 1"])))[0], /^FAIL 1\. type Fixed 1: "Fixed" is read-only/);
  assert.match((await said(() => app.commands.run(["type Nowhere 1"])))[0], /no field labelled "Nowhere"/);
});

test("type fails on a field a person cannot reach, and sends its keys nowhere else", async () => {
  await said(() => app.commands.run(["type Name Bea"]));
  assert.match((await said(() => app.commands.run(["type Folded secret"])))[0], /"Folded" is not shown or takes no caret/);
  assert.match((await said(() => app.commands.run(["type Asleep secret"])))[0], /"Asleep" is not shown or takes no caret/);
  assert.match((await said(() => app.commands.run(["type Remember yes"])))[0], /"Remember" is a checkbox input, which is clicked, not typed in/);
  assert.equal(await read("document.getElementById('name').value"), "Bea", "the field that had the caret kept its own text");
});

test("type sets a date or a range as a person's choice sets it", async () => {
  await said(() => app.commands.run(["type Due 2024-01-02", "type Volume 7"]));
  assert.equal(await read("document.getElementById('due').value"), "2024-01-02");
  assert.equal(await read("document.getElementById('volume').value"), "7");
});

test("click reaches a button below the fold on a page that scrolls smoothly", async () => {
  const out = await said(() => app.commands.run(["click Far below"]));
  assert.match(out[0], /^ok 1\. click Far below/, out.join("\n"));
  assert.ok((await read("window.events")).includes("far clicked"));
});

test("a Tauri app, pressed by script, is checked first as a web app is", async () => {
  // Chromium's page stands in for WebKit's: only the checks before the script press and fill are under test.
  await pages(app.s, () => ({})).withPage(async (p) => {
    await assert.rejects(pressClick(p, "Disabled", null, false), /"Disabled" is disabled/);
    await assert.rejects(pressClick(p, "Covered", null, false), /"Covered" is under div/);
    await assert.rejects(pressType(p, "Locked", "1", false), /"Locked" is disabled/);
    await assert.rejects(pressType(p, "Fixed", "1", false), /"Fixed" is read-only/);
    await pressType(p, "Name", "Cy", false);
    await pressClick(p, "Save", null, false);
  });
  assert.equal(await read("document.getElementById('name').value"), "Cy");
  assert.ok((await read("window.events")).includes("save by a script"), "pressed by click(), as WebKit's inspector has no mouse");
});

test("press sends a key to what has the focus: Enter submits, Tab and Shift+Tab move, Escape and arrows reach the page", async () => {
  await said(() => app.commands.run(["type Query owls", "press Enter"]));
  assert.ok((await read("window.events")).includes("searched owls"), "Enter in the field submitted its form");
  await said(() => app.commands.run(["type First x", "press Tab"]));
  assert.equal(await read("document.activeElement.id"), "second");
  await said(() => app.commands.run(["press Shift+Tab"]));
  assert.equal(await read("document.activeElement.id"), "first");
  await said(() => app.commands.run(["press Escape", "press Down"]));
  const events = await read("window.events");
  assert.ok(events.includes("key Escape") && events.includes("key ArrowDown") && events.includes("key Shift+Tab"), events.join(", "));
});

// The shortcut a person on this computer presses: Meta on macOS, Control elsewhere.
const MOD = process.platform === "darwin" ? "Meta" : "Control";

test("press selects all, undoes, and redoes with this computer's shortcuts, as a person does", async () => {
  await said(() => app.commands.run(["type Second abc", `press ${MOD}+A`, "press Backspace"]));
  assert.equal(await read("document.getElementById('second').value"), "", "select all, then Backspace");
  await said(() => app.commands.run([`press ${MOD}+Z`]));
  assert.equal(await read("document.getElementById('second').value"), "abc", "undo");
  await said(() => app.commands.run([`press ${MOD}+Shift+Z`]));
  assert.equal(await read("document.getElementById('second').value"), "", "redo, not a second undo");
});

test("a page's own shortcut sees a lowercase key with Control held", async () => {
  await said(() => app.commands.run(["press Control+K"]));
  assert.ok((await read("window.events")).includes("key Control+k"), (await read("window.events")).join(", "));
});

test("press fails on a key it does not know, and names it", async () => {
  assert.match((await said(() => app.commands.run(["press Entr"])))[0], /^FAIL 1\. press Entr: no key "Entr"/);
});
