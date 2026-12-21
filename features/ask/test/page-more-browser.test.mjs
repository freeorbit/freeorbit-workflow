// The ask page's replies and drafts, in a real browser: asking the agent for more, a page built again, the list of
// questions, the agent's Markdown, the inbox, and a data model page. The shared part, one Chromium for the file and
// the helpers, is fixtures/page-browser.mjs.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";

import { buildPage } from "../lib/page.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { answersPath } from "../lib/life/store.mjs";
import { markWaiting } from "../lib/view/waiting.mjs";
import { example, theBrowser, openPage, js, until, press, click, chosen, choices, type } from "./fixtures/page-browser.mjs";

/**
 * Reload the page, and wait for the new one: a condition waited on right after
 * location.reload() can still be true on the old page, which a slow runner
 * then reads half torn down (macOS CI, 2026-12-17).
 */
async function reload() {
  await js(`(window.__beforeReload = true, location.reload(), null)`);
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    // A read during the navigation itself can fail; it is tried again until the new page answers.
    if (await js(`!window.__beforeReload && document.readyState === "complete"`).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.fail("timed out waiting for the page to load again");
}

const agentWaits = ({ view, spec }) => markWaiting(view, spec.id);

test("Ask for more asks the agent in place; its reply shows under the question, code and all, with the draft kept", async () => {
  // An agent waits on the page, so the page reads the reply soon after it is written.
  const { view, spec } = await openPage(choices(2), { before: agentWaits });
  await press("2");
  await until(`!document.querySelector(".waitpill").hidden`, "the page to know an agent waits");
  await click("#q-q2 .more-btn", "Ask for more");
  await click("#q-q2 .more-box .chip-btn", "Show an example");
  await click("#q-q2 .more-box .btn.primary", "Ask");
  await until(`document.querySelector("#q-q2 .more-thread .ask")`, "the ask under the question");
  assert.match(await js(`document.querySelector("#q-q2 .more-thread").textContent`), /Show an example.*Waiting for the agent/s);
  const { readAsks, addMore, moreBlocks } = await import("../lib/life/more.mjs");
  assert.equal(readAsks(view, spec.id).q2[0].text, "Show an example");
  addMore(view, spec, "q2", moreBlocks({ md: "Like this:\n\n```js:41\nconst a = 1;\nconst b = 2;\n```" }, {}));
  await until(`document.querySelector("#q-q2 .more-reply .code-view")`, "the agent's reply", 8000);
  assert.equal(await js(`document.querySelector("#q-q2 .code-view .code-lang").textContent`), "js");
  assert.deepEqual(await js(`[...document.querySelectorAll("#q-q2 .code-view .ln")].map((e) => e.textContent)`), ["41", "42"]);
  assert.equal(await js(`/Waiting for the agent/.test(document.querySelector("#q-q2 .more-thread").textContent)`), false, "answered");
  assert.deepEqual(await chosen("q1"), ["b"], "the answers given stay");
});

test("a page the agent builds again keeps the draft: answers it still asks come along, an option that is gone drops", async () => {
  const raw = choices(3);
  const { view, spec } = await openPage(raw);
  await click(`#q-q1 [data-id="b"]`);
  await click(`#q-q2 [data-id="a"]`);
  await click(`#q-q3 [data-id="b"]`);
  await until(`Object.keys(localStorage).some((k) => k.endsWith(":${spec.id}:${spec.hash}"))`, "the draft to be kept");
  // The agent answers an ask by building the page again: q1 reworded, q3 without the option picked, and a new q4.
  const next = structuredClone(raw);
  next.questions[0].text = `${next.questions[0].text} (said again)`;
  next.questions[2].options = next.questions[2].options.filter((o) => o.id !== "b");
  next.questions[2].recommended = "a";
  next.questions.push({ ...structuredClone(raw.questions[0]), id: "q4" });
  const built = buildPage(dirname(dirname(view)), view, next, KIT_KINDS);
  assert.notEqual(built.spec.hash, spec.hash);
  await reload();
  await until(`document.querySelector("#q-q4") && document.querySelector('#q-q1 [aria-checked="true"]')`, "the newer page, with the draft");
  assert.deepEqual(await chosen("q1"), ["b"]);
  assert.deepEqual(await chosen("q2"), ["a"]);
  assert.deepEqual(await chosen("q3"), [], "an option that is gone is not picked");
  assert.deepEqual(await chosen("q4"), []);
  assert.match(await js(`[...document.querySelectorAll(".notice")].map((n) => n.textContent).join(" | ")`), /Kept your answers from the page before/);
  assert.deepEqual(await js(`Object.keys(localStorage).filter((k) => k.includes(":${spec.id}:")).map((k) => k.split(":").pop())`), [built.spec.hash], "the older draft is gone");
});

test("a page built again after a send starts from the answers sent, and an exported page carries no draft", async () => {
  const raw = choices(2);
  const { view, spec, sent } = await openPage(raw);
  await click(`#q-q1 [data-id="c"]`);
  await click(`#q-q2 [data-id="a"]`);
  await press("Enter", { ctrl: true });
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  assert.deepEqual(sent().answers.q1, { choice: "c" });
  const next = structuredClone(raw);
  next.questions.push({ ...structuredClone(raw.questions[0]), id: "q3" });
  buildPage(dirname(dirname(view)), view, next, KIT_KINDS);
  await reload();
  await until(`document.querySelector("#q-q3") && document.querySelector('#q-q1 [aria-checked="true"]')`, "the newer page, with the answers sent");
  assert.deepEqual(await chosen("q1"), ["c"]);
  // With no project's key, as an exported page has, a draft under the same id is another page's.
  assert.equal(await js(`(() => { localStorage.setItem("wf-ask::${spec.id}:000000000000", JSON.stringify({ at: new Date().toISOString(), answers: { q2: { choice: "a" } } })); return Object.keys(localStorage).filter((k) => k.startsWith("wf-ask::")).length; })()`), 1);
  await reload();
  await until(`document.querySelector("#q-q3")`, "the page again");
  assert.equal(await js(`Object.keys(localStorage).filter((k) => k.startsWith("wf-ask::")).length`), 1, "a keyless draft is left alone");
});

test("a page sent and opened again shows the answers sent, says when, and a change since says it is not sent", async () => {
  const { spec, sent } = await openPage(choices(2));
  await click(`#q-q1 [data-id="c"]`);
  await click(`#q-q2 [data-id="a"]`);
  await press("Enter", { ctrl: true });
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  assert.deepEqual(sent().answers.q1, { choice: "c" });
  assert.equal(await js(`Object.keys(localStorage).filter((k) => k.includes(${JSON.stringify(spec.id)})).length`), 0, "Send drops the draft");
  await reload();
  await until(`document.querySelector('#q-q1 [aria-checked="true"]')`, "the answers sent");
  assert.deepEqual([await chosen("q1"), await chosen("q2")], [["c"], ["a"]]);
  assert.ok(await js(`[...document.querySelectorAll("main .notice")].some((n) => !n.hidden && n.textContent.startsWith("Answered before, "))`), "the notice says it was sent, and when");
  assert.match(await js(`document.querySelector("footer").textContent`), /Send again/);
  // A change after the send is a draft: opened again, the page says it is not sent, and goes back to what was.
  await click(`#q-q1 [data-id="a"]`);
  await until(`Object.keys(localStorage).some((k) => k.includes(${JSON.stringify(spec.id)}))`, "the draft");
  await reload();
  await until(`[...document.querySelectorAll(".notice")].some((n) => n.textContent.startsWith("Changed since you sent them"))`, "the changed notice");
  assert.deepEqual(await chosen("q1"), ["a"]);
  await js(`([...document.querySelectorAll(".notice button")].find((b) => b.textContent === "Back to what you sent").click(), null)`);
  assert.deepEqual(await chosen("q1"), ["c"]);
});

test("the list of questions beside the page closes and opens, by its button or B, and stays as it was left", async () => {
  await openPage(choices(3), { width: 1400 });
  const display = (selector) => js(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).display`);
  const state = () => js(`[document.documentElement.dataset.rail, document.querySelector(".rail-btn").getAttribute("aria-expanded"), document.querySelector(".rail-btn").getAttribute("aria-label")]`);
  const columns = () => js(`getComputedStyle(document.querySelector(".shell")).gridTemplateColumns.split(" ").length`);
  assert.notEqual(await display("nav.rail"), "none", "open on a wide window, as it starts");
  assert.notEqual(await display(".rail-btn"), "none");
  assert.deepEqual(await state(), ["open", "true", "Hide the list of questions"]);
  assert.equal(await columns(), 2);
  const wide = await js(`document.querySelector("main.content").getBoundingClientRect().left`);

  // Toggling draws nothing of the look again: the charts' redraw and the other listeners do not run.
  await js(`(window.__looked = 0, window.wfLook.onChange(() => { window.__looked += 1; }), null)`);
  await press("b");
  assert.equal(await js(`window.__looked`), 0, "the list changes only the layout");
  assert.equal(await js(`JSON.parse(localStorage.getItem("wf-ask:look")).rail`), "closed", "and is kept");
  assert.equal(await display("nav.rail"), "none");
  assert.deepEqual(await state(), ["closed", "false", "Show the list of questions"]);
  assert.equal(await columns(), 1, "the page takes the column the list had");
  assert.notEqual(await js(`document.querySelector("main.content").getBoundingClientRect().left`), wide);
  // The count in the header still opens the same list, so closing it loses no way to a question.
  await click("header .pill.num");
  assert.equal(await js(`document.querySelectorAll(".pop .outline a").length`), 3);
  await press("Escape");
  // Answering goes on as before.
  await press("2");
  assert.deepEqual(await chosen("q1"), ["b"]);

  // It stays closed on a reload, and the button opens it again.
  await reload();
  await until("document.querySelector('footer.commit') !== null && document.documentElement.dataset.rail === 'closed'", "the page again, with the list still closed");
  assert.equal(await display("nav.rail"), "none");
  await click(".rail-btn");
  assert.notEqual(await display("nav.rail"), "none");
  assert.deepEqual(await state(), ["open", "true", "Hide the list of questions"]);
  // Reset settings opens it, as it puts every other choice back.
  await press("b");
  await js(`(window.wfLook.reset(), null)`);
  assert.deepEqual(await state(), ["open", "true", "Hide the list of questions"]);
  assert.equal(await js(`"rail" in window.wfLook.look`), false, "kept only once it is chosen, so a look from before it is unchanged");
});

test("the button for the list of questions shows only where the list can: not on a narrow window, nor a page with no list", async () => {
  await openPage(choices(3), { width: 1000 });
  const display = (selector) => js(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).display`);
  assert.equal(await display(".rail-btn"), "none", "a narrow window has no list beside the page");
  assert.equal(await display("nav.rail"), "none");
  await press("b");
  assert.equal(await js(`document.documentElement.dataset.rail`), "closed", "the key still keeps the choice, for a wider window");
  // A page that has no list: no button, and B leaves the choice alone.
  const none = [["its outline off", { ...choices(2), off: ["outline"] }], ["a launch page", example("launch")], ["a table", example("testdata")], ["a review's pages", example("frame-review")]];
  for (const [what, raw] of none) {
    await openPage(raw, { width: 1400 });
    assert.equal(await js(`"norail" in document.documentElement.dataset`), true, what);
    assert.equal(await display(".rail-btn"), "none", `${what}: no button`);
    const before = await js(`document.documentElement.dataset.rail`);
    await js(`(document.body.focus(), null)`);
    await press("b");
    assert.equal(await js(`document.documentElement.dataset.rail`), before, `${what}: B does nothing`);
  }
});

