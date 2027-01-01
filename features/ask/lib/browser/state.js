// What an answer is, and every way the page changes one, in one place: a
// question's own controls, the bulk actions, and the send panel all call
// these, so they cannot drift apart. Plain functions over the answers map,
// with no page in them, so the kit's checks (features/ask/lib/life/answers.mjs) load this
// file too and the page and the record read one rule.
window.wfAskState = (() => {
  "use strict";
  const has = (map) => Boolean(map && typeof map === "object" && Object.keys(map).length);
  const every = (map, list) => list.length > 0 && list.every((each) => map?.[each.id] != null);
  /** What is wrong with one form field's value, or "": empty when required, a number out of range, an unknown choice. */
  function fieldProblem(f, value) {
    const empty = value == null || value === "" || value === false;
    if (empty) return f.required ? (f.kind === "check" ? "Tick this to go on." : "This one is needed.") : "";
    if (f.kind === "check") return typeof value === "boolean" ? "" : "A tick, or none.";
    if (f.kind === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) return "A number.";
      if (f.min != null && value < f.min) return `At least ${f.min}.`;
      if (f.max != null && value > f.max) return `At most ${f.max}.`;
      return "";
    }
    if (typeof value !== "string") return "Text.";
    if (f.kind === "select") return f.options.some((o) => o.id === value) ? "" : "One of the choices.";
    if (f.kind === "date") return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? "" : "A date, such as 2026-11-13.";
    const most = f.max ?? (f.kind === "long" ? 2000 : 300);
    return value.length > most ? `At most ${most} characters.` : "";
  }
  /** Whether a number is on a scale: from its min to its max, on a step. */
  function onScale(sc, n) {
    if (!sc || typeof n !== "number" || !Number.isFinite(n) || n < sc.min || n > sc.max) return false;
    const steps = (n - sc.min) / sc.step;
    return Math.abs(steps - Math.round(steps)) < 1e-9;
  }
  /** Whether a form is done: every field fine, and something filled in. */
  function formDone(q, fields) {
    if (!q.fields.every((f) => !fieldProblem(f, fields?.[f.id]))) return false;
    return q.fields.some((f) => f.required) || Object.values(fields ?? {}).some((x) => x != null && x !== "" && x !== false);
  }
  /**
   * Whether a question has an answer: a choice, an order, text, a number, or a
   * decide; a grid, a sort, or edits with every row placed; a form filled in;
   * or, with none of these, a note, which is then the answer (inNote).
   */
  /** Whether an answer gives a choice, an order, text, a number, or a decide. */
  const given = (v) => Boolean(v.decide || v.choice != null || v.order || v.text || v.other || v.number != null);
  function answered(v, q) {
    // A settings row is as it was until something in it changes, so it is never open.
    if (q?.type === "settings") return true;
    if (!v) return false;
    if (given(v)) return true;
    if (has(v.rows)) return every(v.rows, q.rows);
    if (has(v.edits)) return every(v.edits, q.edits);
    if (has(v.fields)) return formDone(q, v.fields);
    return inNote(v);
  }
  /**
   * Whether a question is answered in its note alone: a note that says
   * something, and nothing picked, given, or placed. The person answered in
   * words, so the question is not open; a grid, a sort, edits, or a form
   * with something placed stays open, its note about what is placed.
   */
  function inNote(v) {
    if (!v || typeof v.note !== "string" || !v.note.trim()) return false;
    return !(given(v) || has(v.rows) || has(v.edits) || has(v.fields));
  }
  /** Where an ask about the whole page is kept: no question id starts with "_". */
  const PAGE = "_page";
  /** The asks no reply answers yet: a reply answers each ask up to its `to`. */
  function waitingAsks(asks, replies) {
    const last = (replies ?? []).reduce((most, r) => Math.max(most, Number(r?.to) || 0), 0);
    return (asks ?? []).filter((a) => a.n > last);
  }
  /** An option the agent added, as the question holds it. */
  const addedOption = (o) => ({ preview: "", kind: "", ...o, added: true });
  /** How far a grid, a sort, or edits has got: `{ done, total }`, or null for a question that places nothing. */
  function progressOf(q, v) {
    const list = q.type === "edits" ? q.edits : q.type === "grid" || q.type === "buckets" ? q.rows : null;
    if (!list) return null;
    const map = q.type === "edits" ? v?.edits : v?.rows;
    return { done: list.filter((each) => map?.[each.id] != null).length, total: list.length };
  }
  /**
   * Whether a follow-up shows: its `showIf` names an earlier question, and
   * `is` (options picked), `not`, `atLeast`, `atMost` (a number), or, with
   * none of them, that it is answered. A question left to the agent or for
   * later shows no follow-ups, and a follow-up of a hidden one is hidden.
   */
  function shown(q, A, byId) {
    const c = q.showIf;
    if (!c) return true;
    const parent = byId.get(c.question);
    if (!parent || !shown(parent, A, byId)) return false;
    const v = A[c.question];
    // A note alone answers the question, but picks nothing a follow-up could follow.
    if (!answered(v, parent) || v.decide || inNote(v)) return false;
    const picks = v.choice == null ? [] : Array.isArray(v.choice) ? v.choice : [v.choice];
    if (c.is && !c.is.some((id) => picks.includes(id))) return false;
    if (c.not && c.not.some((id) => picks.includes(id))) return false;
    if (c.atLeast != null && !(v.number >= c.atLeast)) return false;
    if (c.atMost != null && !(v.number <= c.atMost)) return false;
    return true;
  }
  /** The options a question recommends, as a list. */
  const recs = (q) => (Array.isArray(q.recommended) ? q.recommended : q.recommended != null && typeof q.recommended !== "object" ? [q.recommended] : []);

  /** Clear what an answer said, keeping its note and its pins. */
  function clearAnswer(v) {
    delete v.choice;
    delete v.order;
    delete v.text;
    delete v.other;
    delete v.number;
    delete v.rows;
    delete v.edits;
    delete v.fields;
  }
  /** Take back You decide or Later, and with Later who it was for: one place, so neither is left behind. */
  function clearDecide(v) {
    delete v.decide;
    delete v.for;
    delete v.again;
  }
  /** Leave a question to the agent ("agent") or for later ("later"): its answer goes, its note stays. */
  function setDecide(v, id) {
    clearAnswer(v);
    v.decide = id;
    if (id !== "later") {
      delete v.for;
      delete v.again;
    }
  }
  /** The same, or take it back when it is already that. */
  function toggleDecide(v, id) {
    if (v.decide === id) clearDecide(v);
    else setDecide(v, id);
  }
  /** Pick options: one for a one question, the set for a many question. Any decide goes. */
  function setChoice(q, v, ids) {
    v.choice = q.type === "many" ? [...ids] : ids[0];
    if (!ids.includes("other")) delete v.other;
    clearDecide(v);
  }
  /** Take what the question recommends: its options, or for a ranking the order as listed. False when it recommends nothing. */
  function takeRecommendation(q, v) {
    if (q.type === "rank") {
      clearAnswer(v);
      clearDecide(v);
      v.order = q.options.map((o) => o.id);
      return true;
    }
    if (q.type === "scale" && q.recommended != null) {
      clearAnswer(v);
      clearDecide(v);
      v.number = q.recommended;
      return true;
    }
    // A grid, a sort, or edits recommend a place for each row; rows already placed stay.
    const field = { grid: "rows", buckets: "rows", edits: "edits" }[q.type];
    if (field) {
      if (!has(q.recommended)) return false;
      clearDecide(v);
      v[field] = { ...q.recommended, ...(v[field] ?? {}) };
      return true;
    }
    const r = recs(q);
    if (!r.length || (q.type !== "one" && q.type !== "many")) return false;
    setChoice(q, v, r);
    return true;
  }
  // --- a settings page: one rule for the page, and for what reads its answers (features/config/lib/settingspage.mjs) ---
  const isBlank = (x) => x == null || x === "" || (Array.isArray(x) && !x.length);
  const sameValue = (a, b) => (isBlank(a) && isBlank(b)) || JSON.stringify(a) === JSON.stringify(b);
  const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** Whether two values of a setting are one: no value and an empty list are, but where none and no limit are two things. */
  const sameFor = (f, a, b) => (f.kind === "whole" || f.nullable ? sameJson(a, b) : sameValue(a, b));
  /** A list of words as one line, as a person types a command, a word with a space or a quote in it in quotes; and the words of such a line. */
  const commandLine = (words) => (Array.isArray(words) ? words : []).map((word) => (/^[^\s"'\\]+$/.test(word) ? word : `"${word.replace(/["\\]/g, "\\$&")}"`)).join(" ");
function commandWords(line) {
    const words = [];
    let word = null;
    let quote = "";
    const text = String(line);
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      // In double quotes a backslash keeps the quote or the backslash after it, as in a shell.
      if (quote === '"' && c === "\\" && /["\\]/.test(text[i + 1] ?? "")) word += text[++i];
      else if (quote) { if (c === quote) quote = ""; else word += c; }
      else if (c === '"' || c === "'") { quote = c; word ??= ""; }
      else if (/\s/.test(c)) { if (word !== null) words.push(word); word = null; }
      else word = (word ?? "") + c;
    }
    if (word !== null) words.push(word);
    return words;
  }
  /** What is wrong with a setting's value, or "". Empty is no value, which any may have: the default then holds. */
  function settingProblem(f, value) {
    // A setting with no control here, which the agent proposed whole: as it is, or as one of its proposals.
    // What the person gave it in the control it had before stays theirs.
    if (f.kind === "whole") return [f.value, ...f.offers.map((o) => o.value)].some((x) => sameJson(x, value)) || (f.control && !isBlank(value) && !settingProblem(f.control, value)) ? "" : "What the agent suggested, or as it is now.";
    if (isBlank(value)) return "";
    const known = (x) => f.options.some((o) => o.id === x);
    const line = (x) => typeof x === "string" && x.length <= 4000 && !/[\r\n]/.test(x);
    if (f.kind === "choice") return known(value) ? "" : "One of the choices.";
    if (f.kind === "many") {
      if (!(Array.isArray(value) && value.every((x) => typeof x === "string"))) return "Some of the choices.";
      const gone = goneWords(f, value);
      return gone.length ? `${gone.join(", ")} ${gone.length === 1 ? "is" : "are"} not there any more.` : f.live || value.every(known) ? "" : "Some of the choices.";
    }
    if (f.kind === "number") return f.whole && typeof value === "number" && !Number.isInteger(value) ? "A whole number." : fieldProblem({ kind: "number", min: f.min, max: f.max }, value);
    if (f.kind === "numbers") return Array.isArray(value) && value.length <= 50 && value.every((x) => typeof x === "number" && Number.isFinite(x)) ? "" : "Numbers, with a comma between.";
    if (f.kind === "rows") return rowsProblems(f, value)[0]?.said ?? "";
    if (f.kind === "size") return Array.isArray(value) && value.length === 2 && value.every((x) => Number.isInteger(x) && x > 0) ? "" : "A width and a height, whole numbers above 0.";
    if (f.kind === "command") return Array.isArray(value) && value.every((x) => typeof x === "string") ? "" : "One line.";
    if (f.kind === "list") {
      if (!(Array.isArray(value) && value.length <= 500 && value.every((x) => line(x) && x.trim()))) return "One on each line.";
      const odd = f.each && SHAPES[f.each] ? value.find((x) => !shaped(f.each, x)) : undefined;
      return odd === undefined ? "" : `${odd}: ${SHAPES[f.each][1]}`;
    }
    if (!line(value)) return "One line, at most 4000 characters.";
    return f.shape && SHAPES[f.shape] && !shaped(f.shape, value) ? SHAPES[f.shape][1] : "";
  }
  /** The shapes a cell's text may be held to, each with what to say when it is not: named here, so a spec brings no pattern of its own to run. */
  const SHAPES = {
    email: [/^[^\s@]+@[^\s@/\\]+$/, "An email address."],
    handle: [/^[A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?$/, "Letters, digits, and hyphens, with no @."],
    slug: [/^[a-z][a-z0-9-]*$/, "Lowercase words joined by hyphens."],
    prefix: [/^[A-Z]{2,5}$/, "Two to five capitals, as in APP-12."],
    role: [/^[a-z][a-z0-9-]*$/, "Lowercase words joined by hyphens, such as qa-lead."],
    letters: [/^[a-z]+$/, "Lowercase letters only, such as fe."],
    word: [/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "One word, with no space."],
    hex: [/^#[0-9A-Fa-f]{6}$/, "A color such as #0ea5e9."],
    hex6: [/^[0-9A-Fa-f]{6}$/, "Six digits with no #, such as 0e8a16."],
    digits: [/^\d{1,20}$/, "Digits only."],
    variable: [/^[A-Z_][A-Z0-9_]*$/, "A variable's name in capitals, such as MONDAY_API_TOKEN, never the secret itself."],
    server: [/^(?:https:\/\/[^\s/:]+|http:\/\/(?:localhost|127\.0\.0\.1))(?::\d+)?\/*$/, "An address that starts with https://, with nothing after it."],
    address: [/^https?:\/\/\S+$/, "An address that starts with http:// or https://."],
    slug49: [/^[a-z0-9][a-z0-9-]{0,48}$/, "Lowercase letters, digits, and hyphens, at most 49."],
    repository: [/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/, "The owner and the name, such as acme/notes."],
    memory: [/^(?:\d+(?:\.\d+)?[KMGT]|\d+%|infinity)$/, "A number with M or G, such as 1500M."],
    age: [/^[1-9]\d{0,3}[dw]$/, "A number of days or weeks, such as 90d or 12w."],
    subject: [/^(?!.*\{scope\}.*\{scope\}).*\{scope\}.*$/, "It must hold {scope}, once."],
    pattern: [null, "This pattern cannot be read."],
    client: [/^(?:\d+|[^\s@|()]+@[^\s@|()]+|@[^\s@|()]+\.[^\s@|()]+)$/, "Each is a monday.com user ID, an email, or a domain that starts with @, such as @acme.com."],
    clientName: [/^(?!(?:client|team)$)[a-z][a-z0-9-]{0,30}$/, "Lowercase letters, digits, and hyphens, and not client or team."],
    setting: [/^[A-Za-z_][A-Za-z0-9_]*=.*$/, "Each is a name, =, and its value, such as PORT=3000."],
    docs: [/^docs(?:\/(?!\.\.?(?:\/|$))[^\\/:*?"<>|]+)+$/, "A folder under docs/."],
  };
  /** The cells that hold something else than a line of text or a list of its options, each with what it takes and what to say when it does not. */
  const CELLS = {
    one: [(v, c) => (c.live ? typeof v === "string" : c.options.some((o) => o.id === v && !o.gone)), (c) => (c.options.some((o) => o.gone) ? "It is not there any more: pick another." : "One of the choices.")],
    flag: [(v) => typeof v === "boolean", "On or off."],
    number: [(v, c) => typeof v === "number" && Number.isFinite(v) && (c.min == null || v >= c.min) && (c.max == null || v <= c.max), (c) => (c.min != null || c.max != null ? `A number${c.min != null ? ` from ${c.min}` : ""}${c.max != null ? ` to ${c.max}` : ""}.` : "A number.")],
    lines: [(v, c) => Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === "string" && x.trim() && x.length <= 4000 && !/[\r\n]/.test(x) && (!c.each || shaped(c.each, x))), (c) => (c.each ? SHAPES[c.each][1] : "One on each line.")],
  };
  /** Whether a text has a shape; a pattern has one when it can be read. */
  function shaped(shape, text) {
    if (shape !== "pattern") return SHAPES[shape][0].test(text);
    try { return Boolean(new RegExp(text)); } catch { return false; }
  }
  /** Whether a value is a list of rows with only these columns. */
  const isRows = (f, value) => Array.isArray(value) && value.length <= 200 && value.every((r) => Boolean(r) && typeof r === "object" && !Array.isArray(r) && (f.loose || Object.keys(r).every((k) => f.columns.some((c) => c.id === k))));
  /**
   * What is wrong in a setting of rows, each { row, column, problem, said }, `said` with the row's number: a cell that
   * is empty, of the wrong shape, or twice; and, past one row, a word of a column that must be covered which no row has.
   */
  function rowsProblems(f, value) {
    const out = [];
    const add = (row, column, problem) => out.push({ row, column: column?.id ?? null, problem, said: row == null ? problem : `${row + 1}: ${column.label}: ${problem}` });
    if (f.nullable && !Array.isArray(value)) return [];
    if (!isRows(f, value)) return [{ row: null, column: null, problem: "A list of rows.", said: "A list of rows." }];
    value.forEach((r, i) => {
      for (const c of f.columns) {
        // A cell is read without the spaces around it, as it is written.
        const trim = (x) => (typeof x === "string" ? x.trim() : x);
        const v = trim(r[c.id]);
        if (CELLS[c.kind]) {
          if (!isBlank(v) && !CELLS[c.kind][0](v, c)) add(i, c, typeof CELLS[c.kind][1] === "function" ? CELLS[c.kind][1](c) : CELLS[c.kind][1]);
        } else if (c.options.length) {
          const gone = Array.isArray(v) ? goneWords(c, v) : [];
          if (gone.length) add(i, c, `${gone.join(", ")} ${gone.length === 1 ? "is" : "are"} not there any more.`);
          else if (v != null && !(Array.isArray(v) && v.every((x) => (c.live ? typeof x === "string" : c.options.some((o) => o.id === x))))) add(i, c, "Some of the choices.");
        } else if (v != null && (typeof v !== "string" || v.length > (c.long ? 4000 : 200) || /[\r\n]/.test(v))) add(i, c, `One line, at most ${c.long ? 4000 : 200} characters.`);
        else if (v && SHAPES[c.shape] && !shaped(c.shape, v)) add(i, c, SHAPES[c.shape][1]);
        else if (v && c.unique && value.findIndex((x) => trim(x[c.id]) === v) < i) add(i, c, "Used above already.");
        if (c.must && isBlank(v) && !(c.cover && value.length === 1)) add(i, c, "Needed.");
      }
    });
    // One row holds every word of such a column, so it is asked only from the second on.
    for (const c of f.columns.filter((each) => each.cover && !each.live && value.length > 1)) {
      const none = c.options.filter((o) => !o.gone && !o.id.includes(":") && !value.some((r) => Array.isArray(r[c.id]) && r[c.id].some((held) => held === o.id || held.startsWith(`${o.id}:`))));
      if (none.length) { add(null, c, `Nobody has ${none.map((o) => o.label).join(", ")}. Tick it for somebody: one person may have several.`); out.at(-1).words = none.map((o) => o.id); }
    }
    return out;
  }
  /** What a cell takes from its row's first one while nothing is typed there: an area's story capitals, or its docs folder. */
  function derived(c, first) {
    const words = String(first ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!words.length) return "";
    if (c.derive === "docs") return `docs/${words.join("-")}`;
    const letters = words.map((w) => w.replace(/[^a-z]/g, "")).filter(Boolean);
    return (letters.length > 1 ? letters.map((w) => w[0]).join("") : (letters[0] ?? "").slice(0, 3)).slice(0, 5).toUpperCase();
  }
  const settingsRows = (qs) => qs.filter((q) => q.type === "settings");
  /** Every row that turning one to `to` turns with it: on, what it needs; off, what needs it. Itself first. */
  function turnsWith(rows, id, to) {
    const out = [];
    const visit = (at) => {
      const q = rows.find((each) => each.id === at && each.switch);
      if (!q || out.includes(at)) return;
      out.push(at);
      for (const next of to ? q.switch.needs : rows.filter((each) => each.switch?.needs.includes(at)).map((each) => each.id)) visit(next);
    };
    visit(id);
    return out;
  }
  /** A setting's value on the page: the person's, or what it is now. */
  const settingValue = (f, A, id) => {
    const own = A[id]?.fields;
    return own && Object.hasOwn(own, f.id) ? own[f.id] : f.value;
  };
  /** The choices of a setting or a column that were taken out of the list they come from and are still held, in words. */
  const goneWords = (c, value) => c.options.filter((o) => o.gone && value.includes(o.id)).map((o) => o.label);
  /** Another setting's value as the page stands, by its path, whatever row it is in; undefined where the page has none. */
  function heldBy(qs, A, id) {
    for (const q of settingsRows(qs)) {
      const f = q.fields.find((each) => each.id === id);
      if (f) return settingValue(f, A, q.id);
    }
    return undefined;
  }
  /**
   * A setting with the choices that come from another one (`live`), as that one stands: the roles there are, or the parts,
   * one just added too. One taken out is still shown, as gone, while something holds it. Until this is asked, such a
   * choice is held to nothing but being a word.
   */
  function fieldNow(qs, A, f) {
    if (!f.live && !f.columns?.some((c) => c.live)) return f;
    const drawn = (c, held) => {
      if (!c.live) return c;
      const { live, ...rest } = c;
      const from = heldBy(qs, A, live.field);
      if (!Array.isArray(from)) return rest;
      const ids = [...new Set(from.map((each) => (live.column ? each?.[live.column] : each)).filter((each) => typeof each === "string" && each.trim()).map((each) => each.trim()))];
      // A role's own kind, such as developer:backend, is there while the role is.
      const there = (id) => ids.includes(id) || ids.includes(id.split(":")[0]);
      const words = (id) => (live.column ? id : `${id[0].toUpperCase()}${id.slice(1).replace(/-/g, " ")}`);
      const had = (id) => c.options.find((o) => o.id === id);
      const gone = [...new Set([held].flat(2).filter((id) => typeof id === "string" && id && !there(id)))];
      return { ...rest, options: [...c.options.filter((o) => there(o.id)), ...ids.filter((id) => !had(id)).map((id) => ({ id, label: words(id) })), ...gone.map((id) => ({ id, label: had(id)?.label ?? words(id), gone: true }))] };
    };
    const value = settingValue(f, A, settingsRows(qs).find((q) => q.fields.some((each) => each.id === f.id))?.id);
    const rows = Array.isArray(value) ? value : [];
    return { ...drawn(f, rows), ...(f.columns ? { columns: f.columns.map((c) => drawn(c, rows.map((r) => r?.[c.id]))) } : {}) };
  }
  /** What is wrong in a setting beside another one (`agrees`): one person where two are listed, or a group no check is in. */
  function disagrees(qs, A, f, value) {
    for (const rule of f.agrees ?? []) {
      const other = heldBy(qs, A, rule.field);
      const rows = Array.isArray(other) ? other : [];
      if (rule.is && rule.is.includes(value) && rows.length > rule.most) return rule.say;
      if (!rule.column || !Array.isArray(value)) continue;
      const names = rows.map((r) => String(r?.[rule.of] ?? "").trim() || rule.blank);
      const odd = value.map((r) => String(r?.[rule.column] ?? "").trim()).filter((name) => name && !names.includes(name));
      if (odd.length) return `${odd.join(", ")}: ${rule.say}`;
    }
    return "";
  }
  /** Whether the person changed a setting this one is held to, so it is looked at again though it did not move itself. */
  const stirred = (qs, A, f) => [f.live, ...(f.columns ?? []).map((c) => c.live), ...(f.agrees ?? [])].some((from) => from && settingsRows(qs).some((q) => Object.hasOwn(A[q.id]?.fields ?? {}, from.field)));
  /** Whether a setting is asked: with `needs`, only while the setting it needs holds that value, or any. */
  function settingShown(q, f, A) {
    if (!f.needs) return true;
    const on = q.fields.find((each) => each.id === f.needs.field);
    const value = settingValue(on, A, q.id);
    return settingShown(q, on, A) && (f.needs.is == null ? !isBlank(value) : f.needs.is.includes(value));
  }
  /**
   * A settings page as its picks leave it: `on`, each row's state; `because`,
   * the row a row was turned with; `changes`, each { row, id, was, now,
   * because } in page order, a switch before its settings; `missing`, each
   * { row, id } that must be filled in; and `wrong`, each { row, id, problem }.
   * A setting of a row that is off, or not asked, changes nothing.
   */
  function settingsState(qs, A) {
    const rows = settingsRows(qs);
    const on = Object.fromEntries(rows.map((q) => [q.id, q.switch ? q.switch.on : true]));
    const because = {};
    const pick = (q) => q.switch && A[q.id]?.fields?.[q.switch.id];
    const picked = rows.filter((q) => ["on", "off"].includes(pick(q)) || (pick(q) === "auto" && typeof q.switch.auto === "boolean"));
    for (const q of picked) {
      const to = pick(q) === "auto" ? q.switch.auto : pick(q) === "on";
      for (const id of turnsWith(rows, q.id, to)) {
        if (id !== q.id && on[id] !== to) because[id] = q.id;
        on[id] = to;
      }
    }
    const changes = [];
    const missing = [];
    const wrong = [];
    for (const q of rows) {
      const turned = q.switch && on[q.id] !== q.switch.on;
      // One set by hand may go back to following what it follows, with no change to what it is now.
      if (!turned && pick(q) === "auto" && q.switch.pinned) changes.push({ row: q.id, id: q.switch.id, was: q.switch.on ? "on" : "off", now: "auto", because: null });
      if (turned) changes.push({ row: q.id, id: q.switch.id, was: q.switch.on ? "on" : "off", now: on[q.id] ? "on" : "off", because: because[q.id] ?? null });
      if (!on[q.id]) continue;
      for (const f of q.fields) {
        if (!settingShown(q, f, A)) continue;
        const value = settingValue(f, A, q.id);
        // Emptied, a setting goes back to its default, so one that is there already has not moved. With `none`, a list that is empty is a value of its own.
        const moved = !sameFor(f, value, f.value) && !(f.kind !== "whole" && isBlank(value) && !f.none && !f.nullable && sameValue(f.value, f.normal));
        // A list of entries that must be there is looked at as it stands, since it may begin unfinished.
        const problem = moved || (f.always && f.kind === "rows") || stirred(rows, A, f) ? settingProblem(fieldNow(rows, A, f), value) || disagrees(rows, A, f, value) : "";
        if (problem) wrong.push({ row: q.id, id: f.id, problem });
        else if (moved) changes.push({ row: q.id, id: f.id, was: f.value, now: value, because: null });
        // Asked for only where the page brought it about: its row turned on, the setting it needs changed, or itself emptied.
        const brought = f.needs && changes.some((c) => c.row === q.id && c.id === f.needs.field);
        if (f.must && isBlank(typeof value === "string" ? value.trim() : value) && (moved || turned || brought || f.always)) missing.push({ row: q.id, id: f.id });
      }
    }
    return { on, because, changes, missing, wrong };
  }
  /** Turn a row on or off: a pick the other way on any row this turns with it goes, and one that changes nothing is none. */
  function setSwitch(qs, A, q, to) {
    const rows = settingsRows(qs);
    const drop = (id) => { const row = rows.find((each) => each.id === id); if (A[id]?.fields) delete A[id].fields[row.switch.id]; };
    for (const id of turnsWith(rows, q.id, to)) if (A[id]?.fields?.[rows.find((each) => each.id === id).switch.id] === (to ? "off" : "on")) drop(id);
    drop(q.id);
    if (settingsState(qs, A).on[q.id] !== to) ((A[q.id] ??= {}).fields ??= {})[q.switch.id] = to ? "on" : "off";
  }
  /** Set a setting; the value it has now is no pick. */
  function setSetting(A, q, f, value) {
    const fields = ((A[q.id] ??= {}).fields ??= {});
    if (sameFor(f, value, f.value)) delete fields[f.id];
    else fields[f.id] = value;
  }
  /** The rows whose switch a page recommends otherwise than it is, as { q, on }. */
  const recommendedSwitches = (qs, A) => {
    const { on } = settingsState(qs, A);
    const rows = settingsRows(qs);
    // One recommended off that another recommended on needs would undo it, and it this: the one on stands.
    const needed = new Set(rows.filter((q) => q.switch?.recommended?.on).flatMap((q) => turnsWith(rows, q.id, true)));
    return rows.filter((q) => q.switch?.recommended && !q.switch.recommended.care && q.switch.recommended.on !== on[q.id] && (q.switch.recommended.on || !needed.has(q.id))).map((q) => ({ q, on: q.switch.recommended.on }));
  };
  /** What the agent's replies recommend, the last word on each setting: { row, id, value, why }, with `field` for one the page did not hold. */
  function suggestionsOf(replies) {
    const all = Object.values(replies ?? {}).flat().filter((r) => Array.isArray(r?.recommend)).sort((x, y) => String(x.at).localeCompare(String(y.at)));
    const last = new Map();
    for (const each of all.flatMap((r) => r.recommend)) {
      // Each proposal of a whole value stays one to pick, so one picked is never made wrong by the next.
      // One with a control of its own keeps the first: what it was then is what a later change of the config is told by.
      const field = last.get(each.id)?.field ?? each.field;
      const offers = each.field?.offers ? [...(last.get(each.id)?.field?.offers ?? []).filter((o) => !sameJson(o.value, each.value)), ...each.field.offers] : null;
      // What a list of entries was when each proposal of it was made, so one taken is held to that.
      const bases = each.diff && !each.field ? [...(last.get(each.id)?.bases ?? []), { value: each.value, was: each.now }] : null;
      last.delete(each.id);
      last.set(each.id, offers ? { ...each, field: { ...each.field, offers } } : field ? { ...each, field } : bases ? { ...each, bases } : each);
    }
    return [...last.values()];
  }
  /** A row with what the agent recommends in it: its switch's, its settings', and each setting it brought. Changes the row it is given. */
  function takeSuggestions(q, suggestions) {
    for (const s of suggestions.filter((each) => each.row === q.id)) {
      const rec = { value: s.value, why: s.why, from: "The agent suggests this", by: "agent", ...(s.diff ? { diff: s.diff } : {}) };
      if (q.switch?.id === s.id) q.switch.recommended = { on: s.value === "on", why: s.why, ...(s.care ? { care: s.care } : {}) };
      const f = q.fields.find((each) => each.id === s.id);
      // One whose control cannot hold what is suggested is shown whole from here on, in its place.
      if (f && s.field?.offers && f.kind !== "whole") Object.assign(f, { ...s.field, control: { ...f } });
      else if (f && s.field?.offers) {
        // What it is now, as the agent last read it; and the proposals only when they are others, so nothing is drawn again for the same.
        f.value = s.field.value;
        if (!sameJson(f.offers, s.field.offers)) f.offers = s.field.offers;
      }
      if (f?.kind === "rows" && s.bases) {
        f.bases = s.bases.map(({ value, was }) => ({ value, was: was === undefined ? f.first ?? f.value : was }));
        // Shown as it is now, where the config moved on since the page was built.
        if (s.now !== undefined) { f.first ??= f.value; f.value = s.now; }
      }
      const care = s.care ?? s.field?.care ?? "";
      if (f) Object.assign(f, { care, recommended: rec });
      else if (s.field) q.fields.push({ ...s.field, care, recommended: rec });
    }
    return q;
  }
  /** The settings a page can take its recommendations for at once: on, asked, and not that already. One to be read first, as one that holds commands, or one the page does not otherwise show, is taken only by itself. */
  const recommendedSettings = (qs, A) => {
    const { on } = settingsState(qs, A);
    return settingsRows(qs).filter((q) => on[q.id]).flatMap((q) => q.fields.filter((f) => f.recommended && !f.care && !f.extra && settingShown(q, f, A) && !sameValue(settingValue(f, A, q.id), f.recommended.value)).map((f) => ({ q, f })));
  };
  /**
   * Take what is recommended, of the rows `mine` lets through: the switches first, then each setting, those one of them
   * brings to be asked too. Changes the answers it is given, and gives what it took.
   */
  function takeRecommended(qs, A, mine = () => true) {
    const taken = recommendedSwitches(qs, A).filter(mine);
    for (const { q, on } of taken) setSwitch(qs, A, q, on);
    for (let more = true; more;) {
      const next = recommendedSettings(qs, A).filter(mine).find(({ f }) => !taken.some((each) => each.f === f));
      if (next) {
        setSetting(A, next.q, next.f, next.f.recommended.value);
        taken.push(next);
      }
      more = Boolean(next);
    }
    return taken;
  }
  /** A settings page's answers as they are sent: each row's switch picked, and only the settings that change. */
  function settingsAnswers(qs, A) {
    const { changes } = settingsState(qs, A);
    const out = {};
    for (const q of settingsRows(qs)) {
      const fields = Object.fromEntries(changes.filter((c) => c.row === q.id && c.id !== q.switch?.id).map((c) => [c.id, q.fields.find((f) => f.id === c.id).kind === "whole" ? c.now : c.now ?? ""]));
      const pick = q.switch && A[q.id]?.fields?.[q.switch.id];
      if (pick) fields[q.switch.id] = pick;
      const kept = { ...(A[q.id] ?? {}), fields };
      if (Object.keys(fields).length || Object.keys(kept).length > 1) out[q.id] = kept;
    }
    return out;
  }
  /** A setting's value in words: its options' labels, or what is typed. */
  function settingWords(f, value) {
    if (f.kind === "whole" && f.control && !f.offers.some((o) => sameJson(o.value, value))) return settingWords(f.control, value);
    if (f.kind === "whole") return sameJson(value, f.value) ? "as it is" : "as the agent suggested";
    if (f.nullable && !Array.isArray(value)) return f.nullable.unset;
    if (isBlank(value)) return f.none || f.nullable ? "none" : "empty";
    if (f.kind === "size") return value.join(" by ");
    if (f.kind === "command") return commandLine(value);
    if (f.kind === "rows") return value.map((r) => r[f.columns[0].id]).filter(Boolean).join(", ") || "empty";
    const label = (x) => f.options.find((o) => o.id === x)?.label ?? String(x);
    return (Array.isArray(value) ? value : [value]).map(label).join(", ");
  }
  /** What a pick makes of a setting, in words: emptied, the default holds, but for one that may hold none. */
  const pickedWords = (f, value) => (f.kind !== "whole" && !f.none && !f.nullable && isBlank(value) && !isBlank(f.normal) ? `the default, ${settingWords(f, f.normal)}` : settingWords(f, value));

  /** Drop empty fields, and answers with nothing left. */
  function prune(A) {
    for (const [id, v] of Object.entries(A)) {
      for (const k of Object.keys(v)) if (v[k] == null || v[k] === "" || (Array.isArray(v[k]) && !v[k].length) || (v[k] && typeof v[k] === "object" && !Array.isArray(v[k]) && !Object.keys(v[k]).length)) delete v[k];
      if (!Object.keys(v).length) delete A[id];
    }
    return A;
  }
  /**
   * A draft written on an earlier build of the page, kept to what this build
   * still asks: an answer stays where its question is still here and still
   * takes it, and an option, a row, or a field that is gone drops only itself.
   * A reply to the agent stays only under a question in `replied`, the ones the
   * agent's replies were kept under (keptReplies in features/ask/lib/life/live.mjs): a reply
   * with nothing above it would be sent without being seen.
   */
  function carry(then, qs, replied = []) {
    const out = {};
    const text = (x) => typeof x === "string" && x !== "";
    const isMap = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
    for (const q of qs) {
      const v = then?.[q.id];
      // Settings start from the config as it is now, never from picks made over an older one.
      if (!isMap(v) || q.type === "settings") continue;
      const ids = (q.options ?? []).map((o) => o.id);
      const o = {};
      if (v.decide != null && q.defer) {
        o.decide = v.decide;
        if (v.decide === "later" && text(v.for)) o.for = v.for;
        if (v.decide === "later" && text(v.again)) o.again = v.again;
      } else if (q.type === "one" || q.type === "many") {
        const picks = (Array.isArray(v.choice) ? v.choice : v.choice == null ? [] : [v.choice]).filter((id) => ids.includes(id) || (q.other && id === "other"));
        if (picks.length) o.choice = q.type === "many" ? picks : picks[0];
        if (picks.includes("other") && text(v.other)) o.other = v.other;
      } else if (q.type === "rank") {
        if (Array.isArray(v.order) && v.order.length === ids.length && [...v.order].sort().join() === [...ids].sort().join()) o.order = [...v.order];
      } else if (q.type === "text") {
        if (text(v.text)) o.text = v.text;
      } else if (q.type === "scale") {
        if (onScale(q.scale, v.number)) o.number = v.number;
      } else if (q.type === "grid" || q.type === "buckets") {
        const rows = (q.rows ?? []).map((r) => r.id);
        if (isMap(v.rows)) o.rows = Object.fromEntries(Object.entries(v.rows).filter(([k, x]) => rows.includes(k) && ids.includes(x)));
      } else if (q.type === "edits") {
        const edits = (q.edits ?? []).map((e) => e.id);
        if (isMap(v.edits)) o.edits = Object.fromEntries(Object.entries(v.edits).filter(([k, x]) => edits.includes(k) && (x === "accept" || x === "reject")));
      } else if (q.type === "form") {
        const fields = new Map((q.fields ?? []).map((f) => [f.id, f]));
        if (isMap(v.fields)) o.fields = Object.fromEntries(Object.entries(v.fields).filter(([k, x]) => fields.has(k) && x != null && x !== "" && x !== false && !fieldProblem(fields.get(k), x)));
      }
      if (text(v.note)) o.note = v.note;
      if (text(v.reply) && replied.includes(q.id)) o.reply = v.reply;
      if ((q.owners ?? []).includes(v.owner)) o.owner = v.owner;
      const count = (q.pictures ?? []).length + (q.compare ? 2 : 0);
      if (q.pins && Array.isArray(v.pins)) o.pins = v.pins.filter((p) => p && Number.isInteger(p.picture) && p.picture >= 0 && p.picture < count);
      out[q.id] = o;
    }
    return prune(out);
  }
  /** Undo and redo over snapshots of the answers, at most `max` steps back. */
  class History {
    constructor(max = 20) { this.max = max; this.back = []; this.ahead = []; }
    /** Before a change: keep how it was. */
    push(now) {
      this.back.push(JSON.stringify(now));
      if (this.back.length > this.max) this.back.shift();
      this.ahead.length = 0;
    }
    /** The answers one step back, or null; `now` is kept for redo. */
    undo(now) {
      if (!this.back.length) return null;
      this.ahead.push(JSON.stringify(now));
      return JSON.parse(this.back.pop());
    }
    redo(now) {
      if (!this.ahead.length) return null;
      this.back.push(JSON.stringify(now));
      return JSON.parse(this.ahead.pop());
    }
  }
  /**
   * The options a page describes once, above its questions: three or more
   * questions, each a choice with the same described options, such as a
   * triage's verdicts. Null when the questions differ, so each describes its own.
   */
  function sharedOptions(questions) {
    const of = (q) => (Array.isArray(q.options) && (q.type === "one" || q.type === "many") ? JSON.stringify(q.options.map((o) => [o.id, o.label, o.why ?? "", o.preview ?? ""])) : null);
    const first = questions[0] ? of(questions[0]) : null;
    if (questions.length < 3 || first == null || !questions.every((q) => of(q) === first)) return null;
    const options = questions[0].options;
    return options.some((o) => o.why) && !options.some((o) => o.preview) ? options : null;
  }
  /** Whether an answer is the recommendation and nothing more: no note, text, owner, pin, or reply to read. */
  function asRecommended(q, value) {
    if (!value || value.choice == null || !answered(value, q)) return false;
    const rec = recs(q);
    const picks = Array.isArray(value.choice) ? value.choice : [value.choice];
    if (!rec.length || picks.length !== rec.length || !picks.every((id) => rec.includes(id))) return false;
    return !value.note && !value.other && !value.text && !value.owner && !value.reply && !(value.pins && value.pins.length);
  }
  /** Whether a table's row shows under a filter: all, the open ones, or the ones not plainly as recommended. */
  const rowShows = (filter, q, value) => filter === "open" ? !answered(value, q) : filter === "other" ? !asRecommended(q, value) : true;
  /** Whether a question's options sit in one row: the page describes them once, or none has a description or a sketch. */
  const optionsInRow = (q, shared) => Boolean(shared) || (!q.other && q.options.every((o) => !o.why && !o.preview));
  /**
   * Which run a launch page's details panel shows, and in what state: the run
   * pointed at ("looking"), else the one picked ("picked"), else the
   * recommended one ("recommended"). Gives { id, state, picked }.
   */
  function detailsRun(inView, picked, recommended) {
    if (inView != null && inView !== picked) return { id: inView, state: "looking", picked: picked ?? null };
    if (picked != null) return { id: picked, state: "picked", picked };
    return { id: recommended ?? null, state: "recommended", picked: null };
  }
  /** A word as the shell reads it: plain when it is safe, else in single quotes. */
  const shellWord = (word) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`);
  /**
   * A launch page's command from its answers: the picked run's command, then
   * each shown option's flag. An option left unanswered counts as its
   * recommendation, so the command shows what would run. Null until a run is
   * picked. `launch` is the spec's { runs: { id: command }, modifiers }.
   */
  function launchCommand(launch, questions, A) {
    if (!launch) return null;
    const pick = A.run?.choice ?? null;
    if (pick == null || launch.runs[pick] == null) return null;
    const byId = new Map(questions.map((q) => [q.id, q]));
    const parts = [launch.runs[pick]];
    for (const m of launch.modifiers) {
      const q = byId.get(m.id);
      if (!q || !shown(q, A, byId)) continue;
      const v = A[m.id];
      if (m.kind === "text") {
        const words = String(v?.text ?? "").trim().split(/\s+/).filter(Boolean);
        // A function as the replacement, so no $ in the typed words is read as a pattern.
        const quoted = words.map(shellWord).join(" ");
        if (words.length) parts.push(m.flag.replace("{value}", () => quoted));
        continue;
      }
      const choice = v?.choice ?? q.recommended;
      parts.push(m.flags[choice] ?? "");
    }
    return parts.filter(Boolean).join(" ");
  }
  return { answered, inNote, PAGE, waitingAsks, addedOption, progressOf, shown, launchCommand, shellWord, detailsRun, fieldProblem, formDone, onScale, recs, clearAnswer, clearDecide, setDecide, toggleDecide, setChoice, takeRecommendation, prune, carry, settingProblem, fieldNow, sameFor, commandLine, commandWords, settingValue, settingShown, settingsState, setSwitch, setSetting, recommendedSettings, recommendedSwitches, takeRecommended, suggestionsOf, takeSuggestions, sameJson, settingsAnswers, settingWords, pickedWords, SHAPES, isRows, rowsProblems, derived, sameValue, sharedOptions, optionsInRow, asRecommended, rowShows, History };
})();
