// The page's own script and look: it parses, keeps a draft, undoes, shows a run's details, and each theme reads.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { runInNewContext, Script } from "node:vm";
import { fileURLToPath } from "node:url";

import { answered } from "../lib/life/answers.mjs";
import { pageScript } from "../lib/page.mjs";
import { normalize } from "../lib/spec.mjs";
import { answerSteps, example } from "./fixtures/ask.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("the details panel shows the run pointed at, else the one picked, else the recommended one", () => {
  const S = answerSteps();
  const rows = [
    // in view, picked, recommended → id, state, picked
    [null, null, "light", { id: "light", state: "recommended", picked: null }],
    [null, "deep", "light", { id: "deep", state: "picked", picked: "deep" }],
    ["full", "deep", "light", { id: "full", state: "looking", picked: "deep" }],
    ["full", null, "light", { id: "full", state: "looking", picked: null }],
    ["deep", "deep", "light", { id: "deep", state: "picked", picked: "deep" }],
    [null, null, undefined, { id: null, state: "recommended", picked: null }],
  ];
  for (const [inView, picked, rec, want] of rows) assert.deepEqual({ ...S.detailsRun(inView, picked, rec) }, want, `${inView}/${picked}/${rec}`);
});

test("the page's script, joined from its parts, parses", () => {
  new Script(pageScript());
});

test("a draft carried to a page built again keeps what each question still takes, and drops only what is gone", () => {
  const S = answerSteps();
  const opts = (...ids) => ids.map((id) => ({ id }));
  const q = (id, type, more = {}) => ({ id, type, options: [], rows: [], edits: [], fields: [], owners: [], pictures: [], ...more });
  const rows = [
    ["a choice still offered stays, with its note", q("q", "one", { options: opts("a", "b") }), { choice: "a", note: "n" }, { choice: "a", note: "n" }],
    ["a choice no longer offered drops, its note stays", q("q", "one", { options: opts("b") }), { choice: "a", note: "n" }, { note: "n" }],
    ["of many, the ones still offered", q("q", "many", { options: opts("a", "c") }), { choice: ["a", "b", "c"] }, { choice: ["a", "c"] }],
    ["Something else with its words, where it is still offered", q("q", "one", { options: opts("a"), other: true }), { choice: "other", other: "mine" }, { choice: "other", other: "mine" }],
    ["Something else drops where it is not", q("q", "one", { options: opts("a") }), { choice: "other", other: "mine" }, undefined],
    ["an order of the same items", q("q", "rank", { options: opts("a", "b") }), { order: ["b", "a"] }, { order: ["b", "a"] }],
    ["an order of other items drops", q("q", "rank", { options: opts("a", "b", "c") }), { order: ["b", "a"] }, undefined],
    ["text", q("q", "text"), { text: "words" }, { text: "words" }],
    ["a number on the scale", q("q", "scale", { scale: { min: 1, max: 5, step: 1 } }), { number: 4 }, { number: 4 }],
    ["a number off the scale drops", q("q", "scale", { scale: { min: 1, max: 3, step: 1 } }), { number: 4 }, undefined],
    ["a grid keeps the rows and options still there", q("q", "grid", { options: opts("a"), rows: opts("r1", "r2") }), { rows: { r1: "a", r2: "b", r3: "a" } }, { rows: { r1: "a" } }],
    ["edits still there", q("q", "edits", { edits: opts("e1") }), { edits: { e1: "accept", e2: "reject" } }, { edits: { e1: "accept" } }],
    ["a form keeps the fields that still fit", q("q", "form", { fields: [{ id: "f1", kind: "short" }, { id: "f2", kind: "number", max: 3 }] }), { fields: { f1: "x", f2: 9, f3: "gone" } }, { fields: { f1: "x" } }],
    ["a question of another type now keeps only the note", q("q", "text"), { choice: "a", note: "n" }, { note: "n" }],
    ["You decide, where it is offered", q("q", "one", { options: opts("a"), defer: true }), { decide: "later", for: "designer" }, { decide: "later", for: "designer" }],
    ["You decide drops where it is not", q("q", "one", { options: opts("a") }), { decide: "agent" }, undefined],
    ["an owner still offered, and pins on pictures still there", q("q", "one", { options: opts("a"), owners: ["ken"], pins: true, pictures: [{}] }), { owner: "ken", pins: [{ picture: 0, x: 1, y: 1 }, { picture: 1, x: 1, y: 1 }] }, { owner: "ken", pins: [{ picture: 0, x: 1, y: 1 }] }],
    ["an owner gone and pins not taken drop", q("q", "one", { options: opts("a") }), { owner: "ana", pins: [{ picture: 0, x: 1, y: 1 }] }, undefined],
    ["a reply to the agent drops where the agent's replies were not kept", q("q", "one", { options: opts("a") }), { choice: "b", reply: "ok" }, undefined],
    ["what is not an answer drops", q("q", "one", { options: opts("a") }), "a", undefined],
  ];
  for (const [what, question, then, want] of rows) assert.deepEqual(JSON.parse(JSON.stringify(S.carry({ q: then, gone: { choice: "a" } }, [question]))).q, want, what);
  assert.deepEqual(JSON.parse(JSON.stringify(S.carry({ gone: { choice: "a" } }, [q("q", "text")]))), {}, "a question no longer asked");
  assert.deepEqual(JSON.parse(JSON.stringify(S.carry({ q: { reply: "ok" }, r: { reply: "and here" } }, [q("q", "text"), q("r", "text")], ["q"]))), { q: { reply: "ok" } }, "a reply to the agent stays under a question whose replies were kept");
});