test("a proposed option comes back as one to pick, and is sent", async () => {
  const { view, spec, sent } = await openPage(choices(1), { before: agentWaits });
  await until(`!document.querySelector(".waitpill").hidden`, "the page to know an agent waits");
  await click("#q-q1 .more-btn", "Ask for more");
  await click("#q-q1 .more-box .more-kind button", "Propose an option");
  await type("#q-q1 .more-box textarea", "Both, behind a setting");
  await click("#q-q1 .more-box .btn.primary", "Ask");
  const { readAsks, addMore } = await import("../lib/life/more.mjs");
  await until(`document.querySelector("#q-q1 .more-thread .ask")`, "the ask");
  assert.equal(readAsks(view, spec.id).q1[0].kind, "option");
  addMore(view, spec, "q1", { options: [{ id: "both", label: "Both", why: "Behind a setting." }] });
  await until(`document.querySelector('#q-q1 [data-id="both"]')`, "the added option", 8000);
  assert.match(await js(`document.querySelector('#q-q1 [data-id="both"]').textContent`), /Added/);
  await click(`#q-q1 [data-id="both"]`);
  await press("Enter", { ctrl: true });
  await until(`!document.querySelector(".receipt").hidden`, "the receipt");
  assert.deepEqual(sent().answers, { q1: { choice: "both" } });
});

