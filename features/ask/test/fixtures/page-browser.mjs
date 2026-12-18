// The ask page browser tests' shared part: one headless Chromium for a test file, opened before its tests and closed
// after, and the helpers that build, serve, open, and drive a page in it.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, before } from "node:test";

import { askState, checkAnswers } from "../../lib/answers.mjs";
import { EXAMPLES } from "../../lib/index.mjs";
import { buildPage } from "../../lib/page.mjs";
import { placeholderPng } from "../../lib/placeholder.mjs";
import { openChromium } from "../../../../shared/browser/headless.mjs";
import { DEFAULTS } from "../../../config/lib/defaults.mjs";
import { merge } from "../../../config/lib/config.mjs";
import { browserFor } from "../../../../shared/platform.mjs";
import { KIT_KINDS } from "../../../../shared/kinds.mjs";
import { answersPath } from "../../lib/store.mjs";
import { serve } from "../../lib/view/serve.mjs";
import { projectKey } from "../../lib/view/view.mjs";
import { markWaiting } from "../../lib/view/waiting.mjs";
import { addAsk, moreOf, withMore } from "../../lib/more.mjs";

process.env.WF_ASK_NO_SERVER = "1";

process.env.WF_STATE_DIR ??= mkdtempSync(join(tmpdir(), "wf-page-state-"));

export const example = (name, dir = "examples") => JSON.parse(readFileSync(join(EXAMPLES, "..", dir, `${name}.json`), "utf8"));

let browser;
/** The browser the file's tests share, opened in before(). */
export const shared = () => browser;

const scratch = mkdtempSync(join(tmpdir(), "wf-page-browser-"));

const servers = [];

before(async () => {
  browser = await openChromium(scratch, browserFor(DEFAULTS));
});

after(async () => {
  await browser?.close();
  for (const s of servers) await s.close();
  // Chromium's helpers can still be writing as they exit; rmSync's retries leave the folder behind, rm's wait it out.
  await rm(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** Build `raw` in a project of its own, with a stand-in for each picture it names, serve it, and open it in a window of this size. */
export async function openPage(raw, { before: prepare, width = 1280, height = 900, config = null, settings } = {}) {
  const root = mkdtempSync(join(scratch, "project-"));
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      if (typeof v.image === "string" && !existsSync(join(root, v.image))) {
        mkdirSync(dirname(join(root, v.image)), { recursive: true });
        writeFileSync(join(root, v.image), placeholderPng(basename(v.image)));
      }
      Object.values(v).forEach(walk);
    }
  };
  walk(raw);
  const view = join(root, ".cache/view");
  const built = buildPage(root, view, raw, KIT_KINDS, {}, config ? { ctx: { config } } : {});
  assert.deepEqual(built.problems ?? [], []);
  const { spec } = built;
  const key = projectKey(root);
  prepare?.({ view, spec });
  const project = { key, view, name: "demo", kinds: KIT_KINDS };
  const server = await serve({ resolve: (k) => (k === key ? project : null), list: () => [project], check: checkAnswers, stateOf: askState, moreOf, askMore: addAsk, specOf: withMore, port: 0, log: () => {}, ...(settings ? { settings } : {}) });
  servers.push(server);
  await browser.open(`http://127.0.0.1:${server.port}/${key}/ask/${spec.id}/`, width, height);
  await until("document.querySelector('footer.commit') !== null", "the page to build");
  return { spec, view, sent: () => JSON.parse(readFileSync(answersPath(view, spec.id), "utf8")) };
}

/** The value of `expression` in the page. */
export const js = (expression) => browser.evaluate(expression);

/** Wait until `expression` is true in the page. */
export async function until(expression, what, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await js(`Boolean(${expression})`)) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.fail(`timed out waiting for ${what}: ${expression}`);
}

/**
 * Reload the page, and wait for the new one: a condition waited on right after
 * location.reload() can still be true on the old page, which a slow runner
 * then reads half torn down (macOS CI, 2026-12-17).
 */