test("a question's own controls, the bulk actions, and the send panel make the same change", () => {
  const S = answerSteps();
  const { spec } = normalize(example("naming"));
  const q = spec.questions[0];
  const v = { choice: "other", other: "Link an account", note: "keep" };
  S.setDecide(v, "agent");
  assert.deepEqual({ ...v }, { note: "keep", decide: "agent" }, "You decide drops the other text, keeps the note");
  S.toggleDecide(v, "agent");
  assert.deepEqual({ ...v }, { note: "keep" });
  assert.equal(S.takeRecommendation(q, v), true);
  assert.deepEqual({ ...v }, { note: "keep", choice: "connect" });
  const { spec: rank } = normalize(example("rank"));
  const r = { decide: "later" };
  assert.equal(S.takeRecommendation(rank.questions[0], r), true);
  assert.deepEqual({ ...r }, { order: ["search", "labels", "offline"] }, "taking a ranking's order clears Later");
  const { spec: text } = normalize({ id: "a", title: "t", questions: [{ id: "q", text: "x" }] });
  assert.equal(S.takeRecommendation(text.questions[0], {}), false);
  assert.equal(S.answered({ note: "only" }), true, "a note alone is the answer");
  assert.equal(S.answered({ decide: "later" }), true);
  const A = { a: { choice: "", pins: [] }, b: { note: "n", text: "" } };
  assert.deepEqual(JSON.parse(JSON.stringify(S.prune(A))), { b: { note: "n" } });
});

test("undo keeps twenty steps back, and redo walks forward again", () => {
  const S = answerSteps();
  const h = new S.History(20);
  for (let i = 0; i < 25; i++) h.push({ n: i });
  let now = { n: 25 };
  let steps = 0;
  for (let back; (back = h.undo(now)); steps++) now = back;
  assert.equal(steps, 20);
  assert.deepEqual({ ...now }, { n: 5 });
  assert.deepEqual({ ...h.redo(now) }, { n: 6 });
  h.push(now);
  assert.equal(h.redo(now), null, "a new change drops what redo had");
});