test("details written at build fold under the question, a code block shows its lines, and Explain this page asks about the page", async () => {
  const raw = { ...choices(1), more: [{ type: "text", text: "Why this page." }], blocks: [{ type: "code", title: "The loop", code: "for (;;) {\n  tick();\n}", lang: "js", start: 7, mark: [8] }, { type: "questions" }] };
  raw.questions[0].more = [{ type: "text", text: "The long story." }];
  const { view, spec } = await openPage(raw, { before: agentWaits });
  await until(`!document.querySelector(".waitpill").hidden`, "the page to know an agent waits");
  assert.equal(await js(`document.querySelector("#q-q1 details.more-pre > summary").textContent`), "Details");
  assert.equal(await js(`document.querySelector("#q-q1 details.more-pre").open`), false);
  await click("#q-q1 details.more-pre > summary");
  assert.match(await js(`document.querySelector("#q-q1 details.more-pre").textContent`), /The long story\./);
  assert.deepEqual(await js(`[...document.querySelectorAll(".block-code .ln")].map((e) => e.textContent)`), ["7", "8", "9"]);
  assert.deepEqual(await js(`[...document.querySelectorAll(".block-code .code-line")].map((e) => e.classList.contains("mark"))`), [false, true, false]);
  assert.ok(await js(`[...document.querySelectorAll(".block-code .code-head button")].some((b) => b.textContent === "Copy")`));
  await click("header .page-more-btn", "Explain this page");
  assert.match(await js(`document.querySelector(".page-more").textContent`), /Why this page\./, "the page's own details show first");
  await type(".page-more .more-box textarea", "Why now?");
  await click(".page-more .more-box .btn.primary", "Ask");
  const { readAsks, addMore, PAGE } = await import("../lib/life/more.mjs");
  await until(`document.querySelector(".page-more .more-thread .ask")`, "the ask about the page");
  assert.equal(readAsks(view, spec.id)[PAGE][0].text, "Why now?");
  // A reply as v1.18.0 kept it, with the nodes it parsed then: the page draws its source.
  addMore(view, spec, PAGE, { blocks: [{ type: "text", title: "", note: "", id: "", source: "The release is close.", nodes: [{ k: "p", spans: [{ t: "text", s: "The release is close." }] }] }] });
  await until(`/The release is close/.test(document.querySelector(".page-more .more-reply")?.textContent ?? "")`, "the reply about the page", 8000);
});

