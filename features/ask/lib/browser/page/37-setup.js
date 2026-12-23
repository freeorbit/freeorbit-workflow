// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- setting a project up: lists of people or areas, and three steps ---------------
  // The settings page (36) in three steps: the facts only the person knows, the features, and a check of it all. Going
  // on is held only by what the step needs, any step can be gone back to, and the last one sends.

  /**
   * A list of rows, such as the people: a card each, with a field for each column, and a button for one more. A column
   * that follows from the first, such as an area's docs folder, fills in while the person has typed nothing else there.
   */
  function rowsControl(q, f) {
    const id = `s-${q.id}-${f.id}`;
    const [first] = f.columns;
    const list = h("div", { class: "set-list" });
    const err = h("p", { class: "field-err", role: "status" });
    // The columns left once in each row, whose problems are said from then on.
    const touched = [];
    const rows = () => S.settingValue(f, A, q.id) || [];
    const put = (next, typing = false) => setTo(q, f, next, typing);
    let cards = [];
    const edit = (i, change) => rows().map((r, n) => (n === i ? { ...r, ...change(r) } : r));
    function type(i, c, text) {
      put(edit(i, (r) => {
        if (c !== first) return { [c.id]: text };
        const follow = f.columns.filter((x) => x.derive && (!r[x.id] || r[x.id] === S.derived(x, r[first.id])));
        return { [c.id]: text, ...Object.fromEntries(follow.map((x) => [x.id, S.derived(x, text)])) };
      }), true);
    }
    const addBtn = h("button", { class: "btn", type: "button", onclick: () => {
      // The one who held every role alone keeps them all, until some are given to someone else.
      const all = (r) => Object.fromEntries(f.columns.filter((c) => c.cover && !r[c.id]?.length).map((c) => [c.id, c.options.map((o) => o.id)]));
      const now = rows();
      put([...(now.length === 1 ? [{ ...now[0], ...all(now[0]) }] : now), {}]);
      cards.at(-1).cells[0].input.focus();
    } }, `+ ${f.add}`);
    function card(i) {
      const cells = f.columns.map((c) => {
        const cid = `${id}-${i}-${c.id}`;
        const said = h("span", { class: "field-err", id: `${cid}-err` });
        if (c.options.length) {
          const boxes = c.options.map((o) => h("input", { type: "checkbox", value: o.id, onchange: (e) => put(edit(i, (r) => ({ [c.id]: c.options.map((x) => x.id).filter((x) => (x === o.id ? e.target.checked : (r[c.id] ?? []).includes(x))) }))) }));
          return { c, said, boxes, el: h("fieldset", { class: "set-cell wide", "aria-describedby": `${cid}-err` }, h("legend", null, c.label), h("div", { class: "set-boxes" }, c.options.map((o, n) => h("label", { title: o.why || null }, boxes[n], o.label))), said) };
        }
        const input = h("input", { type: "text", id: cid, spellcheck: "false", autocomplete: "off", placeholder: c.placeholder || null, "aria-describedby": `${cid}-err`, "aria-required": c.must ? "true" : null,
          oninput: (e) => type(i, c, e.target.value), onblur: () => { (touched[i] ??= new Set()).add(c.id); settingsDraw(); } });
        return { c, said, input, el: h("div", { class: "set-cell" }, h("label", { for: cid }, c.label), input, said) };
      });
      const gone = h("button", { class: "ghost set-gone", type: "button", onclick: () => { touched.splice(i, 1); put(rows().filter((_, n) => n !== i)); addBtn.focus({ preventScroll: true }); } }, "Remove");
      return { cells, gone, el: h("div", { class: "set-item", role: "group", style: { "--n": f.columns.filter((c) => !c.options.length).length } }, cells.map((cell) => cell.el), gone) };
    }
    return {
      el: h("div", { class: "set-line" }, list, err, h("div", null, addBtn)),
      focus: () => {
        const problems = S.rowsProblems(f, rows());
        // A role nobody holds is no one row's problem: it is given in the first one's boxes.
        const bad = problems.find((p) => p.row != null) ?? problems.find((p) => p.column != null);
        const cell = bad ? cards[bad.row ?? 0]?.cells.find((each) => each.c.id === bad.column) : cards[0]?.cells[0];
        (cell?.input ?? cell?.boxes?.[0] ?? addBtn).focus({ preventScroll: true });
      },
      draw() {
        const now = rows();
        while (cards.length > now.length) cards.pop().el.remove();
        touched.length = Math.min(touched.length, now.length);
        while (cards.length < now.length) { const one = card(cards.length); cards.push(one); list.append(one.el); if (built) M.enter(one.el); }
        const problems = S.rowsProblems(f, now);
        cards.forEach(({ cells, gone, el }, i) => {
          const name = now[i][first.id] || `${i + 1}`;
          el.setAttribute("aria-label", `${f.label}: ${name}`);
          gone.hidden = now.length === 1 && f.must;
          gone.setAttribute("aria-label", `Remove ${name}`);
          for (const { c, said, input, boxes, el: cell } of cells) {
            const v = now[i][c.id];
            if (input && input.value !== (v ?? "")) input.value = v ?? "";
            boxes?.forEach((box) => { box.checked = (v ?? []).includes(box.value); });
            // One person holds every role, so roles are asked only once there are two.
            if (c.cover) cell.hidden = now.length === 1;
            const problem = problems.find((p) => p.row === i && p.column === c.id)?.problem ?? "";
            const say = problem && (attempted || touched[i]?.has(c.id)) ? problem : "";
            said.textContent = say;
            input?.setAttribute("aria-invalid", String(Boolean(say)));
          }
        });
        const whole = problems.filter((p) => p.row == null).map((p) => p.problem).join(" ");
        err.textContent = attempted || !problems.some((p) => p.row != null) ? whole : "";
      },
    };
  }

  const STEPS = ["This project", "Features", "Check"];
  const stepKey = `wf-ask:step:${key}:${spec.id}`;
  let stepAt = 1;
  let panes = [];
  const heads = ["This project", null, "Check, then set it up"].map((text) => (text ? h("h2", { tabindex: "-1" }, text) : settingsHead));
  const stepBar = h("nav", { class: "stepper", "aria-label": "Steps" });
  const backBtn = h("button", { class: "btn", type: "button", onclick: () => showStep(stepAt - 1) }, "Back");
  const checkBody = h("div", { class: "set-check" });

  const titleOf = (at) => `${STEPS[at - 1]}, step ${at} of ${STEPS.length}: ${spec.title}`;
  function drawSteps() {
    stepBar.replaceChildren(...STEPS.map((text, i) => h("button", { type: "button", class: `step ${stepAt === i + 1 ? "on" : ""} ${stepAt > i + 1 ? "done" : ""}`, "aria-current": stepAt === i + 1 ? "step" : null, onclick: () => showStep(i + 1) }, h("span", { class: "step-n", "aria-hidden": "true" }, stepAt > i + 1 ? "✓" : i + 1), h("span", { class: "step-t" }, text))));
  }
  /** Show one step, coming in from the side it is on, with the focus on its heading. */
  function showStep(to, quiet = false) {
    if (to < 1 || to > STEPS.length || (to === stepAt && !quiet)) return;
    const was = stepAt;
    stepAt = to;
    panes.forEach((pane, i) => { pane.hidden = i + 1 !== to; });
    session.set(stepKey, { hash: spec.hash, at: to });
    titled(titleOf(to));
    drawSteps();
    settingsDraw();
    footerRefresh();
    if (quiet) return;
    M.enter(panes[to - 1], { from: to > was ? "right" : "left", duration: M.DUR.slow });
    scrollTo({ top: 0 });
    heads[to - 1].focus({ preventScroll: true });
  }
  /** Go on to the next step, or to what this one still needs; false on the last, which sends. */
  function nextStep() {
    if (stepAt === STEPS.length) return false;
    if (!settingsGap(stepAt)) showStep(stepAt + 1);
    return true;
  }
  function stepFooter() {
    takeAllBtn.hidden = true;
    markOpenBtn.hidden = true;
    selbar.hidden = true;
    if (!backBtn.isConnected) sendBtn.before(backBtn);
    backBtn.hidden = stepAt === 1;
    statusEl.replaceChildren(h("b", null, `Step ${stepAt} of ${STEPS.length}`));
    sendBtn.firstChild.textContent = stepAt < STEPS.length ? `Next: ${STEPS[stepAt]}` : "Set up the project";
  }

  /** One row of a list in a line: its first column, then the rest; one person alone holds every role, so none is said. */
  const rowWords = (f, r, alone) => f.columns.filter((c) => !(alone && c.cover)).map((c) => (c.options.length ? c.options.filter((o) => (r[c.id] ?? []).includes(o.id)).map((o) => o.label).join(", ") : r[c.id])).filter(Boolean).join(" · ");
  /** The last step: everything that was said, each with the way back to it, and what happens next. */
  function drawCheck(state) {
    if (stepAt !== STEPS.length) return;
    const change = (q, f) => h("button", { class: "link", type: "button", "aria-label": `Change ${f?.label ?? q.text}`, onclick: () => { showStep(q.step); uis.get(q.id).open(true); const field = f && settingUis.get(q.id).get(f.id); (field?.el ?? uis.get(q.id).el).scrollIntoView({ block: "center" }); if (field) field.focus(); else uis.get(q.id).el.focus({ preventScroll: true }); } }, "Change");
    const line = (label, words, btn) => h("div", { class: "set-said" }, h("dt", null, label), h("dd", null, [words].flat().map((w) => h("div", null, w))), btn);
    const facts = qs.filter((q) => q.step === 1).flatMap((q) => q.fields.filter((f) => S.settingShown(q, f, A)).map((f) => {
      const value = S.settingValue(f, A, q.id);
      return line(f.label, f.kind === "rows" ? (value || []).map((r) => rowWords(f, r, value.length === 1)) : S.sameValue(value, "") && S.sameValue(f.normal, "") ? "Left empty" : S.pickedWords(f, value), change(q, f));
    }));
    const features = qs.filter((q) => q.switch);
    const named = (on) => features.filter((q) => state.on[q.id] === on).map((q) => q.text).join(", ") || "None";
    const set = state.changes.filter((c) => byId.get(c.row).step === 2 && settingOf(c));
    const toFeatures = h("button", { class: "link", type: "button", "aria-label": "Change the features", onclick: () => showStep(2) }, "Change");
    checkBody.replaceChildren(...[
      h("section", null, h("h3", null, "This project"), h("dl", null, facts)),
      h("section", null, h("h3", null, "Features"), h("dl", null, line("On", named(true), toFeatures), line("Off", named(false), null))),
      set.length ? h("section", null, h("h3", null, "Settings changed from the default"), h("dl", null, set.map((c) => line(nameOf(c), nowWords(c), change(byId.get(c.row), settingOf(c)))))) : null,
      repliesGiven().length ? h("section", null, h("h3", null, "Your replies to the agent"), h("dl", null, repliesGiven().map((q) => line(q.text, A[q.id].reply, change(q))))) : null,
      spec.notes?.length ? h("section", null, h("h3", null, "What happens next"), h("ul", null, spec.notes.map((text) => h("li", null, text)))) : null,
    ].filter(Boolean));
  }

  function steppedBody() {
    const first = h("div", { class: "set-first" }, h("div", { class: "set-lead" }, heads[0]), qs.filter((q) => q.step === 1).map((q) => settingsRow(q)));
    const check = h("div", { class: "set-first" }, h("div", { class: "set-lead" }, heads[2]), checkBody);
    panes = [first, settingsBody(qs.filter((q) => q.step === 2)), check];
    const kept = session.get(stepKey);
    stepAt = kept?.hash === spec.hash && panes[kept.at - 1] ? kept.at : 1;
    panes.forEach((pane, i) => { pane.hidden = i + 1 !== stepAt; });
    drawSteps();
    titled(titleOf(stepAt));
    // Moving to a row, as J and K and the palette do, moves to its step.
    stepTo = (id) => { if (built && byId.get(id).step !== stepAt) showStep(byId.get(id).step); };
    return h("div", null, stepBar, panes);
  }
  function stepReceipt() {
    receiptView.replaceChildren(h("h2", null, "Sent to the agent"), h("p", { class: "sub" }, "It shows you in the chat which files setup will write, and sets the project up once you agree."),
      h("div", { class: "acts" }, h("button", { class: "btn", type: "button", onclick: () => hideReceipt() }, "Back to the answers")));
    receiptShow();
  }
