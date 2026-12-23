// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- what the agent suggests on a settings page --------------------------------------
  // A reply may recommend settings (features/config/lib/suggest.mjs). Each shows at its setting, as the kit's own do, and
  // under the reply, with Use it at both. Nothing is picked by it, no field being typed in is drawn again, and one the
  // page had no control for, such as the list of checks, comes as a setting to take whole or leave.

  /** The lines between what a setting is and what is suggested, as `wf config set` shows them. */
  const diffLines = (lines) => h("pre", { class: "set-diff" }, lines.map((line) => h("span", { class: line.startsWith("+") ? "d-add" : line.startsWith("-") ? "d-del" : "" }, `${line}\n`)));

  /** A setting to take whole: as it is now, or as suggested, with the lines between; an earlier suggestion stays to pick. */
  function wholeControl(q, f) {
    const id = `s-${q.id}-${f.id}`;
    const opts = h("div", { class: "set-opts" });
    const shown = h("div", { tabindex: "-1" });
    let inputs = [];
    let drawn = null;
    let own;
    function build() {
      const focused = inputs.find(({ input }) => input === document.activeElement)?.value;
      // One that is in the config by now is what it is now, not a proposal.
      const offers = f.offers.filter((o) => !S.sameJson(o.value, f.value));
      const last = offers.length - 1;
      const cards = [{ value: f.value, label: "Keep today's value", tag: stepped ? null : tag("now", "Now") }, ...offers.map((o, i) => ({ value: o.value, label: last ? `Use suggestion ${i + 1}` : "Use the suggestion", tag: i === last ? tag("rec", "★ Recommended") : null })), ...(own === undefined ? [] : [{ value: own, label: "Keep what you picked", tag: null }])];
      inputs = cards.map((c) => ({ value: c.value, input: h("input", { type: "radio", name: id, onchange: () => setTo(q, f, c.value) }) }));
      opts.replaceChildren(...cards.map((c, i) => h("label", { class: "set-opt" }, inputs[i].input, h("span", { class: "set-opt-label" }, c.label), h("span", { class: "set-tags" }, c.tag))));
      drawn = f.offers;
      // Another proposal builds the choices again: the one in focus keeps it.
      if (focused !== undefined) inputs.find(({ value }) => S.sameJson(value, focused))?.input.focus({ preventScroll: true });
    }
    return {
      el: h("div", { class: "set-line" }, opts, shown),
      focus: () => (f.offers.length ? (inputs.find(({ input }) => input.checked) ?? inputs[0]).input : shown).focus({ preventScroll: true }),
      draw(value) {
        // What the person gave it in its field, before it came whole, stays one to pick.
        const mine = f.control && ![f.value, ...f.offers.map((o) => o.value)].some((x) => S.sameJson(x, value)) ? value : own;
        if (drawn !== f.offers || !S.sameJson(mine, own)) { own = mine; build(); }
        inputs.forEach(({ value: each, input }) => { input.checked = S.sameJson(each, value); });
        // What the one picked would change, or, with none picked, what the last one would.
        // Not proposed yet, as one new after an upgrade: what it is now, and where to ask.
        opts.hidden = !f.offers.length;
        if (!f.offers.length) {
          if (shown.of !== f.offers) shown.replaceChildren(f.value === null ? h("p", { class: "muted" }, "Not set.") : typeof f.value === "object" && !Object.keys(f.value).length ? h("p", { class: "muted" }, "None yet.") : h("pre", { class: "set-diff" }, JSON.stringify(f.value, null, 2)), h("p", { class: "muted small" }, `This cannot be changed here. ${canAsk ? "Press Ask the agent below" : "Ask the agent in the chat"}, and say what you want.`));
          shown.of = f.offers;
          return;
        }
        const offer = f.offers.find((o) => S.sameJson(o.value, value) && !S.sameJson(value, f.value)) ?? f.offers.at(-1);
        if (shown.dataset.of !== String(f.offers.indexOf(offer)) || shown.of !== f.offers) {
          shown.dataset.of = String(f.offers.indexOf(offer));
          shown.of = f.offers;
          // The newest is always there to read, as its Use it is: under an earlier one that is picked, by name.
          const newest = f.offers.at(-1);
          const proposals = f.offers.filter((o) => !S.sameJson(o.value, f.value));
          const lines = (each) => [h("p", { class: "muted small" }, `What ${proposals.length > 1 ? `suggestion ${proposals.indexOf(each) + 1}` : "the suggestion"} changes: + is added, - is taken out.`), diffLines(each.diff)];
          shown.replaceChildren(...lines(offer), ...(offer === newest ? [] : lines(newest)));
        }
      },
    };
  }

  let suggestionBtns = [];
  /** Draw each line under a reply, those of a thread drawn again since left out; one whose thread is not in the page yet stays. */
  function drawSuggestions(state) {
    suggestionBtns = suggestionBtns.filter((each) => (each.el.isConnected ? (each.seen = true) : !each.seen));
    for (const each of suggestionBtns) each.draw(state);
  }
  /** One recommendation under the agent's reply: the setting, the value, and Use it, which goes once it is what is picked. One to be read first, or whose value only shows at its setting, is used there. */
  function suggestionLine(s) {
    const q = byId.get(s.row);
    const isSwitch = q?.switch?.id === s.id;
    const f = q?.fields.find((each) => each.id === s.id);
    if (!q || !(isSwitch || f)) return null;
    const words = isSwitch ? (s.value === "on" ? "On" : "Off") : f.kind === "whole" ? "the agent suggests a change to it" : S.settingWords(f, s.value);
    const takes = isSwitch ? (s.value === "on" ? "Turn on" : "Turn off") : takeWords(f, s.value);
    const use = h("button", { class: "link", type: "button", "aria-label": `${takes}, for ${isSwitch ? q.text : f.label}`, onclick: () => {
      // The pick may draw the thread again, so the same line of it is found by its place.
      const thread = el.parentElement.closest(".more-thread");
      const nth = [...thread.querySelectorAll(".sug-acts")].indexOf(see.parentElement);
      if (isSwitch) turn(q, s.value === "on");
      else setTo(q, f, s.value);
      thread.querySelectorAll(".sug-acts")[nth]?.lastElementChild.focus({ preventScroll: true });
    } }, takes);
    const done = h("span", { class: "muted small", hidden: true });
    const needs = h("span", { class: "muted small", hidden: true });
    const see = h("button", { class: "link", type: "button", "aria-label": `Show ${isSwitch ? q.text : f.label}`, onclick: () => seeSetting(q, f) }, "Show");
    const el = h("li", null, h("span", { class: "set-star", "aria-hidden": "true" }, "★"), h("span", null, h("b", null, isSwitch ? q.text : f.label), `: ${words}. `, h("span", { class: "muted" }, s.why)), h("span", { class: "sug-acts" }, use, done, needs, see));
    const readFirst = f?.kind === "whole" || Boolean(s.care);
    const line = { el, draw(state) {
      const on = state.on[q.id];
      const taken = isSwitch ? on === (s.value === "on") : on && (f.kind === "whole" ? S.sameJson : S.sameValue)(S.settingValue(f, A, q.id), s.value);
      const asNow = isSwitch ? (s.value === "on") === q.switch.on : S.sameJson(s.value, f.value);
      done.hidden = !taken;
      done.textContent = asNow ? "Already so" : "✓ Picked";
      const hidden = !isSwitch && on && !S.settingShown(q, f, A);
      needs.hidden = !hidden;
      if (hidden) { const by = q.fields.find((each) => each.id === f.needs.field); needs.textContent = f.needs.is ? `First set “${by.label}” to ${f.needs.is.map((v) => S.settingWords(by, v)).join(" or ")}` : `First fill in “${by.label}”`; }
      // One of a row that is off, or that another setting hides, changes nothing until that does: it is shown, not used.
      use.hidden = taken || readFirst || (!isSwitch && (!on || !S.settingShown(q, f, A)));
    } };
    line.draw(S.settingsState(qs, A));
    suggestionBtns.push(line);
    return el;
  }
  /** Go to a setting, in its step and its row, opened. */
  function seeSetting(q, f = null) {
    if (receiptShown) hideReceipt();
    clearFind();
    if (stepped && q.step !== stepAt) showStep(q.step);
    openNow(q.id);
    // One that another setting hides is not there to see: that other is.
    while (f && !S.settingShown(q, f, A)) f = q.fields.find((each) => each.id === f.needs.field);
    if (f?.more) uis.get(q.id).showMore();
    const field = f && settingUis.get(q.id).get(f.id);
    (field?.el ?? uis.get(q.id).el.querySelector(".set-top")).scrollIntoView({ block: "center", behavior: M.level() === 2 ? "smooth" : "auto" });
    if (field && !field.el.disabled) field.focus();
    else uis.get(q.id).el.focus({ preventScroll: true });
  }

  /** Set one the person had emptied to its default, which its field took empty for. */
  const setSettingQuietly = (q, f) => S.setSetting(A, q, f, f.control.normal);
  let suggested = "";
  // While the page first learns what was suggested before it was opened: that is no news, so nothing comes in for it.
  let firstSuggested = false;
  /** Lay what the replies recommend over the page, each at its setting. Gives how many there are that were not there before. */
  function takeSuggested(replies) {
    const list = S.suggestionsOf(replies);
    const now = JSON.stringify(list);
    if (now === suggested) return 0;
    firstSuggested = moreSeen == null;
    const before = new Set(suggested ? JSON.parse(suggested).map((s) => JSON.stringify([s.id, s.value])) : []);
    suggested = now;
    for (const q of qs) {
      const had = q.fields.length;
      const kinds = new Map(q.fields.map((f) => [f, f.kind]));
      S.takeSuggestions(q, list);
      for (const [f, kind] of kinds) {
        if (f.kind === kind) continue;
        // Emptied, its field said the default.
        if (S.sameValue(S.settingValue(f, A, q.id), "") && !f.offers.some((o) => S.sameJson(o.value, S.settingValue(f, A, q.id)))) setSettingQuietly(q, f);
        uis.get(q.id).swapField(f);
      }
      q.fields.slice(had).forEach((f) => uis.get(q.id).addField(f));
    }
    return list.filter((s) => !before.has(JSON.stringify([s.id, s.value]))).length;
  }

  /**
   * Hold the page where the person is while replies are laid in above: the field in focus while it is in the window,
   * else the row at the top of it. Gives what to call once they are.
   */
  function holdPlace() {
    const box = document.activeElement?.matches?.("input, textarea") ? document.activeElement.getBoundingClientRect() : null;
    const typing = box && box.bottom > 0 && box.top < innerHeight ? document.activeElement : null;
    const at = typing ?? (scrollY > 0 ? document.elementFromPoint(innerWidth / 3, Math.max(90, (document.querySelector(".set-lead")?.getBoundingClientRect().bottom ?? 0) + 12))?.closest(".set-field, .set-row, .page-more") : null);
    const was = at?.getBoundingClientRect().top;
    return () => { const moved = at?.isConnected ? at.getBoundingClientRect().top - was : 0; if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: "instant" }); };
  }