test("the agent's Markdown is drawn whole: a table, a link, a quote, a nested list, and code inside a list item", async () => {
  const { view, spec } = await openPage(choices(1), { before: agentWaits });
  const { addMore, moreBlocks } = await import("../lib/life/more.mjs");
  const source = [
    "Two ways, with ask_more_test left as it is:",
    "",
    "| Way | Cost |",
    "| --- | ---: |",
    "| `a|b` | 3 |",
    "",
    "> Read [the docs](https://example.com/docs) first, not [https://github.com/a](https://other.example/x).",
    "",
    "1. Change this:",
    "   ```js",
    "   const a = 1;",
    "   ```",
    "2. Then:",
    "   - one",
    "   - two",
  ].join("\n");
  addMore(view, spec, "q1", moreBlocks({ md: source }, {}));
  // This test is of the drawing, not the poll's pace: coming back into view polls at once, as every() does.
  await js(`document.dispatchEvent(new Event("visibilitychange"))`);
  await until(`document.querySelector("#q-q1 .more-reply table")`, "the reply's table", 8000);
  const reply = "#q-q1 .more-reply";
  assert.deepEqual(await js(`[...document.querySelectorAll("${reply} table td")].map((e) => e.textContent)`), ["a|b", "3"]);
  assert.equal(await js(`getComputedStyle(document.querySelectorAll("${reply} table td")[1]).textAlign`), "right");
  assert.equal(await js(`document.querySelector("${reply} blockquote a").href`), "https://example.com/docs");
  assert.equal(await js(`document.querySelector("${reply} blockquote a").rel`), "noopener noreferrer");
  assert.equal(await js(`document.querySelector("${reply} blockquote a").title`), "https://example.com/docs", "a link says where it goes");
  assert.equal(await js(`document.querySelectorAll("${reply} blockquote a")[1].textContent`), "https://github.com/a (other.example)", "words that read as another address show the real one")
  assert.equal(await js(`document.querySelector("${reply} ol > li .code-view .lc").textContent`), "const a = 1;");
  assert.equal(await js(`document.querySelectorAll("${reply} ol > li > ul > li").length`), 2);
  assert.match(await js(`document.querySelector("${reply} p").textContent`), /ask_more_test left/);
  assert.equal(await js(`document.querySelector("${reply} p em")`), null);
});