const hslRgb = (t) => { const [h, s, l] = t.replace(/%/g, "").split(/\s+/).map(Number); const a = (s / 100) * Math.min(l / 100, 1 - l / 100); const f = (n) => { const k = (n + h / 30) % 12; return l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };
const lumOf = (rgb) => { const c = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lumOf(hslRgb(a)), lumOf(hslRgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("every kit theme, light and dark, passes WCAG contrast for text, controls, and states", () => {
  const { themes, default: first } = JSON.parse(readFileSync(join(here, "../lib/browser/themes.json"), "utf8"));
  assert.ok(themes[first], "the default is a theme");
  const failures = [];
  for (const [name, theme] of Object.entries(themes)) for (const mode of ["light", "dark"]) {
    const v = theme[mode];
    const need = [["--text-000", "--bg-100", 7], ["--text-400", "--bg-000", 4.5], ["--text-400", "--bg-100", 4.5], ["--oncolor-100", "--accent-brand", 4.5], ["--accent-brand", "--bg-100", 3], ["--danger-100", "--bg-000", 4.5], ["--warning-100", "--bg-000", 4.5], ["--success-100", "--bg-000", 4.5], ["--accent-000", "--bg-000", 4.5]];
    for (const [fg, bg, min] of need) {
      const r = contrast(v[fg], v[bg]);
      if (r < min) failures.push(`${name} ${mode} ${fg} on ${bg}: ${r.toFixed(2)} < ${min}`);
    }
  }
  assert.deepEqual(failures, []);
});

/** A small asar archive, laid out as Electron's: a pickled JSON header, then the files. */

function asar(files) {
  const tree = { files: {} };
  const bodies = [];
  let offset = 0;
  for (const [path, text] of Object.entries(files)) {
    const buf = Buffer.from(text);
    let node = tree;
    const parts = path.split("/");
    for (const part of parts.slice(0, -1)) node = node.files[part] ??= { files: {} };
    node.files[parts.at(-1)] = { size: buf.length, offset: String(offset) };
    bodies.push(buf);
    offset += buf.length;
  }
  const json = Buffer.from(JSON.stringify(tree));
  const padded = Math.ceil(json.length / 4) * 4;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(8 + padded, 4);
  head.writeUInt32LE(4 + padded, 8);
  head.writeUInt32LE(json.length, 12);
  return Buffer.concat([head, json, Buffer.alloc(padded - json.length), ...bodies]);
}

test("the Claude Desktop theme is read from the install: the stock tokens, under the active palette", async () => {
  const { claudeTheme, cleanTokens, objectAt } = await import("../lib/claudetheme.mjs");
  const dir = mkdtempSync(join(tmpdir(), "wf-claude-"));
  const resources = join(dir, "resources");
  const config = join(dir, "config");
  mkdirSync(resources);
  mkdirSync(config);
  const css = "x{}[data-theme=claude],[data-theme=claude][data-mode=light]{--bg-100:48 33.3% 97.1%;--text-000:60 2.6% 7.6%;--accent-brand:15 63.1% 59.6%;--x:red}[data-theme=claude][data-mode=dark]{--bg-100:60 2.7% 14.5%;--text-000:48 33.3% 97.1%;--accent-brand:15 63.1% 59.6%}";
  writeFileSync(join(resources, "ion-dist.asar"), asar({ "assets/v1/a.css": "body{}", "assets/v1/b.css": css }));
  const js = 'var a={"other":1};var t={"night":{"name":"Night","light":{"--bg-100":"220 20% 95%"},"dark":{"--bg-100":"240 20% 10%","--accent-brand":"199 75% 69%","--evil":"url(x)","--text-000":"red"}}};';
  writeFileSync(join(resources, "app.asar"), asar({ ".vite/build/index.js": js }));
  const env = { WF_CLAUDE_RESOURCES: resources, WF_CLAUDE_CONFIG: config };
  assert.deepEqual(claudeTheme(env), { name: "Claude", id: "claude", light: { "--bg-100": "48 33.3% 97.1%", "--text-000": "60 2.6% 7.6%", "--accent-brand": "15 63.1% 59.6%" }, dark: { "--bg-100": "60 2.7% 14.5%", "--text-000": "48 33.3% 97.1%", "--accent-brand": "15 63.1% 59.6%" } });
  writeFileSync(join(config, "claude-desktop-extra.jsonc"), '// a comment\n{\n  // "activeTheme": "mario",\n  "activeTheme": "night", // mine\n}\n');
  const t = claudeTheme(env);
  assert.equal(t.name, "Night");
  assert.equal(t.dark["--bg-100"], "240 20% 10%");
  assert.equal(t.dark["--accent-brand"], "199 75% 69%");
  assert.equal(t.dark["--text-000"], "48 33.3% 97.1%", "a value that is not a triple falls back to the stock token");
  assert.equal(t.dark["--evil"], undefined);
  assert.deepEqual(cleanTokens({ "--bg-100": "1 2% 3%", "--bg-200": "1 2% 3%; background: url(x)" }), { "--bg-100": "1 2% 3%" });
  assert.deepEqual(objectAt('x {"a":"}{","b":{"c":1}} y', 2), { a: "}{", b: { c: 1 } });
  assert.equal(claudeTheme({ WF_CLAUDE_RESOURCES: join(dir, "none"), WF_CLAUDE_CONFIG: config }), null);
  const { claudePalettes } = await import("../lib/claudetheme.mjs");
  writeFileSync(join(resources, "app.asar"), asar({ ".vite/build/index.js": `${js}var u={"rose-dawn":{"light":{"--bg-100":"30 40% 96%"},"dark":{"--bg-100":"250 20% 12%"}},"no-bg":{"light":{"--text-000":"1 2% 3%"}}};` }));
  assert.deepEqual(claudePalettes(env), { active: "night", list: [{ id: "claude", name: "Claude" }, { id: "night", name: "Night" }, { id: "rose-dawn", name: "Rose Dawn" }] });
  assert.equal(claudeTheme(env, "rose-dawn").dark["--bg-100"], "250 20% 12%");
  assert.equal(claudeTheme(env, "claude").name, "Claude");
  assert.equal(claudeTheme(env, "missing"), null);
});

test("a page never writes the word null: append and replaceChildren are not handed a null", () => {
  // append and replaceChildren turn null into the text "null"; h() skips it, these do not.
  const dir = join(here, "..", "lib", "browser", "page");
  const found = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
    const src = readFileSync(join(dir, file), "utf8");
    for (const m of src.matchAll(/\.(append|prepend|replaceChildren|before|after)\(/g)) {
      // Read the call's own arguments, at its own depth only.
      let depth = 0, i = m.index + m[0].length, top = "";
      for (; i < src.length; i++) {
        const c = src[i];
        if ("([{".includes(c)) depth++;
        else if (")]}".includes(c)) { if (depth === 0) break; depth--; }
        else if (depth === 0) top += c;
      }
      if (/:\s*null\b/.test(top)) found.push(`${file}: ${src.slice(m.index, m.index + 60)}`);
    }
  }
  assert.deepEqual(found, []);
});
