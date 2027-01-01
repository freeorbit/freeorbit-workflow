// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- a settings page -----------------------------------------------------------
  // One setting: its control, what it is now, its default, and what is recommended; each feature's switch; and what will
  // change. The pages they stand on are 39's. The rules, what turns with what and what counts as a change, are
  // S.settingsState's, which the kit reads the answers by too. Every pick draws what is shown again from the answers, in
  // place: nothing is built anew, so nothing jumps.
  // Whether the page sets a project up that has no settings yet; and whether sending was tried, from when what is needed is said.
  const isNew = settings && Boolean(spec.setup);
  let attempted = false;
  // Whether a row just said, by its own toast, that the agent answered under it, so the page's (77) does not write over it.
  let toldOf = false;
  const settingUis = new Map();
  const changeEls = new Map();
  const rowName = (id) => qs.find((q) => q.id === id)?.text ?? id;
  const nameOf = (c) => { const q = qs.find((each) => each.id === c.row); return c.id === q.switch?.id ? q.text : q.fields.find((f) => f.id === c.id).label; };
  const settingOf = (c) => byId.get(c.row).fields.find((f) => f.id === c.id);
  const switchWord = (value) => (value === "on" ? "On" : value === "auto" ? "Automatic" : "Off");
  const near = (words, most) => (words.length > most ? `${words.slice(0, most - 1)}…` : words);
  const wasWords = (c) => (settingOf(c) ? S.settingWords(settingOf(c), c.was) : switchWord(c.was));
  const nowWords = (c) => (settingOf(c) ? S.pickedWords(settingOf(c), c.now) : switchWord(c.now));
  const tag = (kind, text) => h("span", { class: `set-tag set-tag-${kind}` }, text);
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  // What a pick did, for a screen reader, once it settles.
  const sayEl = h("div", { class: "sr", role: "status" });
  let sayTimer = null;
  const say = (text) => { clearTimeout(sayTimer); sayTimer = setTimeout(() => { sayEl.textContent = text; }, 150); };

  /** One setting set, or put back, as one step to undo; typing makes a step per pause. */
  function setTo(q, f, value, typing = false) {
    snapshot(typing);
    const had = S.settingValue(f, A, q.id);
    S.setSetting(A, q, f, value);
    // What cannot be otherwise is set with it, as one step: several people, and each question to whoever has the role.
    for (const rule of f.then ?? []) {
      const other = !rule.held && bySetting(rule.field);
      if (!other || !Array.isArray(value)) continue;
      if (value.length > rule.over) S.setSetting(A, other.q, other.f, rule.is);
      // Back under it, it goes back too: to what it was, or where it was so from the start, to what fits the fewer.
      else if (Array.isArray(had) && had.length > rule.over && S.settingValue(other.f, A, other.q.id) === rule.is) S.setSetting(A, other.q, other.f, other.f.value !== rule.is || !(Array.isArray(f.value) && f.value.length > rule.over) ? other.f.value : rule.under ?? rule.is);
    }
    changed(q.id);
  }
  /** A row turned on or off, with what turns with it. */
  function turn(q, to) {
    const before = S.settingsState(qs, A).on;
    snapshot();
    S.setSwitch(qs, A, q, to);
    changed(q.id);
    const { on, changes } = S.settingsState(qs, A);
    const others = qs.filter((each) => each.id !== q.id && on[each.id] !== before[each.id]).map((each) => each.text);
    say(`${q.text} is ${to ? "on" : "off"}.${others.length ? ` ${others.join(" and ")} turned ${to ? `on too, as it needs ${others.length === 1 ? "it" : "them"}` : `off too, as ${others.length === 1 ? "it needs" : "they need"} it`}.` : ""} ${plural(changes.length, "change")}.`);
  }

  /** The control of one setting: cards to pick from, a line to type in, each saying which value is now, the default, and recommended. */
  function settingControl(q, f) {
    if (f.nullable) return nullableControl(q, f);
    return f.live || f.columns?.some((c) => c.live) ? liveControl(q, f) : plainControl(q, f);
  }
  /** A setting whose choices another one gives, such as the roles there are: made again whenever those change. */
  function liveControl(q, f) {
    const el = h("div");
    let inner;
    let now;
    let made;
    const make = () => {
      // Only what follows from the other setting is laid over it: its value and what is recommended stay the setting's own, which may move on.
      const { options, columns, alone } = S.fieldNow(qs, A, f);
      const choices = JSON.stringify([options, ...(columns ?? []).map((c) => c.options)]);
      if (choices === made) { now.alone = alone; return false; }
      made = choices;
      const inside = el.contains(document.activeElement);
      now = Object.assign(Object.create(f), { options, columns, alone });
      inner = plainControl(q, now);
      el.replaceChildren(inner.el);
      return inside;
    };
    make();
    return { el, focus: () => inner.focus(), draw(value, problem) { const inside = make(); inner.draw(value, problem); if (inside) inner.focus(); } };
  }
  /** A list that may have no limit at all: that, or only what is in it, which is then there to fill. */
  function nullableControl(q, f) {
    const id = `s-${q.id}-${f.id}`;
    const inner = plainControl(q, f);
    // It starts from every one there is, so leaving one out is one press.
    let kept = f.kind === "many" ? f.options.map((o) => o.id) : [];
    const inputs = [["unset", ""], ["set", null]].map(([which, value]) => h("input", { type: "radio", name: `${id}-limit`, value: which, onchange: () => { if (value === "") kept = S.settingValue(f, A, q.id) || []; setTo(q, f, value ?? kept); } }));
    const held = h("div", { class: "set-nullable" }, inner.el);
    return {
      el: h("div", { class: "set-line" }, h("div", { class: "set-boxes", role: "radiogroup", "aria-labelledby": `${id}-label` }, h("label", null, inputs[0], f.nullable.unset), h("label", null, inputs[1], f.nullable.set)), held),
      focus: () => inputs.find((input) => input.checked).focus({ preventScroll: true }),
      draw(value, problem) { const some = Array.isArray(value); inputs[0].checked = !some; inputs[1].checked = some; held.hidden = !some; inner.draw(some ? value : [], problem); },
    };
  }
  /** A width and a height. */
  function sizeControl(q, f) {
    const id = `s-${q.id}-${f.id}`;
    const err = h("span", { class: "field-err", role: "status" });
    const number = (text) => (text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text.trim());
    const inputs = ["width", "height"].map((side) => h("input", { type: "text", class: "set-side-box", inputmode: "numeric", "aria-label": `${f.label}: ${side}`, placeholder: side === "width" ? "Width" : "Height", oninput: () => { const both = inputs.map((input) => number(input.value)); setTo(q, f, both.every((x) => x === "") ? "" : both, true); } }));
    return {
      el: h("div", { class: "set-line", id }, h("div", { class: "set-input" }, inputs[0], "by", inputs[1], h("span", { class: "muted small" }, "pixels")), h("div", { class: "set-tags" }, tag("default", "Default"), h("span", null, S.settingWords(f, f.normal) === "empty" ? "the size of the designs" : S.settingWords(f, f.normal))), err),
      focus: () => inputs[0].focus({ preventScroll: true }),
      draw(value, problem) { inputs.forEach((input, i) => { if (document.activeElement !== input) input.value = value?.[i] ?? ""; input.setAttribute("aria-invalid", String(Boolean(problem))); }); err.textContent = problem; },
    };
  }
  function plainControl(q, f) {
    if (f.kind === "rows") return rowsControl(q, f);
    if (f.kind === "whole") return wholeControl(q, f);
    if (f.kind === "size") return sizeControl(q, f);
    const id = `s-${q.id}-${f.id}`;
    // What is recommended may come while the page is open, from the agent, so its marks are drawn, never built in.
    const rec = () => f.recommended?.value;
    const is = (value, x) => (Array.isArray(value) ? value.includes(x) : value === x);
    if (f.kind === "choice" || f.kind === "many") {
      const many = f.kind === "many";
      const inputs = f.options.map((o) => h("input", { type: many ? "checkbox" : "radio", name: id, value: o.id,
        onchange: (e) => setTo(q, f, many ? f.options.filter((x) => (x.id === o.id ? e.target.checked : is(S.settingValue(f, A, q.id) || [], x.id))).map((x) => x.id) : o.id) }));
      const recTags = f.options.map(() => tag("rec", "★ Recommended"));
      const el = h("div", { class: `set-opts ${f.options.some((o) => o.why) ? "" : "plain"}`, role: many ? "group" : "radiogroup", "aria-labelledby": `${id}-label`, "aria-describedby": f.help ? `${id}-help` : null }, f.options.map((o, i) => h("label", { class: "set-opt" }, inputs[i], h("span", { class: "set-opt-label" }, o.label), o.why ? h("span", { class: "set-opt-why" }, o.why) : null,
        h("span", { class: "set-tags" }, is(f.value, o.id) && !isNew ? tag("now", "Now") : null, is(f.normal, o.id) ? tag("default", "Default") : null, recTags[i]))));
      const wrong = h("p", { class: "field-err", role: "status" });
      return { el: h("div", null, el, wrong), focus: () => (inputs.find((i) => i.checked) ?? inputs[0]).focus({ preventScroll: true }), draw: (value, problem) => { wrong.textContent = problem ?? ""; inputs.forEach((input, i) => { input.checked = is(value, input.value); recTags[i].hidden = !(f.recommended && is(rec(), input.value)); }); } };
    }
    // What is no number stays as it was typed, so it is said to be wrong, here and in a draft read back.
    const number = (text) => (text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text);
    const split = (text, by) => text.split(by).map((each) => each.trim()).filter(Boolean);
    // A sentence gets a box of several lines, so none of it is cut off; it is still one line of text.
    const long = f.kind === "text" && !f.picks && [f.value, f.normal].some((each) => String(each ?? "").length > 60);
    const area = f.kind === "list";
    const typed = (text) => ({ number: () => (text.trim() === "" ? "" : number(text)), list: () => split(text, "\n"), numbers: () => split(text, ",").map(number), command: () => S.commandWords(text) })[f.kind]?.() ?? (long ? text.replace(/\s*[\r\n]+\s*/g, " ") : text);
    const text = (value) => (f.kind === "command" ? S.commandLine(value) : Array.isArray(value) ? value.join(area ? "\n" : ", ") : String(value ?? ""));
    const input = h(area || long ? "textarea" : "input", { type: area || long ? null : "text", id, rows: long ? "3" : area ? String(Math.min(8, Math.max(2, (Array.isArray(f.value) ? f.value.length : 0) + 1))) : null, inputmode: f.kind === "number" ? "decimal" : null, spellcheck: "false", autocomplete: "off", placeholder: f.placeholder || null, "aria-describedby": `${id}-help ${id}-err`, "aria-labelledby": `${id}-label`, "aria-required": f.must ? "true" : null,
      oninput: (e) => setTo(q, f, typed(e.target.value), true) });
    const err = h("span", { class: "field-err", id: `${id}-err`, role: "status" });
    const mark = (kind, words, value) => S.sameValue(value, "") ? null : h("span", { class: "set-mark" }, tag(kind, words), h("span", null, near(S.settingWords(f, value), 160)));
    const recWords = h("span");
    const recMark = h("span", { class: "set-mark" }, tag("rec", "★ Recommended"), recWords);
    // The usual values, a press each, and a word on one that is none of them, which may be a slip.
    const picks = (f.picks ?? []).map((value) => h("button", { class: "btn set-pick", type: "button", onclick: () => { setTo(q, f, value); } }, value));
    const odd = h("p", { class: "muted small", hidden: true }, `Not one of the usual names, ${(f.picks ?? []).join(", ")}. Check its spelling.`);
    const el = h("div", { class: "set-line" }, h("div", { class: "set-input" }, picks.length ? h("span", { class: "set-picks" }, picks) : null, input, f.unit ? h("span", { class: "muted small" }, f.unit) : null, area ? h("span", { class: "muted small" }, "One on each line") : null),
      h("div", { class: "set-tags" }, !differs(f, f.value, f.normal) || isNew ? null : mark("now", "Now", f.value), mark("default", "Default", f.normal), recMark), err, f.usual ? odd : null);
    return {
      el, focus: () => input.focus({ preventScroll: true }),
      draw: (value, problem) => {
        // What is typed stays as it is typed: only a value set some other way is written into the field.
        if (document.activeElement !== input || !S.sameValue(typed(input.value), value)) input.value = text(value);
        recMark.hidden = !f.recommended || S.sameValue(rec(), f.normal);
        recWords.textContent = f.recommended ? S.settingWords(f, rec()) : "";
        for (const pick of picks) pick.setAttribute("aria-pressed", String(pick.textContent === value));
        odd.hidden = !value || f.picks?.includes(value) || /^claude-/.test(value);
        err.textContent = problem;
        input.setAttribute("aria-invalid", String(Boolean(problem)));
      },
    };
  }

  /** What a button that takes a value says: the value, so it is never "it"; a long one is beside the button to read. */
  const takeWords = (f, value) => { const words = S.settingWords(f, value); return f.kind === "whole" || f.kind === "rows" ? "Use this change" : S.sameValue(value, "") ? "Leave it empty" : words.length <= 28 ? `Set to ${words}` : "Use this value"; };
  /** One setting: its name and key, what changed with Undo, what it does, its control, and the recommendation with why. */
  function settingField(q, f) {
    const id = `s-${q.id}-${f.id}`;
    const control = settingControl(q, f);
    const was = h("span", { class: "set-was" });
    const undoBtn = h("button", { class: "link set-undo", type: "button", "aria-label": `Undo the change to ${f.label}`, onclick: () => { setTo(q, f, f.value); control.focus(); } }, "Undo");
    const defaultBtn = h("button", { class: "link", type: "button", "aria-label": `Use the default for ${f.label}`, onclick: () => { setTo(q, f, structuredClone(f.normal)); control.focus(); } }, "Use the default");
    const useBtn = h("button", { class: "link", type: "button", onclick: () => { setTo(q, f, f.recommended.value); control.focus(); } });
    const whyText = h("span");
    const whyFrom = h("span", { class: "muted" });
    // For a list, what the suggestion adds and takes out.
    const whyLines = h("div");
    const why = h("p", { class: "set-why", hidden: true }, h("span", { class: "set-star", "aria-hidden": "true" }, "★"), h("span", null, whyText, whyFrom, " ", useBtn));
    // What to read before it is taken, which a recommendation may bring while the page is open.
    const careText = h("p", { class: "set-care", hidden: true });
    let told = null;
    // What is said of it as it stands: that it has no effect now, or that another setting should change with it.
    const noteText = h("span");
    const noteBtn = h("button", { class: "link", type: "button", onclick: () => noteBtn.run() });
    const noteEl = h("p", { class: "set-note", hidden: true }, noteText, " ", noteBtn);
    const el = h("fieldset", { class: `set-field ${f.kind === "rows" ? "of-rows" : ""}`, "data-setting": f.id },
      h("legend", { class: "sr" }, f.label),
      h("div", { class: "set-head" }, h("span", { class: "set-label", id: `${id}-label` }, f.label), f.since ? tag("new", `New in v${f.since}`) : null, was, undoBtn, defaultBtn, h("code", { class: "set-key" }, f.id)),
      f.help ? h("p", { class: "set-help", id: `${id}-help` }, f.help) : null,
      control.el,
      whyLines,
      careText,
      why,
      noteEl);
    let shownNow;
    return {
      el, focus: control.focus,
      draw(on, state) {
        const value = S.settingValue(f, A, q.id);
        const moved = on && state.changes.some((c) => c.row === q.id && c.id === f.id);
        const problem = state.wrong.find((w) => w.row === q.id && w.id === f.id)?.problem ?? (state.missing.some((m) => m.row === q.id && m.id === f.id) ? (f.always ? (attempted ? "Needed." : "") : "Needed to turn this on.") : "");
        el.disabled = !on;
        el.classList.toggle("changed", moved);
        // In a set-up nothing was there before: what is said is where a value was found, or that it is not the default.
        was.textContent = moved ? (isNew ? "● You changed this" : `● Changed from “${near(S.settingWords(f, f.value), 60)}”`) : isNew ? f.found ?? "" : "";
        was.classList.toggle("seen", !moved);
        undoBtn.hidden = !moved;
        // Back to the kit's own value, from one the project set before or was found to have.
        defaultBtn.hidden = f.kind === "whole" || !on || !differs(f, value, f.normal) || (moved && !differs(f, f.value, f.normal)) || S.sameValue(f.normal, "");
        const rec = f.recommended;
        careText.hidden = !f.care;
        careText.textContent = f.care ?? "";
        if (!S.sameJson(rec, told)) {
          why.hidden = !rec;
          // The value comes first, so the reason is never for a thing left unsaid.
          const agent = rec?.by === "agent";
          whyText.replaceChildren(...(!rec ? [] : f.kind === "whole" ? ["The agent suggests this change. "] : [agent ? "The agent suggests: " : "Recommended: ", h("b", null, S.settingWords(f, rec.value)), ". "]), rec?.why ?? "");
          whyFrom.textContent = rec?.from && !agent ? ` ${rec.from}.` : "";
          whyLines.replaceChildren(...(rec?.diff ? [h("p", { class: "muted small" }, "What the suggestion changes: + is added, - is taken out."), diffLines(rec.diff)] : []));
          useBtn.textContent = rec ? takeWords(f, rec.value) : "";
          useBtn.setAttribute("aria-label", `${useBtn.textContent}, for ${f.label}`);
          // One the agent just brought comes in; those there from the start are.
          if (rec && built && !firstSuggested) M.enter(why);
          told = rec ? { ...rec } : rec;
        }
        if (rec) useBtn.style.visibility = differs(f, value, rec.value) ? "" : "hidden";
        control.draw(value, problem);
        const note = noteOf(q, f, state, moved);
        noteEl.hidden = !note;
        el.classList.toggle("idle", Boolean(note?.idle));
        if (note) { noteText.textContent = note.text; noteBtn.textContent = note.act ?? ""; noteBtn.hidden = !note.act; noteBtn.run = note.run; }
        const show = S.settingShown(q, f, A);
        if (show !== shownNow) {
          const apply = (s) => { el.hidden = !s; };
          if (shownNow === undefined || !built) apply(show);
          else M.reveal(el, show, apply);
          shownNow = show;
        }
      },
    };
  }

  /** A setting by its path, in whatever row it is: { q, f }, or null. */
  const settingIndex = new Map();
  const bySetting = (id) => settingIndex.get(id) ?? null;
  const heldValue = (id) => { const at = bySetting(id); return at ? S.settingValue(at.f, A, at.q.id) : undefined; };
  /** Why a setting has no effect as the page stands, as { text, id }, the setting or the row to go to; null when it has one. */
  function idleOf(q, f, state) {
    if (!state.on[q.id]) return { text: `${q.text} is off.`, row: q };
    for (const { field, is, not } of f.idle ?? []) {
      const by = bySetting(field);
      if (!by) continue;
      const value = S.settingValue(by.f, A, by.q.id);
      // With neither, it needs only to be filled in.
      const fits = not ? !not.includes(value) : is ? is.includes(value) : !S.sameValue(value, "") && !(typeof value === "object" && !Object.keys(value).length);
      if (!fits) return { text: `“${by.f.label}” is ${S.settingWords(by.f, value)}.`, ...by };
    }
    return null;
  }
  /** Whether a branch is one of those a list of patterns protects, each matched whole. */
  const heldBy = (patterns, value) => patterns.some((one) => {
    // A repeated group, or many repeats, can take ages to match, and would stop the page: it is taken to protect the branch, and nothing is said.
    if (/\)[+*{]/.test(one) || (one.match(/[*+]|\{\d+,\}/g) ?? []).length > 4 || one.length > 200) return true;
    try { return new RegExp(`^(?:${one})$`).test(value); } catch { return one === value; }
  });
  /** What is said under a setting as it stands, with what there is to do about it. */
  function noteOf(q, f, state, moved) {
    const idle = idleOf(q, f, state);
    // A whole page or group of a feature that is off says so at its switch.
    if (idle && !(idle.row && standsUnder(f, idle.row))) return { idle: true, text: `Has no effect now: ${idle.text}`, act: idle.row ? "Go to its switch" : "Go to that setting", run: () => seeSetting(idle.row ?? idle.q, idle.f ?? null) };
    const value = S.settingValue(f, A, q.id);
    const list = f.covered && bySetting(f.covered);
    if (list && value && !heldBy([S.settingValue(list.f, A, list.q.id)].flat(), value)) return { text: `Anyone can commit straight to ${value}: it is not in “${list.f.label}”.`, act: `Protect ${value} too`, run: () => setTo(list.q, list.f, [value, ...[S.settingValue(list.f, A, list.q.id)].flat()]) };
    // Another that named the same branch is named, since it does not follow.
    const mirror = moved && f.mirrors && bySetting(f.mirrors);
    if (mirror && value && state.on[mirror.q.id] && S.settingValue(mirror.f, A, mirror.q.id) === f.value) return { text: `“${mirror.f.label}” is still ${f.value}.`, act: `Change it to ${value} too`, run: () => setTo(mirror.q, mirror.f, value) };
    for (const rule of Array.isArray(value) ? f.then ?? [] : []) {
      const other = bySetting(rule.field);
      const has = rule.held ? value.filter((entry) => [entry[rule.held.column] ?? []].flat().includes(rule.held.word)).length === 1 : true;
      if (!other || value.length <= rule.over || !has || S.settingValue(other.f, A, other.q.id) === rule.is) continue;
      return { text: rule.say, act: `Set “${other.f.label}” to ${S.settingWords(other.f, rule.is)}`, run: () => setTo(other.q, other.f, rule.is) };
    }
    if (moved && lacking(f, value)) return { text: f.lacks };
    return moved && f.wanted && S.sameValue(value, "") ? { text: f.wanted } : null;
  }
  /** What the project does not have yet, without which a setting would be on and do nothing; "" for one that is off. */
  const lacking = (f, value) => (f.lacks && !["off", "false", ""].includes(String(value)) ? f.lacks : "");
  /** What a person should read of a change before it is applied, or "". */
  function warningOf(c) {
    const f = settingOf(c);
    if (!f) return c.now === "off" ? "The kit's files for it are deleted. Files you wrote stay." : "";
    return [lacking(f, c.now), f.warn || S.loosened(f.order, c.was, c.now)].filter(Boolean).join(" ");
  }

  /** The one element of a setting, made when it is first shown: a page, a search, and the agent's answer all show the same one. */
  function fieldUi(q, f) {
    const mine = settingUis.get(q.id);
    if (!mine.has(f.id)) mine.set(f.id, settingField(q, f));
    return mine.get(f.id);
  }

  /** What is said beside a row's switch: what turned it, what it needs, and what needs it. */
  function switchWords(q, state) {
    const on = state.on[q.id];
    const names = (ids) => ids.map(rowName).join(" and ");
    const because = state.because[q.id] && rowName(state.because[q.id]);
    const brought = Object.keys(state.because).filter((id) => state.because[id] === q.id);
    if (on !== q.switch.on) return on ? (because ? `Turned on, as ${because} needs it.` : `Turned on${brought.length ? `, and ${names(brought)} too, which it needs` : ""}.`) : because ? `Turned off, as it needs ${because}.` : `Turned off${brought.length ? `, and ${names(brought)} too, which ${brought.length === 1 ? "needs" : "need"} it` : ""}.`;
    const users = qs.filter((each) => each.switch?.needs.includes(q.id) && state.on[each.id]);
    if (on) return users.length ? `Needed by ${names(users.map((each) => each.id))}, so turning this off turns ${users.length === 1 ? "that" : "those"} off too.` : "";
    const lacks = q.switch.needs.filter((id) => !state.on[id]);
    return `${q.switch.found && !q.switch.on ? `${q.switch.found} ` : ""}${lacks.length ? `Turning it on turns on ${names(lacks)} too. ` : ""}Turn it on to change its settings.`;
  }
  /** A row's switch, one of as many as show it, each drawn from the answers. */
  function switchOf(q) {
    const input = h("input", { type: "checkbox", role: "switch", "aria-label": q.text, onchange: (e) => turn(q, e.target.checked) });
    const word = h("b", { "aria-hidden": "true" });
    return { el: h("label", { class: "set-switch" }, input, word), input, draw: (state) => { input.checked = state.on[q.id]; word.textContent = switchWord(state.on[q.id] ? "on" : "off"); } };
  }

  /**
   * A row's own part, on the page it stands on: its switch when it has one, what the agent suggests of it, and the place to ask
   * the agent about it, with what was asked and answered. `alone` when it is the only one there to ask about.
   */
  function rowCard(q, alone) {
    const ui = { q, optEls: [], deciders: [] };
    uis.set(q.id, ui);
    settingUis.set(q.id, settingUis.get(q.id) ?? new Map());
    const toggle = q.switch ? switchOf(q) : null;
    const tie = h("p", { class: "set-tie" });
    // Set by hand, it stays so whatever it would follow: that is said, with the way back.
    const autoBtn = h("button", { class: "link", type: "button", onclick: () => { snapshot(); ((A[q.id] ??= {}).fields ??= {})[q.switch.id] = "auto"; changed(q.id); } }, "Let it follow");
    const autoEl = h("p", { class: "set-tie", hidden: true }, h("span"), " ", autoBtn);
    const switchWhy = h("span", { class: "grow" });
    const switchUse = h("button", { class: "btn", type: "button", onclick: () => { turn(q, q.switch.recommended.on); toggle.input.focus({ preventScroll: true }); } });
    const switchRec = h("div", { class: "set-hint set-hint-rec", hidden: true }, h("span", { class: "set-star", "aria-hidden": "true" }, "★"), switchWhy, switchUse);
    const body = h("div", { class: "set-ask" }, h("div", { class: "meta" }));
    moreFor(q, ui, body);
    replyThread(q, ui, body);
    const askBtn = body.querySelector(".more-btn");
    if (askBtn && !alone) askBtn.firstChild.textContent = `Ask the agent about ${q.text}`;
    // Asking from anywhere goes to the page the row stands on, where the answer comes.
    const ask = ui.focusMore;
    ui.focusMore = () => { showRow(q); ask(); };
    ui.el = h("section", { class: `q set-card ${q.switch ? "" : "bare"}`, id: `q-${q.id}`, tabindex: "-1", "data-id": q.id, "aria-label": q.text },
      toggle ? h("div", { class: "set-top" }, toggle.el, h("div", { class: "set-title" }, h("h3", null, q.text, q.switch.since ? tag("new", `New in v${q.switch.since}`) : null), q.detail ? h("p", null, q.detail) : null, tie, autoEl)) : null, switchRec, body);
    ui.open = (open) => { if (open) showRow(q); };
    ui.draw = (state) => {
      if (!toggle) return;
      const on = state.on[q.id];
      toggle.draw(state);
      tie.textContent = switchWords(q, state);
      tie.classList.toggle("now", on !== q.switch.on);
      ui.el.classList.toggle("off", !on);
      const now = A[q.id]?.fields?.[q.switch.id];
      autoEl.hidden = q.switch.auto === undefined || isNew;
      autoEl.firstChild.textContent = now === "auto" || (!q.switch.pinned && !now) ? `Automatic: ${q.switch.follows}` : "Set by hand.";
      autoBtn.hidden = now === "auto" || !q.switch.pinned || Boolean(now);
      autoBtn.textContent = `Let it follow: ${q.switch.follows}`;
      const rec = q.switch.recommended;
      switchRec.hidden = !rec || rec.on === on;
      if (rec) { switchWhy.textContent = `The agent suggests turning this ${rec.on ? "on" : "off"}: ${rec.why}${rec.care ? ` ${rec.care}` : ""}`; switchUse.textContent = rec.on ? "Turn on" : "Turn off"; }
    };
    // The agent answered: the person is told, and goes there when they wish, so nothing they are at moves.
    ui.sync = () => {
      if (ui.unfold) {
        ui.unfold = false;
        if (!shownRow(q)) { toldOf = true; toast(`The agent answered under ${q.text}.`, "Show it", () => { showRow(q); ui.el.scrollIntoView({ block: "center" }); ui.el.focus({ preventScroll: true }); }); }
      }
      ui.drawMore?.();
      ui.drawReplies?.();
    };
    /** A setting the agent brought that the page did not show. */
    ui.addField = (f) => { placeBrought(q, f); };
    /** A setting shown another way than before, as one whose control cannot hold what the agent suggests. */
    ui.swapField = (f) => {
      const was = settingUis.get(q.id).get(f.id);
      if (!was) return;
      const focused = was.el.contains(document.activeElement);
      settingUis.get(q.id).delete(f.id);
      const made = fieldUi(q, f);
      was.el.replaceWith(made.el);
      const state = S.settingsState(qs, A);
      made.draw(state.on[q.id], state);
      if (focused) made.focus();
    };
    return ui;
  }

  // --- what is recommended ---
  /** Take the recommendations of every row that is on, as one step to undo. */
  function takeSettings() {
    if (!S.recommendedSwitches(qs, A).length && !S.recommendedSettings(qs, A).length) return false;
    snapshot();
    const taken = S.takeRecommended(qs, A);
    changed(taken[0].q.id);
    toast(`Picked ${plural(taken.length, "recommendation")}. Nothing is saved yet.`, "Undo", undo);
    return true;
  }
  /** How many would be taken at once, with those that taking one of them brings. */
  const recommendedCount = () => S.takeRecommended(qs, structuredClone(A)).length;
  const differs = (f, a, b) => !S.sameFor(f, a, b);
  /** What is recommended and not picked, each { q, f, value, why, from, read }, `f` null for a switch and `read` for one to be read first and taken by itself. */
  function openRecommendations(state) {
    return qs.flatMap((q) => {
      const s = q.switch?.recommended;
      return [...(s && s.on !== state.on[q.id] ? [{ q, f: null, value: s.on ? "on" : "off", why: s.why, from: "", read: s.care ?? "" }] : []),
        ...(state.on[q.id] ? q.fields.filter((f) => f.recommended && S.settingShown(q, f, A) && differs(f, S.settingValue(f, A, q.id), f.recommended.value)).map((f) => ({ q, f, value: f.recommended.value, why: f.recommended.why, from: f.recommended.by === "agent" ? "" : f.recommended.from, read: f.care || f.warn || "" })) : [])];
    });
  }

  // --- what will change ---
  const changeList = h("ul", { class: "change-rows" });
  const changeNone = h("p", { class: "muted desc-sm" }, "Nothing yet. Change a setting, and it is listed here with a way to undo it.");
  const changeHead = h("h2", { tabindex: "-1" }, isNew ? "What you changed" : "What will change");
  const changeCount = h("span", { class: "muted num" });
  const gapBtn = h("button", { class: "chip chip-gap", type: "button", hidden: true, onclick: () => settingsGap() });
  const changePanel = h("section", { class: "set-changes", "aria-label": changeHead.textContent }, h("div", { class: "set-changes-head" }, changeHead, changeCount), changeList, changeNone, gapBtn);

  /** Whether a change is what the agent suggests, however it came to be picked. */
  const ofAgent = (c) => {
    const f = settingOf(c);
    return f ? f.recommended?.by === "agent" && S.sameJson(f.recommended.value, c.now) : byId.get(c.row).switch.recommended?.on === (c.now === "on");
  };
  /** What changed in a list of entries, a line for each: one added, with what is in it, one taken out, and each field of one that changed. */
  function entryLines(f, was, now) {
    f = S.fieldNow(qs, A, f);
    const [before, after] = [was || [], now || []].map((list) => (Array.isArray(list) ? list : []));
    const [first] = f.columns;
    // One entry alone holds every word of such a column, so none written is all of them.
    const held = (c, entry, among) => (c.cover && among.length === 1 && entry[c.id] == null ? c.options.filter((o) => !o.gone && !o.id.includes(":")).map((o) => o.id) : entry[c.id]);
    const nameIn = (entry, i) => String(entry[first.id] ?? "") || `Number ${i + 1}`;
    const wordsIn = (entry) => f.columns.filter((c) => c !== first).map((c) => cellWords(c, entry[c.id])).filter(Boolean).join(" · ");
    // An entry is the one of its name, or, renamed, the one in its place.
    const taken = new Set();
    const pairs = after.map((entry, i) => {
      let at = before.findIndex((each, n) => !taken.has(n) && each[first.id] === entry[first.id]);
      if (at < 0 && before.length === after.length && !taken.has(i) && !after.some((each) => each[first.id] === before[i][first.id])) at = i;
      if (at >= 0) taken.add(at);
      return [at < 0 ? null : before[at], entry, i, at];
    });
    const lines = pairs.flatMap(([old, entry, i]) => {
      if (!old) return [`Added ${nameIn(entry, i)}${wordsIn(entry) ? `: ${wordsIn(entry)}` : ""}`];
      const cells = (c) => [held(c, old, before) ?? "", held(c, entry, after) ?? ""];
      const moved = f.columns.filter((c) => !S.sameValue(...cells(c)));
      return moved.length ? [`${nameIn(old, i)}: ${moved.map((c) => `${c.label.toLowerCase()} ${cells(c).map((value) => cellWords(c, value) || "none").join(" → ")}`).join("; ")}`] : [];
    });
    before.forEach((entry, n) => { if (!taken.has(n)) lines.push(`Removed ${nameIn(entry, n)}`); });
    // Those in both, as they stood and as they stand.
    const kept = pairs.map(([, , , at]) => at).filter((at) => at >= 0);
    if (kept.some((at, i) => i && at < kept[i - 1])) lines.push("Put in another order");
    return lines;
  }
  /** A change in words: what it was and what it is, or for a list of entries what changed in it. */
  function changeWords(c) {
    const f = settingOf(c);
    if (f?.kind === "rows" && Array.isArray(c.now || []) && (c.now || []).length + (c.was || []).length) return entryLines(f, c.was, c.now).map((line) => h("span", { class: "change-words" }, line));
    return [h("span", { class: "change-words" }, h("span", { class: "sr" }, "from "), h("s", null, near(wasWords(c), 120)), h("span", { "aria-hidden": "true" }, " → "), h("span", { class: "sr" }, " to "), nowWords(c))];
  }

  /** What the person changed. */
  /** The changes drawn in place: a line that stays is the same element, a new one comes in, and one undone goes. */
  function drawChanges(all) {
    const state = all;
    const at = (c) => `${c.row}\n${c.id}`;
    const now = new Set(state.changes.map(at));
    for (const [k, el] of changeEls) if (!now.has(k)) { el.remove(); changeEls.delete(k); }
    state.changes.forEach((c, i) => {
      let el = changeEls.get(at(c));
      const fresh = !el;
      if (fresh) changeEls.set(at(c), el = h("li"));
      const q = byId.get(c.row);
      const isSwitch = c.id === q.switch?.id;
      const said = JSON.stringify([c.was, c.now, c.because, ofAgent(c)]);
      if (el.dataset.said !== said) {
        el.dataset.said = said;
        const back = () => {
          if (isSwitch) { if (c.now === "auto") { snapshot(); delete A[q.id].fields[q.switch.id]; changed(q.id); } else turn(q, c.was === "on"); }
          else setTo(q, settingOf(c), c.was);
          changeHead.focus({ preventScroll: true });
        };
        el.replaceChildren(...[h("button", { class: "change-name", type: "button", onclick: () => seeSetting(q, settingOf(c)) }, nameOf(c)), c.because ? h("span") : h("button", { class: "link", type: "button", "aria-label": `Undo ${nameOf(c)}`, onclick: back }, "Undo"),
          changeWords(c), c.because ? h("span", { class: "change-words muted" }, c.now === "on" ? `${rowName(c.because)} needs it` : `It needs ${rowName(c.because)}`) : ofAgent(c) ? h("span", { class: "change-words muted" }, "As the agent suggests") : null].flat().filter(Boolean));
      }
      if (changeList.children[i] !== el) changeList.insertBefore(el, changeList.children[i] ?? null);
      if (fresh && built) M.enter(el);
    });
    changeNone.hidden = state.changes.length > 0 || state.missing.length + state.wrong.length > 0;
    changeList.hidden = !state.changes.length;
    changeCount.textContent = state.changes.length || "";
    const gaps = state.missing.length + state.wrong.length;
    gapBtn.hidden = !gaps;
    gapBtn.textContent = `${gaps} to fill in first`;
  }