export async function reload() {
  await js(`(window.__beforeReload = true, location.reload(), null)`);
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    // A read during the navigation itself can fail; it is tried again until the new page answers.
    if (await js(`!window.__beforeReload && document.readyState === "complete"`).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.fail("timed out waiting for the page to load again");
}

/** Press a key where the focus is, as the keyboard would. */
export const press = (key, { shift = false, ctrl = false } = {}) =>
  js(`(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, shiftKey: ${shift}, ctrlKey: ${ctrl}, bubbles: true, cancelable: true })), null`);

/** Click the first element matching `selector`, or the one whose text includes `text`. */
export const click = (selector, text = "") =>
  js(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)})); if (!el) throw new Error(${JSON.stringify(`nothing to click: ${selector} ${text}`)}); el.click(); return null; })()`);

/** The ids of a question's options the page shows as chosen. */
export const chosen = (id) => js(`[...document.querySelectorAll('#q-${id} [aria-checked="true"]')].map((e) => e.dataset.id)`);

/** The question the page has as the current one. */
export const current = () => js(`document.querySelector(".q.cur, tr.cur")?.dataset.id ?? null`);

/** Whether a question is on the page for the person to see. */
export const shown = (id) => js(`(() => { const el = document.getElementById("q-${id}"); return Boolean(el) && !el.hidden && el.closest("[hidden]") === null && el.getClientRects().length > 0; })()`);

/** A list page of plain choices, each with a recommendation. */
export const choices = (n = 3) => ({
  id: "keys",
  title: "Keys",
  questions: Array.from({ length: n }, (_, i) => ({
    id: `q${i + 1}`,
    text: `Question ${i + 1}?`,
    options: [{ id: "a", label: "A", why: "the first" }, { id: "b", label: "B", why: "the second" }, { id: "c", label: "C", why: "the third" }],
    recommended: "b",
    why: "b is the middle way",
  })),
});

// --- layout: what the person sees where -------------------------------------------

/** A box's place on the screen. */
export const rect = (selector) => js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; })()`);

/** One computed style property of the first element matching `selector`. */
export const style = (selector, prop, pseudo = null) => js(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}), ${JSON.stringify(pseudo)}).getPropertyValue(${JSON.stringify(prop)})`);

/** Whether the page itself scrolls sideways. */
export const pageScrollsSideways = () => js("document.documentElement.scrollWidth > document.documentElement.clientWidth");

/** A test-data page with many rows, one with a long rule, each recommending Fine. */
export const manyRows = (n) => {
  const raw = example("testdata");
  raw.tables[0].rows = Array.from({ length: n }, (_, i) => ({ id: `R-${i + 1}`, cells: [i === 0 ? "A rule long enough to need more than one line in its column, ".repeat(4) : `Rule ${i + 1}`, "limit", "none"], recommended: "ok" }));
  return raw;
};

/** A team of two, so Later lists who each role is. */
export const TEAM = merge(DEFAULTS, { team: "small", people: [{ name: "Ken", roles: ["owner", "developer", "reviewer"] }, { name: "Sam", roles: ["designer"] }] });

export const laterPage = () => ({
  id: "later-demo",
  title: "Empty states",
  template: "decision",
  questions: [
    { id: "copy", text: "What does the list say with no accounts?", role: "designer", options: [{ id: "short", label: "No accounts yet", why: "Plain" }, { id: "cta", label: "Add your first", why: "Leads on" }], recommended: "cta", why: "It says what to do." },
    { id: "icon", text: "Show an icon?", role: "developer:frontend", options: [{ id: "yes", label: "Yes", why: "Friendlier" }, { id: "no", label: "No", why: "Calmer" }], recommended: "no", why: "The text is enough." },
    { id: "name", text: "What do we call the empty state?", type: "text" },
  ],
});

export const forPick = (id) => `document.querySelector("#q-${id} .later-for")`;

// --- a note that is the answer, and asking the agent for more -------------------------

export const agentWaits = ({ view, spec }) => markWaiting(view, spec.id);

/** Type `text` into the field matching `selector`, as a person does. */
export const type = (selector, text) => js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error("no field ${selector.replace(/"/g, "'")}"); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event("input", { bubbles: true })); return null; })()`);
