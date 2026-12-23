// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- build ---------------------------------------------------------------------
  /** When answers were sent, for a notice. */
  const sentWhen = (sent) => (sent.submitted ? new Date(sent.submitted).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "at a time not kept");
  /** Whether two sets of answers say the same, whatever order their keys were written in. */
  const sorted = (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v);
  const sameAnswers = (a, b) => JSON.stringify(a ?? {}, sorted) === JSON.stringify(b ?? {}, sorted);
  function build() {
    content.append(newer, questionsView, receiptView);
    if (spec.intro) {
      const intro = h("p", { class: "context" }, spec.intro);
      questionsView.append(intro);
      if (spec.intro.length > 320) {
        intro.classList.add("clamp");
        questionsView.append(h("button", { class: "ghost more", type: "button", onclick: (e) => { intro.classList.toggle("clamp"); e.currentTarget.textContent = intro.classList.contains("clamp") ? "More" : "Less"; } }, "More"));
      }
    }
    if (!served) questionsView.append(h("div", { class: "notice" }, data.offline ? "Answer here, then use Copy answers or Save answers file in the ⋯ menu, and send them back." : "This page is open without its server, so Send copies the answers for the chat."));
    if (draft?.at && !data.previous) {
      const n = h("div", { class: "notice", role: "status" }, h("span", { class: "grow" }, carried ? `Kept your answers from the page before, from ${clock(new Date(draft.at))}; check any question that changed.` : `Restored your draft from ${clock(new Date(draft.at))}.`), h("button", { class: "btn", type: "button", onclick: () => { snapshot(); for (const k of Object.keys(A)) delete A[k]; persist(); qs.forEach((q) => uis.get(q.id)?.sync()); refresh(); n.remove(); toast("Draft discarded.", "Undo", undo); } }, "Discard"));
      questionsView.append(n);
    } else if (draft?.at && data.previous && !sameAnswers(draft.answers, data.previous.answers)) {
      // Changed after a send and not sent again: the draft is what shows, so the notice says so, and the way back.
      const n = h("div", { class: "notice", role: "status" }, h("span", { class: "grow" }, `Changed since you sent them, ${sentWhen(data.previous)}. Send again for the agent to have the changes.`), h("button", { class: "btn", type: "button", onclick: () => { snapshot(); restore(structuredClone(data.previous.answers)); n.remove(); toast("Back to what you sent.", "Undo", undo); } }, "Back to what you sent"));
      questionsView.append(n);
    } else if (data.previous) {
      questionsView.append(h("div", { class: "notice", role: "status" }, `Answered before, ${sentWhen(data.previous)}. Change anything and send again.`));
    }
    // A live page's status comes first, then what changed and the agent's replies.
    if (liveCard) { questionsView.append(liveCard); drawLive(); }
    const changeNote = changesNotice();
    if (changeNote) questionsView.append(changeNote);
    questionsView.append(repliesNotice);
    if (pageMoreBuild()) questionsView.append(pageMore);
    // The questions go where the page's questions blocks are, or after its blocks.
    const runOf = (list) => {
      // Each run of questions under one group is a section of its own, so it can be set apart.
      let group;
      let section = null;
      const out = h("div", { class: "sections" });
      for (const q of list) {
        if (!section || (!pages && (q.group || "") !== group)) {
          group = q.group || "";
          section = h("section", { class: "section", "aria-label": group || null }, !pages && group ? h("div", { class: "group-label" }, group) : null);
          out.append(section);
        }
        section.append(question(q, qs.indexOf(q) + 1));
      }
      return out;
    };
    const qHost = h("div", { class: "questions-host" });
    qHost.append(toolbar);
    const legend = optionsLegend();
    if (legend) qHost.append(legend);
    if (table) qHost.append(noRows);
    let hostFor;
    if (table) {
      const groups = new Map();
      for (const q of qs) groups.set(q.table, [...(groups.get(q.table) ?? []), q]);
      for (const [name, rows] of groups) qHost.append(...tableOf(name, rows));
    } else if (pages) {
      qHost.append(h("div", { class: "pager" }, prevBtn, pagerText, nextBtn, h("span", { class: "grow" }), gridBtn),
        h("div", { class: "pages-strip" }, strip), grid, runOf(qs));
      qs.forEach((q, i) => { strip.append(thumbOf(q, i, false)); grid.append(thumbOf(q, i, true)); });
    } else if (settings) qHost.append(settingsBody());
    else if (spec.sections) {
      // Each questions block holds the questions it places; the toolbar sits with the first.
      let first = true;
      hostFor = (b) => {
        const host = first ? qHost : h("div", { class: "questions-host" });
        first = false;
        host.append(runOf(qs.filter((q) => (b.ids ?? qs.map((x) => x.id)).includes(q.id))));
        return host;
      };
    } else qHost.append(runOf(qs));
    if (spec.sections) {
      let used = false;
      const wrap = drawSections(spec.sections, hostFor ?? (() => { if (used) return h("div"); used = true; return qHost; }));
      if (spec.steps) questionsView.append(stepper(wrap));
      questionsView.append(wrap);
    } else questionsView.append(qHost);
    app.append(full, keysDialog, palette, historyDialog);
    // Offline, the agent's replies and added options came inside the page.
    if (!served && data.more) applyMore(data.more);
    qs.forEach((q) => uis.get(q.id)?.sync());
    refresh();
    toolbarRefresh();
    // Select all and the fold buttons earn their row from four questions up; their keys work on any page.
    if (qs.length < FOLD_BAR || spec.launch || settings) toolbar.hidden = true;
    const pos = session.get(`wf-ask:pos:${key}:${spec.id}`);
    const fromHash = qs.find((q) => `#${encodeURIComponent(q.id)}` === location.hash)?.id;
    const openedOn = settings && settingsOpenAt(fromHash) && !fromHash ? spec.open : null;
    const start = fromHash ?? openedOn ?? pos?.id ?? (qs.find(isOpen) ?? qs[0])?.id;
    // A status page has nothing to answer: no footer, no count, no toolbar.
    if (!qs.length) { footer.hidden = true; progressPill.hidden = true; toolbar.hidden = true; document.documentElement.dataset.status = "1"; }
    else if (pages) { showPage(qs.findIndex((q) => q.id === start)); }
    else {
      go(start, false);
      if (openedOn) uis.get(openedOn).el.scrollIntoView({ block: "start" });
      else if (pos?.y && !fromHash) requestAnimationFrame(() => scrollTo({ top: pos.y, behavior: "auto" }));
      else if (fromHash) uis.get(fromHash).el.scrollIntoView({ block: "start" });
    }
    built = true;
    addEventListener("pagehide", () => session.set(`wf-ask:pos:${key}:${spec.id}`, { id: current, y: scrollY }));
    originStart();
    if (served) {
      collabStart();
      pollInbox();
      pollVersion();
      // Out of view, each poll slows to every 30 s, so a dozen tabs left open cost the server little (P-2).
      const { every } = window.wfAskShared;
      every(pollInbox, 5000);
      every(pollVersion, 5000);
      // A live page is read often while it runs; replies are read less often.
      if (spec.live || repliesOn || moreOn) { pollLive(); every(pollLive, spec.live ? 2500 : 6000); }
    }
  }
  build();
})();
