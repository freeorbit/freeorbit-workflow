// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- a settings page -----------------------------------------------------------
  // A row for each feature, with its switch, that opens in place into its settings; and beside the rows, what will
  // change. The rules, what turns with what and what counts as a change, are S.settingsState's, which the kit reads the
  // answers by too. Every pick draws all rows again from the answers, in place: nothing is built anew, so nothing jumps.
  // Whether the page asks in three steps, to set a project up; and whether going on was tried, from when what is needed is said.
  const stepped = settings && Boolean(spec.steps);
  let attempted = false;
  // Whether a row just said, by its own toast, that the agent answered under it, so the page's (77) does not write over it.
  let toldOf = false;
  const settingUis = new Map();
  const changeEls = new Map();
  const rowName = (id) => qs.find((q) => q.id === id)?.text ?? id;
  const nameOf = (c) => { const q = qs.find((each) => each.id === c.row); return c.id === q.switch?.id ? q.text : q.fields.find((f) => f.id === c.id).label; };
  const settingOf = (c) => byId.get(c.row).fields.find((f) => f.id === c.id);
  const switchWord = (value) => (value === "on" ? "On" : "Off");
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
    S.setSetting(A, q, f, value);
    changed(q.id);
  }
  /** A row turned on or off, with what turns with it; one turned on opens, so what it needs is seen. */
  function turn(q, to) {
    const before = S.settingsState(qs, A).on;
    snapshot();
    S.setSwitch(qs, A, q, to);
    if (to) uis.get(q.id).open(true);
    changed(q.id);
    const { on, changes } = S.settingsState(qs, A);
    const others = qs.filter((each) => each.id !== q.id && on[each.id] !== before[each.id]).map((each) => each.text);
    say(`${q.text} is ${to ? "on" : "off"}.${others.length ? ` ${others.join(" and ")} turned ${to ? `on too, as it needs ${others.length === 1 ? "it" : "them"}` : `off too, as ${others.length === 1 ? "it needs" : "they need"} it`}.` : ""} ${plural(changes.length, "change")}.`);
  }

  /** The control of one setting: cards to pick from, a line to type in, each saying which value is now, the default, and recommended. */
  function settingControl(q, f) {
    if (f.kind === "rows") return rowsControl(q, f);
    if (f.kind === "whole") return wholeControl(q, f);
    const id = `s-${q.id}-${f.id}`;
    // What is recommended may come while the page is open, from the agent, so its marks are drawn, never built in.
    const rec = () => f.recommended?.value;
    const is = (value, x) => (Array.isArray(value) ? value.includes(x) : value === x);
    if (f.kind === "choice" || f.kind === "many") {
      const many = f.kind === "many";
      const inputs = f.options.map((o) => h("input", { type: many ? "checkbox" : "radio", name: id, value: o.id,
        onchange: (e) => setTo(q, f, many ? f.options.filter((x) => (x.id === o.id ? e.target.checked : is(S.settingValue(f, A, q.id) || [], x.id))).map((x) => x.id) : o.id) }));
      const recTags = f.options.map(() => tag("rec", "★ Recommended"));
      const el = h("div", { class: `set-opts ${f.options.some((o) => o.why) ? "" : "plain"}` }, f.options.map((o, i) => h("label", { class: "set-opt" }, inputs[i], h("span", { class: "set-opt-label" }, o.label), o.why ? h("span", { class: "set-opt-why" }, o.why) : null,
        h("span", { class: "set-tags" }, is(f.value, o.id) && !stepped ? tag("now", "Now") : null, is(f.normal, o.id) ? tag("default", "Default") : null, recTags[i]))));
      return { el, focus: () => (inputs.find((i) => i.checked) ?? inputs[0]).focus({ preventScroll: true }), draw: (value) => inputs.forEach((input, i) => { input.checked = is(value, input.value); recTags[i].hidden = !(f.recommended && is(rec(), input.value)); }) };
    }
    const lists = f.kind === "list" || f.kind === "numbers";
    // What is no number stays as it was typed, so it is said to be wrong, here and in a draft read back.
    const number = (text) => (text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text);
    const typed = (text) => {
      if (f.kind === "number") return text.trim() === "" ? "" : number(text);
      if (!lists) return text;
      const parts = text.split(",").map((each) => each.trim()).filter(Boolean);
      return f.kind === "numbers" ? parts.map(number) : parts;
    };
    const text = (value) => (Array.isArray(value) ? value.join(", ") : String(value ?? ""));
    const input = h("input", { type: "text", id, inputmode: f.kind === "number" ? "decimal" : null, spellcheck: "false", autocomplete: "off", placeholder: f.placeholder || null, "aria-describedby": `${id}-help ${id}-err`, "aria-labelledby": `${id}-label`, "aria-required": f.must ? "true" : null,
      oninput: (e) => setTo(q, f, typed(e.target.value), true) });
    const err = h("span", { class: "field-err", id: `${id}-err`, role: "status" });
    const mark = (kind, words, value) => S.sameValue(value, "") ? null : h("span", { class: "set-mark" }, tag(kind, words), h("span", null, S.settingWords(f, value)));
    const recWords = h("span");
    const recMark = h("span", { class: "set-mark" }, tag("rec", "★ Recommended"), recWords);
    const el = h("div", { class: "set-line" }, h("div", { class: "set-input" }, input, f.unit ? h("span", { class: "muted small" }, f.unit) : null, lists ? h("span", { class: "muted small" }, "Commas between") : null),
      h("div", { class: "set-tags" }, S.sameValue(f.value, f.normal) || stepped ? null : mark("now", "Now", f.value), mark("default", "Default", f.normal), recMark), err);
    return {
      el, focus: () => input.focus({ preventScroll: true }),
      draw: (value, problem) => {
        // What is typed stays as it is typed: only a value set some other way is written into the field.
        if (document.activeElement !== input || !S.sameValue(typed(input.value), value)) input.value = text(value);
        recMark.hidden = !f.recommended || S.sameValue(rec(), f.normal);
        recWords.textContent = f.recommended ? S.settingWords(f, rec()) : "";
        err.textContent = problem;
        input.setAttribute("aria-invalid", String(Boolean(problem)));
      },
    };
  }

  /** What a button that takes a value says: the value, so it is never "it"; a long one is beside the button to read. */
  const takeWords = (f, value) => { const words = S.settingWords(f, value); return f.kind === "whole" ? "Use this change" : S.sameValue(value, "") ? "Leave it empty" : words.length <= 28 ? `Set to ${words}` : "Use this value"; };
  /** One setting: its name and key, what changed with Undo, what it does, its control, and the recommendation with why. */
  function settingField(q, f) {
    const id = `s-${q.id}-${f.id}`;
    const control = settingControl(q, f);
    const was = h("span", { class: "set-was" });
    const undoBtn = h("button", { class: "link set-undo", type: "button", "aria-label": stepped ? `Use the default for ${f.label}` : `Undo the change to ${f.label}`, onclick: () => { setTo(q, f, f.value); control.focus(); } }, stepped ? "Use the default" : "Undo");
    const useBtn = h("button", { class: "link", type: "button", onclick: () => { setTo(q, f, f.recommended.value); control.focus(); } });
    const whyText = h("span");
    const whyFrom = h("span", { class: "muted" });
    // For a list, what the suggestion adds and takes out.
    const whyLines = h("div");
    const why = h("p", { class: "set-why", hidden: true }, h("span", { class: "set-star", "aria-hidden": "true" }, "★"), h("span", null, whyText, whyFrom, " ", useBtn));
    // What to read before it is taken, which a recommendation may bring while the page is open.
    const careText = h("p", { class: "set-care", hidden: true });
    let told = null;
    const el = h("fieldset", { class: `set-field ${f.kind === "rows" ? "of-rows" : ""}`, "data-setting": f.id },
      h("legend", { class: "sr" }, f.label),
      h("div", { class: "set-head" }, h("span", { class: "set-label", id: `${id}-label` }, f.label), f.since ? tag("new", `New in v${f.since}`) : null, h("code", { class: "set-key" }, f.id), was, undoBtn),
      f.help ? h("p", { class: "set-help", id: `${id}-help` }, f.help) : null,
      control.el,
      whyLines,
      careText,
      why);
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
        const found = f.start?.from && S.sameValue(value, f.start.value);
        was.textContent = !moved ? "" : !stepped ? `● Changed from “${S.settingWords(f, f.value)}”` : found ? `● ${f.start.from}` : S.sameValue(f.normal, "") ? "" : "● Changed from the default";
        undoBtn.hidden = !moved || (stepped && S.sameValue(f.normal, ""));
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
        if (rec) useBtn.style.visibility = (f.kind === "whole" ? S.sameJson : S.sameValue)(value, rec.value) ? "hidden" : "";
        control.draw(value, problem);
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

  /** A feature's row: its switch, its name, which opens it, what is changed or missing in it, and its settings with a place to ask the agent. */
  function settingsRow(q) {
    const openKey = `wf-ask:open:${key}:${spec.id}`;
    const ui = { q, optEls: [], deciders: [] };
    uis.set(q.id, ui);
    const fold = h("div", { class: "set-fold", id: `b-${q.id}` });
    // The facts a set-up asks first are all there to fill in, so their rows stay open.
    const flat = stepped && q.step === 1;
    const btn = flat ? h("span", { id: `t-${q.id}` }, q.text) : h("button", { class: "set-name", type: "button", id: `t-${q.id}`, "aria-expanded": "false", "aria-controls": `b-${q.id}`, onclick: () => ui.open(!ui.isOpen) }, q.text);
    const toggle = q.switch ? h("input", { type: "checkbox", role: "switch", "aria-labelledby": `t-${q.id}`, onchange: (e) => turn(q, e.target.checked) }) : null;
    const word = h("b", { "aria-hidden": "true" });
    const chips = h("div", { class: "set-chips" });
    const hint = h("div", { class: "set-hint" });
    const hintText = h("span", { class: "grow" });
    const switchWhy = h("span", { class: "grow" });
    const switchUse = h("button", { class: "btn", type: "button", onclick: () => { turn(q, q.switch.recommended.on); toggle.focus({ preventScroll: true }); } });
    const switchRec = h("div", { class: "set-hint set-hint-rec", hidden: true }, h("span", { class: "set-star", "aria-hidden": "true" }, "★"), switchWhy, switchUse);
    if (q.switch) hint.append(hintText, h("button", { class: "btn", type: "button", onclick: () => { turn(q, true); toggle.focus({ preventScroll: true }); } }, "Turn on"));
    const fields = [];
    settingUis.set(q.id, new Map());
    const made = (f) => { const one = settingField(q, f); fields.push(one); settingUis.get(q.id).set(f.id, one); return one.el; };
    const meta = h("div", { class: "meta" });
    // The less common settings, made when they are first looked at: there may be dozens, and few pages need them.
    const rest = q.fields.filter((f) => f.more);
    const moreWords = h("span");
    const moreEl = h("details", { class: "set-more", hidden: !rest.length, ontoggle: () => { if (moreEl.open) ui.showMore(); } }, h("summary", null, moreWords));
    let madeMore = false;
    /** Open the less common settings, made if they are not yet. */
    ui.showMore = () => {
      if (!madeMore) { madeMore = true; moreEl.append(...rest.map(made)); fields.forEach((f) => f.draw(S.settingsState(qs, A).on[q.id], S.settingsState(qs, A))); }
      moreEl.open = true;
    };
    ui.closeMore = () => { moreEl.open = false; };
    ui.moreOpen = () => moreEl.open;
    /** Whether More settings is there to open: not while a search finds only others of the row. */
    ui.offerMore = (offered) => { moreEl.classList.toggle("set-out", !offered); };
    const body = h("div", { class: "set-in" }, q.switch ? [switchRec, hint] : null, q.fields.filter((f) => !f.more).map(made), moreEl, meta);
    if (rest.some((f) => f.since)) ui.showMore();
    /** A setting the agent brought, after the row's own. */
    ui.addField = (f) => { const el = made(f); el.classList.toggle("set-out", Boolean(openBefore)); moreEl.before(el); };
    /** A setting shown another way than before, as one whose control cannot hold what the agent suggests. */
    ui.swapField = (f) => {
      const was = settingUis.get(q.id).get(f.id);
      if (!was) return;
      fields.splice(fields.indexOf(was), 1);
      const at = was.el.nextSibling;
      const parent = was.el.parentNode;
      const focused = was.el.contains(document.activeElement);
      const out = was.el.classList.contains("set-out");
      was.el.remove();
      const el = made(f);
      el.classList.toggle("set-out", out);
      parent.insertBefore(el, at);
      const state = S.settingsState(qs, A);
      settingUis.get(q.id).get(f.id).draw(state.on[q.id], state);
      if (focused) settingUis.get(q.id).get(f.id).focus();
    };
    moreFor(q, ui, body);
    replyThread(q, ui, body);
    // Asking in a closed row opens it first, since nothing in one that is closed takes focus.
    const ask = ui.focusMore;
    ui.focusMore = () => { ui.open(true); ask(); };
    fold.append(h("div", null, body));
    ui.el = h("section", { class: `q set-row ${q.switch ? "" : "always"} ${flat ? "flat open" : ""}`, id: `q-${q.id}`, tabindex: "-1", "data-id": q.id, "aria-labelledby": `t-${q.id}` },
      h("div", { class: "set-top" }, q.switch ? h("label", { class: "set-switch" }, toggle, word) : null, h("div", { class: "set-title" }, h("h3", null, btn), q.detail ? h("p", null, q.detail) : null), chips, flat ? null : h("span", { class: "set-chev", "aria-hidden": "true" })), fold);
    ui.isOpen = flat;
    ui.open = (open) => {
      if (flat) return;
      ui.isOpen = open;
      ui.el.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", String(open));
      // What a search opens is not what the person left open.
      if (!openBefore) session.set(openKey, { hash: spec.hash, rows: qs.filter((each) => uis.get(each.id)?.isOpen).map((each) => each.id) });
    };
    let said = "";
    ui.draw = (state) => {
      const on = state.on[q.id];
      const turned = Boolean(q.switch) && on !== q.switch.on;
      const mine = state.changes.filter((c) => c.row === q.id && c.id !== q.switch?.id).length;
      const gaps = [...state.missing, ...state.wrong].filter((each) => each.row === q.id).length;
      const needs = (q.switch?.needs ?? []).filter((id) => !state.on[id]).map(rowName);
      if (toggle) toggle.checked = on;
      word.textContent = on ? "On" : "Off";
      ui.el.classList.toggle("off", !on);
      ui.el.classList.toggle("changed", turned || mine > 0);
      const because = state.because[q.id] && rowName(state.because[q.id]);
      const rec = q.switch?.recommended;
      const news = q.fields.filter((f) => f.since).length + (q.switch?.since ? 1 : 0);
      const brought = Object.keys(state.because).filter((id) => state.because[id] === q.id).map(rowName);
      const list = [
        !on && !turned && needs.length ? ["", `Needs ${needs.join(", ")}`] : null,
        turned ? ["changed", on ? (because ? `● On: ${because} needs it` : `● Turned on${brought.length ? `, and ${brought.join(", ")} too` : ""}`) : because ? `● Off: it needs ${because}` : "● Turned off"] : null,
        news && !flat ? ["new", q.switch?.since ? "New" : `${news} new`] : null,
        mine && !flat ? ["changed", stepped ? `● ${mine} changed from the default` : `● ${mine} changed`] : null,
        rec && rec.on !== on ? ["", `★ Agent: turn ${rec.on ? "on" : "off"}`] : null,
        gaps && (!flat || attempted) ? ["gap", `! ${gaps} to fill in`] : null,
      ].filter(Boolean);
      if (said !== JSON.stringify(list)) {
        const first = said === "";
        said = JSON.stringify(list);
        chips.replaceChildren(...list.map(([kind, text]) => h("span", { class: `chip ${kind ? `chip-${kind}` : ""}` }, text)));
        if (!first && list.length) M.enter(chips);
      }
      switchRec.hidden = !rec || rec.on === on;
      if (rec) { switchWhy.textContent = `The agent suggests turning this ${rec.on ? "on" : "off"}: ${rec.why}${rec.care ? ` ${rec.care}` : ""}`; switchUse.textContent = rec.on ? "Turn on" : "Turn off"; }
      hint.hidden = on || !switchRec.hidden;
      const why = q.switch?.start && !q.switch.start.on ? q.switch.start.from : "";
      if (!on) hintText.textContent = why ? `Off. ${why}` : needs.length ? `Off. Turning it on turns on ${needs.join(" and ")} too.` : fields.length ? "Off. Turn it on to change these." : "Off.";
      fields.forEach((f) => f.draw(on, state));
      if (rest.length) {
        const ids = new Set(rest.map((f) => f.id));
        const moved = state.changes.filter((c) => c.row === q.id && ids.has(c.id)).length;
        const open = rest.filter((f) => f.recommended && !(f.kind === "whole" ? S.sameJson : S.sameValue)(S.settingValue(f, A, q.id), f.recommended.value)).length;
        moreWords.textContent = `${q.fields.length > rest.length ? "More settings" : "Settings"} (${rest.length})${moved ? ` · ${moved} changed` : ""}${open ? ` · ${open} suggested` : ""}`;
      }
    };
    // The agent answered under this row, so it opens to show it; not while the person types in another, whose field it would push away.
    ui.sync = () => {
      if (ui.unfold) {
        ui.unfold = false;
        const busy = document.activeElement?.closest?.(".set-row");
        toldOf = (stepped && q.step !== stepAt) || ui.el.classList.contains("set-out") || Boolean(busy && busy !== ui.el && document.activeElement.matches("input, textarea"));
        if (toldOf) toast(`The agent answered under ${q.text}.`, "Show it", () => { clearFind(); openNow(q.id); go(q.id, true); });
        else ui.open(true);
      }
      ui.drawMore?.();
      ui.drawReplies?.();
    };
    ui.takeRec = () => {
      if (takeSettings(q)) return true;
      // One to be read first is shown, not taken.
      const s = q.switch?.recommended;
      const turn = s?.care && s.on !== S.settingsState(qs, A).on[q.id];
      const f = turn ? null : q.fields.find((each) => (each.care || each.extra) && each.recommended && !(each.kind === "whole" ? S.sameJson : S.sameValue)(S.settingValue(each, A, q.id), each.recommended.value));
      if (!turn && (!f || !S.settingsState(qs, A).on[q.id])) return false;
      seeSetting(q, f);
      toast("Not picked yet: read this suggestion, then press its button.");
      return true;
    };
    return ui.el;
  }

  /** Open a row at once, with no fold to wait for, so what is in it can be scrolled to. */
  function openNow(id) {
    const ui = uis.get(id);
    if (ui.isOpen) return;
    const fold = ui.el.querySelector(".set-fold");
    fold.style.transition = "none";
    ui.open(true);
    fold.getBoundingClientRect();
    fold.style.transition = "";
  }

  /** Take the recommendations of one row, or of every row that is on, as one step to undo. */
  function takeSettings(only = null) {
    const mine = only ? ({ q }) => q.id === only.id : atOnce;
    if (!S.recommendedSwitches(qs, A).some(mine) && !S.recommendedSettings(qs, A).some(mine)) return false;
    snapshot();
    const taken = S.takeRecommended(qs, A, mine);
    changed(taken[0].q.id);
    toast(`Picked ${plural(taken.length, "recommendation")}. Nothing is saved yet.`, "Undo", undo);
    return true;
  }
  // In a set-up, only what is on the step beside the button: the facts typed in the first are not written over from the next.
  const atOnce = ({ q }) => !stepped || q.step === 2;
  /** How many would be taken at once, with those that taking one of them brings. */
  const recommendedCount = () => S.takeRecommended(qs, structuredClone(A), atOnce).length;
  const useAllBtn = h("button", { class: "btn", type: "button", onclick: () => { takeSettings(); settingsHead.focus({ preventScroll: true }); } });
  // Each setting an upgrade brought, one after another.
  const news = qs.flatMap((q) => [...(q.switch?.since ? [{ q, f: null }] : []), ...(q.fields ?? []).filter((f) => f.since).map((f) => ({ q, f }))]);
  let newsAt = -1;
  const newsBtn = h("button", { class: "btn news-btn", type: "button", onclick: () => {
    newsAt = (newsAt + 1) % news.length;
    newsBtn.textContent = news.length > 1 ? `Next new setting (${newsAt + 1} of ${news.length})` : "Show the new setting";
    seeSetting(news[newsAt].q, news[newsAt].f);
  } }, news.length === 1 ? "Show the new setting" : `Show ${news.length} new settings`);
  const lookText = h("p", { class: "muted small set-look", hidden: true });
  const settingsHead = h("h2", { tabindex: "-1" }, stepped ? "Features" : "Settings");

  // --- what will change ---
  const changeList = h("ul", { class: "change-rows" });
  const changeNone = h("p", { class: "muted desc-sm" }, stepped ? "Nothing yet. What you change shows here." : "Nothing yet. Turn a feature on or off, or change a setting, and it shows here.");
  const changeHead = h("h2", { tabindex: "-1" }, stepped ? "Changed from the default" : "What will change");
  const changeCount = h("span", { class: "muted num" });
  const gapBtn = h("button", { class: "chip chip-gap", type: "button", hidden: true, onclick: () => settingsGap() });
  const changePanel = h("aside", { class: "set-changes", "aria-label": changeHead.textContent }, h("div", { class: "set-changes-head" }, changeHead, changeCount), changeList, changeNone, gapBtn,
    h("p", { class: "muted small" }, ...(stepped ? ["Nothing is saved until you have checked it all in the last step, and the agent has shown you the files."] : ["Apply saves these in ", h("code", null, ".workflow/config.json"), " and updates the kit's docs, agent files, and GitHub files to match. The kit's files for a feature you turn off are deleted; files you wrote stay. Nothing is committed."])));

  /** Whether a change is what the agent suggests, however it came to be picked. */
  const ofAgent = (c) => {
    const f = settingOf(c);
    return f ? f.recommended?.by === "agent" && S.sameJson(f.recommended.value, c.now) : byId.get(c.row).switch.recommended?.on === (c.now === "on");
  };
  /** The changes drawn in place: a line that stays is the same element, a new one comes in, and one undone goes. */
  function drawChanges(all) {
    // Beside a set-up's features go their own changes; what the first step asks is in the last.
    const state = stepped ? { ...all, changes: all.changes.filter((c) => byId.get(c.row).step === 2), missing: all.missing.filter((m) => byId.get(m.row).step === 2), wrong: all.wrong.filter((w) => byId.get(w.row).step === 2) } : all;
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
          if (isSwitch) turn(q, c.was === "on");
          else setTo(q, q.fields.find((f) => f.id === c.id), c.was);
          changeHead.focus({ preventScroll: true });
        };
        el.replaceChildren(h("b", null, nameOf(c)), c.because ? h("span") : h("button", { class: "link", type: "button", "aria-label": `Undo ${nameOf(c)}`, onclick: back }, "Undo"),
          h("span", { class: "change-words" }, h("span", { class: "sr" }, "from "), h("s", null, wasWords(c)), h("span", { "aria-hidden": "true" }, " → "), h("span", { class: "sr" }, " to "), nowWords(c), c.because ? h("span", { class: "muted" }, c.now === "on" ? ` · ${rowName(c.because)} needs it` : ` · it needs ${rowName(c.because)}`) : ofAgent(c) ? h("span", { class: "muted" }, " · as the agent suggests") : null));
      }
      if (changeList.children[i] !== el) changeList.insertBefore(el, changeList.children[i] ?? null);
      if (fresh && built) M.enter(el);
    });
    changeNone.hidden = state.changes.length > 0;
    changeList.hidden = !state.changes.length;
    changeCount.textContent = state.changes.length || "";
    const gaps = state.missing.length + state.wrong.length;
    gapBtn.hidden = !gaps;
    gapBtn.textContent = `! ${gaps} to fill in before you apply`;
  }

  /** Go to the first setting that must be filled in or is wrong, its row opened; false when there is none. */
  function settingsGap(step = null) {
    const { missing, wrong } = S.settingsState(qs, A);
    const first = qs.flatMap((q) => [...missing, ...wrong].filter((each) => each.row === q.id && (!step || q.step === step)))[0];
    if (!first) return false;
    attempted = true;
    settingsDraw();
    if (stepped) showStep(byId.get(first.row).step);
    clearFind();
    openNow(first.row);
    if (byId.get(first.row).fields.find((f) => f.id === first.id)?.more) uis.get(first.row).showMore();
    const field = settingUis.get(first.row).get(first.id);
    field.el.scrollIntoView({ block: "center", behavior: M.level() === 2 ? "smooth" : "auto" });
    field.focus();
    return true;
  }

  function settingsDraw() {
    const state = S.settingsState(qs, A);
    for (const q of qs) uis.get(q.id)?.draw?.(state);
    drawChanges(state);
    if (stepped) drawCheck(state);
    const n = recommendedCount();
    drawSuggestions(state);
    useAllBtn.style.visibility = n ? "" : "hidden";
    useAllBtn.textContent = `Pick ${plural(n, "recommendation")}`;
    // Those the button leaves out are named, so nobody takes them for picked.
    const left = qs.filter((q) => atOnce({ q })).flatMap((q) => {
      const s = q.switch?.recommended;
      return [...(s?.care && s.on !== state.on[q.id] ? [q.text] : []), ...(state.on[q.id] ? q.fields.filter((f) => (f.care || f.extra) && f.recommended && S.settingShown(q, f, A) && !(f.kind === "whole" ? S.sameJson : S.sameValue)(S.settingValue(f, A, q.id), f.recommended.value)).map((f) => f.label) : [])];
    });
    lookText.hidden = !left.length;
    lookText.textContent = left.length ? `${n ? "Not among them, for" : "Suggested, for"} you to look at one by one: ${left.join("; ")}.` : "";
  }

  /** The rows the person wrote a reply to the agent under. */
  const repliesGiven = () => qs.filter((q) => A[q.id]?.reply);
  const toChanges = h("button", { class: "link to-changes", type: "button", onclick: () => { changePanel.scrollIntoView({ block: "start", behavior: M.level() === 2 ? "smooth" : "auto" }); changeHead.focus({ preventScroll: true }); } });
  function settingsFooter() {
    if (stepped) return stepFooter();
    const { changes, missing, wrong } = S.settingsState(qs, A);
    const gaps = missing.length + wrong.length;
    takeAllBtn.hidden = true;
    markOpenBtn.hidden = true;
    selbar.hidden = true;
    toChanges.textContent = plural(changes.length, "change");
    const replied = repliesGiven().length;
    statusEl.replaceChildren(...(changes.length ? [toChanges] : [h("span", null, "No changes yet")]), replied ? ` · ${plural(replied, "reply", "replies")}` : "", gaps ? ` · ${gaps} to fill in` : "");
    sendBtn.firstChild.textContent = changes.length ? `${sent ? "Apply again: " : "Apply "}${plural(changes.length, "change")}` : replied ? `Send your ${replied === 1 ? "reply" : "replies"}` : "Finish without changes";
  }

  /** The page's rows, under a label for each group, with what will change beside them. */
  function settingsBody(list = qs) {
    if (stepped && list === qs) return steppedBody();
    const rows = h("div", { class: "set-rows" }, h("div", { class: "set-lead" }, settingsHead, stepped ? h("span", { class: "grow" }) : findBox, news.length ? newsBtn : null, useAllBtn), lookText, stepped ? null : findSaid);
    let group;
    for (const q of list) {
      if (q.group && q.group !== group) rows.append(h("div", { class: "group-label" }, q.group));
      group = q.group;
      rows.append(settingsRow(q));
    }
    // Its height, for what is scrolled to or tabbed to to stop below it.
    if (!stepped) new ResizeObserver(([entry]) => document.documentElement.style.setProperty("--lead", `${Math.ceil(entry.borderBoxSize[0].blockSize)}px`)).observe(rows.querySelector(".set-lead"));
    return h("div", { class: "set-page" }, rows, changePanel, sayEl);
  }
  /** Open the rows the page starts on, with `id`, the one its address names. Gives whether this build is new here and was asked for on a row. */
  function settingsOpenAt(id) {
    // Loaded again, the page keeps the rows as the person left them; another build of it opens on the row it was asked for.
    const kept = session.get(`wf-ask:open:${key}:${spec.id}`);
    const same = kept?.hash === spec.hash && Array.isArray(kept.rows);
    for (const row of [...(same ? kept.rows : [spec.open]), id]) uis.get(row)?.open?.(true);
    return !same && Boolean(spec.open);
  }
  // --- find a setting ---
  // Every word typed must be in a setting's name, key, words, choices, or value, one of them at least; the rest may be in its row's name.
  let openBefore = null;
  const findBox = h("input", { class: "set-find grow", type: "search", placeholder: "Find a setting, such as branch or review", "aria-label": "Find a setting", autocomplete: "off", oninput: () => findSettings(), onkeydown: (e) => { if (e.key === "Escape" && findBox.value) { e.stopPropagation(); clearFind(); } } });
  const findSaid = h("p", { class: "muted small set-found", role: "status", hidden: true });
  const wordsIn = new Map();
  const textOf = (f) => { if (!wordsIn.has(f)) wordsIn.set(f, `${f.label} ${f.id} ${f.help} ${f.options.map((o) => `${o.label} ${o.why ?? ""}`).join(" ")} ${f.options.length ? "" : JSON.stringify(f.value)}`.toLowerCase()); return wordsIn.get(f); };
  /** Show only the settings that hold what is typed, in their rows, opened; with nothing typed, the page as it was. */
  function findSettings() {
    const words = findBox.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length && !openBefore) openBefore = new Map(qs.map((q) => [q.id, { open: uis.get(q.id).isOpen, more: uis.get(q.id).moreOpen() }]));
    const lead = findBox.closest(".set-lead");
    const host = lead.parentElement;
    // Rows open and close at once, so what is scrolled to next is where it will be.
    host.classList.add("finding");
    let found = 0;
    for (const q of qs) {
      const ui = uis.get(q.id);
      const row = q.text.toLowerCase();
      const hits = new Set(!words.length ? q.fields : q.fields.filter((f) => words.every((w) => textOf(f).includes(w) || row.includes(w)) && words.some((w) => textOf(f).includes(w))));
      found += words.length ? hits.size : 0;
      // One that another setting hides is shown by that other.
      for (const f of hits) if (f.needs) hits.add(q.fields.find((each) => each.id === f.needs.field));
      const named = words.length > 0 && words.every((w) => row.includes(w));
      ui.el.classList.toggle("set-out", words.length > 0 && !hits.size && !named);
      if (words.length) {
        ui.open(hits.size > 0);
        const inMore = [...hits].some((f) => f.more);
        if (inMore) ui.showMore();
        else ui.closeMore();
        ui.offerMore(inMore || !hits.size);
      } else if (openBefore) {
        const was = openBefore.get(q.id);
        ui.open(was.open);
        ui.offerMore(true);
        if (was.more) ui.showMore();
        else ui.closeMore();
      }
      for (const [id, one] of settingUis.get(q.id)) one.el.classList.toggle("set-out", words.length > 0 && hits.size > 0 && ![...hits].some((f) => f.id === id));
    }
    if (!words.length) openBefore = null;
    for (const label of document.querySelectorAll(".set-rows > .group-label")) {
      let row = label.nextElementSibling;
      let any = false;
      for (; row && !row.classList.contains("group-label"); row = row.nextElementSibling) any ||= !row.classList.contains("set-out");
      label.classList.toggle("set-out", !any);
    }
    findSaid.hidden = !words.length;
    findSaid.textContent = !words.length ? "" : found ? `${plural(found, "setting")} found. Esc shows them all again.` : "No setting found. Try another word, or ask the agent in the chat.";
    host.getBoundingClientRect();
    host.classList.remove("finding");
    // Typed from far down the page, the results are brought up to where the search is.
    const over = host.getBoundingClientRect().top - parseFloat(getComputedStyle(lead).top || 0);
    if (words.length && over < 0) scrollBy({ top: over, behavior: "instant" });
  }
  /** Show every setting again. */
  function clearFind() {
    if (!findBox.value) return;
    findBox.value = "";
    findSettings();
  }

  /** Open every row, or close every one. */
  const settingsFold = (open) => { for (const q of qs) uis.get(q.id).open(open); };

  // Whether something was sent from this page before, which the config may hold by now.
  let sentOnce = Boolean(data.previous);
  /** What was sent, as the changes themselves and the replies, with the way back to change more. */
  function settingsReceipt(next) {
    if (stepped) return stepReceipt();
    const { changes } = S.settingsState(qs, A);
    const replied = repliesGiven();
    const again = sentOnce;
    sentOnce = true;
    const [title, words] = changes.length ? [`Sent: ${plural(changes.length, "change")}`, "The agent saves these now, and says in the chat what it did."]
      : replied.length ? [`Sent: your ${replied.length === 1 ? "reply" : "replies"}`, "The agent has it. Your settings stay as they are."]
        : ["Sent: no changes", again ? "Nothing more changes, and what you sent before still stands. To reverse it, ask the agent to open this page again, and change it back there." : "Your settings stay as they are."];
    receiptView.replaceChildren(...[
      h("h2", null, title),
      h("p", { class: "sub" }, words),
      h("div", { class: "acts" }, next ? h("button", { class: "btn primary", type: "button", onclick: () => location.assign(next.href) }, `Next waiting ask: ${next.title}`) : null,
        h("button", { class: "btn", type: "button", onclick: () => hideReceipt() }, "Back to the settings"), served ? h("a", { class: "btn", href: "/" }, "All asks") : null),
      changes.length || replied.length ? h("ol", null, changes.map((c) => h("li", null, h("div", { class: "q-t" }, nameOf(c)), h("div", { class: "a-t" }, `${wasWords(c)} → ${nowWords(c)}`))),
        replied.map((q) => h("li", null, h("div", { class: "q-t" }, `Your reply under ${q.text}`), h("div", { class: "a-t" }, A[q.id].reply)))) : null].filter(Boolean));
    receiptShow();
  }