test("Archive answered takes every answered ask out of the inbox at once, and Undo brings them all back", async () => {
  await openPage(choices(1), {
    before: ({ view }) => {
      const root = dirname(dirname(view));
      for (const id of ["done-one", "done-two"]) {
        const { spec } = buildPage(root, view, { ...choices(1), id, title: `Done ${id}` }, KIT_KINDS);
        mkdirSync(dirname(answersPath(view, id)), { recursive: true });
        writeFileSync(answersPath(view, id), JSON.stringify({ id, hash: spec.hash, submitted: new Date().toISOString(), answers: { q1: { choice: "b" } } }));
      }
    },
  });
  await theBrowser().open(`${await js("location.origin")}/`, 1280, 900);
  await until(`document.querySelectorAll(".item-row").length === 3`, "the inbox");
  assert.equal(await js(`document.querySelector(".archive-all").textContent`), "Archive answered (2)");
  await click(".archive-all");
  await until(`document.querySelectorAll(".item-row").length === 1`, "the answered asks archived");
  assert.match(await js(`document.querySelector(".undo").textContent`), /^Archived 2 answered asks\. Undo$/);
  assert.equal(await js(`document.querySelector(".archive-all")`), null, "nothing answered is left to archive");
  await click(".undo button", "Undo");
  await until(`document.querySelectorAll(".item-row").length === 3`, "the answered asks back");
});

test("a data model page: tables as cards with what changed, a click opens a table whole, Changes narrows it, and Comment writes in the model's note", async () => {
  await openPage(example("datamodel"));
  await until(`document.querySelectorAll(".erd-card").length === 3`, "the tables drawn");
  // Opened on the focus table, and its links: all three are linked to it.
  assert.match(await js(`document.querySelector(".erd-detail").textContent`), /thread_label[\s\S]*new[\s\S]*thread_id[\s\S]*thread\.id, on delete cascade/);
  assert.equal(await js(`document.querySelectorAll(".erd-link").length`), 2);
  // All tables, then only what changed with its links; thread is changed, so all three stay.
  await click(".erd-tools .seg button", "All tables");
  await until(`document.querySelectorAll(".erd-card").length === 3`, "every table");
  assert.match(await js(`document.querySelector(".erd-tools").textContent`), /3 tables: 2 new, 1 changed/);
  // A click on a card opens it below; Comment on a column starts a line in the model question's note, and the card shows a mark.
  await js(`[...document.querySelectorAll(".erd-card")].find((g) => g.getAttribute("aria-label").startsWith("label,")).dispatchEvent(new MouseEvent("click", { bubbles: true })), null`);
  await until(`/Shown on the chip/.test(document.querySelector(".erd-detail").textContent)`, "label opened");
  assert.match(await js(`document.querySelector(".erd-detail").textContent`), /Sample rows[\s\S]*Urgent/);
  await click(".erd-detail tr button", "Comment");
  await until(`document.activeElement?.value === "label.id: "`, "a comment line started in the note");
  await js(`(() => { const t = document.activeElement; t.value = "label.id: a uuid instead?"; t.dispatchEvent(new Event("input", { bubbles: true })); return null; })()`);
  await until(`document.querySelector(".erd-mark")`, "the card's comment mark");
  // The questions: how the new links relate and what a delete does, each read from the model.
  assert.deepEqual(await js(`["links", "deletes", "tables", "colour", "model"].map((id) => Boolean(document.getElementById("q-" + id)))`), [true, true, true, true, true]);
  assert.match(await js(`document.getElementById("q-links").textContent`), /thread_label\.thread_id → thread[\s\S]*Many to one/);
  // How the app reads it, and what each table's delete takes.
  assert.match(await js(`document.querySelector(".erd-reads").textContent`), /How the app reads it: 1 query[\s\S]*SH-14[\s\S]*No plan: the model lists its tables/);
  assert.match(await js(`document.querySelector(".erd-detail .erd-life")?.textContent ?? ""`), /kept: Until the person deletes it/);
  // Show its tables narrows the diagram to what the query reads.
  await click(".erd-reads button", "Show its tables");
  await until(`document.querySelectorAll(".erd-card").length === 2`, "the query's two tables");
});
