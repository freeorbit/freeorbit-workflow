// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- the pages of a settings page -----------------------------------------------
  // A list of pages beside one page at a time: an overview first, each subject's settings in named groups, every setting
  // in one table, and what a search finds. A project with no settings yet gets the same pages, and is set up from them. A
  // setting is one element (fieldUi, 36), which whatever shows it borrows, so it is the same wherever it is changed.
  const topics = spec.topics ?? [];
  const guide = spec.guide ?? {};
  // Where each setting and each row stands: { topic, group }.
  const homes = new Map(topics.flatMap((topic) => topic.groups.flatMap((group) => group.fields.map((id) => [id, { topic, group }]))));
  const rowHomes = new Map(topics.flatMap((topic) => [...(topic.switch ? [[topic.switch, { topic, group: null }]] : []), ...topic.groups.filter((group) => group.switch).map((group) => [group.switch, { topic, group }])]));
  if (settings) for (const q of qs) if (!rowHomes.has(q.id)) rowHomes.set(q.id, { topic: homes.get(q.fields.find((f) => homes.has(f.id))?.id)?.topic ?? topics[0], group: null });
  /** Whether a setting stands under a row's own switch, on its page or in its group. */
  const standsUnder = (f, row) => { const home = homes.get(f.id); return home?.topic.switch === row.id || home?.group.switch === row.id; };
  const blank = (value) => S.sameValue(value, "");
  /** A setting's value in few words, and a list of entries by its names. */
  const shortWords = (f, value) => near(f.kind === "whole" ? (value == null ? "not set" : typeof value === "object" ? (Object.keys(value).length ? plural(Object.keys(value).length, "entry", "entries") : "none") : String(value)) : f.kind === "rows" ? (value || []).map((r) => r[f.columns[0].id]).filter(Boolean).join(", ") || "none" : S.settingWords(f, value), 60);

  const ALL = { kind: "all" };
  const OVERVIEW = { kind: "overview" };
  let place = OVERVIEW;
  const host = h("div", { class: "set-host" });
  const placeKey = `wf-ask:place:${key}:${spec.id}`;
  const addressOf = (at) => (at.kind === "topic" ? `p-${at.id}` : at.kind);
  const placeAt = (address) => (address === "all" ? ALL : topics.some((topic) => `p-${topic.id}` === address) ? { kind: "topic", id: address.slice(2) } : address === "overview" ? OVERVIEW : null);
  const sameplace = (a, b) => addressOf(a) === addressOf(b);

  // --- one page of settings ---
  const panes = new Map();
  const openKey = `wf-ask:groups:${key}:${spec.id}`;
  /** One group: a heading with its settings, folded or not; what is in it is made when it is first open. */
  function groupUi(topic, group) {
    const inside = h("div", { class: "set-group-in" });
    const slots = new Map();
    const stateEl = h("span", { class: "set-group-state" });
    const head = [h("h3", { tabindex: "-1" }, group.title), group.line ? h("p", null, group.line) : null];
    const settingsIn = () => group.fields.map((id) => bySetting(id));
    let made = false;
    const slot = (id) => { const el = h("div", { class: "set-slot" }); slots.set(id, el); return el; };
    function make() {
      if (made) return;
      made = true;
      const { table } = group;
      inside.append(...[
        group.note ? h("p", { class: "set-group-note" }, group.note) : null,
        group.switch ? uis.get(group.switch).el : null,
        ...(table ? [h("div", { class: "set-table-wrap" }, h("table", { class: "set-table" }, h("thead", null, h("tr", null, table.heads.map((text) => h("th", { scope: "col" }, text)))), h("tbody", null, table.rows.map((row) => h("tr", null, h("th", { scope: "row" }, row.label, row.help ? h("span", null, row.help) : null), row.ids.map((id) => h("td", null, slot(id))))))))] : group.fields.map(slot)),
      ].filter(Boolean));
    }
    const ui = {
      group, isOpen: () => group.open || ui.el.open,
      open: () => { make(); ui.place(); if (!group.open) ui.el.open = true; },
      /** One more setting, which the agent brought. */
      add(id) { group.fields.push(id); if (made) { inside.append(slot(id)); ui.place(); } },
      /** Take back each setting that a search had. */
      place() { if (made) for (const [id, el] of slots) { const { q, f } = bySetting(id); const field = fieldUi(q, f).el; if (field.parentNode !== el) el.replaceChildren(field); } },
      draw(state) {
        const mine = settingsIn();
        const ids = new Set(group.fields);
        const gaps = [...state.missing, ...state.wrong].filter((each) => ids.has(each.id)).length;
        const moved = state.changes.filter((c) => ids.has(c.id)).length;
        // One that another setting hides is not counted, as it is not there to see.
        const seen = mine.filter(({ q, f }) => S.settingShown(q, f, A)).length;
        const set = mine.filter(({ q, f }) => S.settingShown(q, f, A) && differs(f, S.settingValue(f, A, q.id), f.normal)).length;
        const asked = mine.filter(({ q, f }) => state.on[q.id] && f.recommended?.by === "agent" && differs(f, S.settingValue(f, A, q.id), f.recommended.value)).length;
        const none = mine.length && mine.every(({ q, f }) => idleOf(q, f, state)) && !(group.switch || topic.switch);
        stateEl.textContent = [gaps ? `${gaps} to fill in` : "", moved ? `${moved} changed` : "", asked ? `${asked} suggested` : "", !gaps && !moved && !asked ? (none ? "No effect now" : set ? `${set} of ${seen} set` : plural(seen, "setting")) : ""].filter(Boolean).join(", ");
        stateEl.classList.toggle("gap", gaps > 0);
        if (made && ui.isOpen()) for (const { q, f } of mine) fieldUi(q, f).draw(state.on[q.id], state);
      },
    };
    if (group.open) {
      ui.el = h("section", { class: "set-group", "data-group": group.id }, h("div", { class: "set-group-head" }, head), inside);
      make();
    } else {
      ui.el = h("details", { class: "set-group", "data-group": group.id, ontoggle: () => { if (ui.el.open) { make(); ui.place(); ui.draw(S.settingsState(qs, A)); } keepOpen(); } }, h("summary", null, h("div", null, head), stateEl));
      ui.el.append(inside);
    }
    return ui;
  }
  /** Which folded groups are open, kept for when the page is loaded again. */
  const keepOpen = () => session.set(openKey, { hash: spec.hash, groups: [...panes.values()].flatMap((pane) => pane.groups.filter((g) => !g.group.open && g.el.open).map((g) => `${pane.topic.id}.${g.group.id}`)) });
  function topicPane(topic) {
    if (panes.has(topic.id)) return panes.get(topic.id);
    const kept = session.get(openKey);
    const groups = topic.groups.map((group) => groupUi(topic, group));
    const bare = qs.filter((q) => !q.switch && rowHomes.get(q.id).topic === topic);
    const at = topics.indexOf(topic);
    const more = groups.filter((g) => !g.group.open);
    const foldBtn = h("button", { class: "link", type: "button", onclick: () => foldGroups(!more.every((g) => g.el.open)) }, "Open them all");
    const links = topic.links.map((id) => bySetting(id)).filter(Boolean);
    const goTo = (to, text) => (to ? h("a", { href: `#${addressOf({ kind: "topic", id: to.id })}`, onclick: (e) => { e.preventDefault(); show({ kind: "topic", id: to.id }); } }, `${text}: ${to.name}`) : h("span"));
    const agentAt = h("div");
    const pane = {
      topic, groups, title: topic.name,
      el: h("div", { class: "set-pane" }, h("h2", { tabindex: "-1" }, topic.name), topic.intro ? h("p", { class: "set-intro" }, topic.intro) : null, topic.word ? h("p", { class: "muted small" }, topic.word) : null,
        topic.switch ? uis.get(topic.switch).el : null, groups.filter((g) => g.group.open).map((g) => g.el), agentAt,
        more.length ? h("div", { class: "set-more-head" }, h("h3", null, "More, by subject"), foldBtn) : null, more.map((g) => g.el),
        bare.map((q) => uis.get(q.id).el),
        links.length ? h("div", { class: "set-links" }, h("h3", null, "Looking for something near this?"), h("ul", null, links.map(({ q, f }) => h("li", null, h("button", { class: "link", type: "button", onclick: () => seeSetting(q, f) }, f.label), ` in ${homes.get(f.id).topic.name}`)))) : null,
        h("nav", { class: "set-next", "aria-label": "The next page" }, goTo(topics[at - 1], "Before"), goTo(topics[at + 1], "Next"))),
      enter() { for (const g of groups) g.place(); },
      draw(state) {
        for (const row of [topic.switch, ...groups.map((g) => g.group.switch), ...bare.map((q) => q.id)].filter(Boolean)) uis.get(row).draw(state);
        for (const g of groups) g.draw(state);
        foldBtn.textContent = more.every((g) => g.el.open) ? "Close them all" : "Open them all";
      },
      toc: () => groups.map((g) => ({ text: g.group.title, go: () => { g.open(); pane.draw(S.settingsState(qs, A)); g.el.scrollIntoView({ block: "start" }); g.el.querySelector("h3").focus({ preventScroll: true }); } })),
      /** A group for what the agent brought that no page shows. */
      bring(f) {
        let g = groups.find((each) => each.group.id === "agent");
        if (g) g.add(f.id); else {
          const group = { id: "agent", title: "Suggested by the agent", line: "", note: "", open: true, switch: "", fields: [f.id] };
          homes.set(f.id, { topic, group });
          // Among the topic's own, so the search and All settings have it too.
          topic.groups.push(group);
          g = groupUi(topic, group);
          groups.push(g);
          agentAt.append(g.el);
          g.place();
        }
        homes.set(f.id, { topic, group: g.group });
      },
    };
    panes.set(topic.id, pane);
    if (kept?.hash === spec.hash && Array.isArray(kept.groups)) for (const g of more) if (kept.groups.includes(`${topic.id}.${g.group.id}`)) g.open();
    return pane;
  }
  /** The page of the settings nearest to one by its path: decisions.pricing stands with the other decisions. */
  function pageNear(id) {
    for (let at = id; at.includes(".");) {
      at = at.slice(0, at.lastIndexOf("."));
      const by = [...homes].find(([each]) => each === at || each.startsWith(`${at}.`));
      if (by) return by[1].topic;
    }
    return null;
  }
  /** Put a setting the agent brought on the page of its own kind, or else its row's. */
  function placeBrought(q, f) {
    settingIndex.set(f.id, { q, f });
    searchable = null;
    topicPane(pageNear(f.id) ?? rowHomes.get(q.id).topic).bring(f);
  }
  /** Open every folded group of the page shown, or close them. */
  function foldGroups(open) {
    if (place.kind !== "topic") return;
    const pane = panes.get(place.id);
    for (const g of pane.groups) if (!g.group.open) { if (open) g.open(); else g.el.open = false; }
    pane.draw(S.settingsState(qs, A));
  }
  const settingsFold = foldGroups;

  // --- the overview ---
  /** What is left to settle, each { q, f, title, why }: what must be filled in, what a feature does not work without, and what the project should decide first. */
  function toSettle(state) {
    const needed = [...state.missing.map((m) => ({ ...m, why: "" })), ...state.wrong.map((w) => ({ ...w, why: w.problem }))].map(({ row, id, why }) => { const f = byId.get(row).fields.find((each) => each.id === id); return { q: byId.get(row), f, title: f.label, why: why || f.wanted || `${f.always ? "Needed to set the project up." : `${rowName(row)} does not work without it.`}`, must: true }; });
    const named = new Set(needed.map(({ f }) => f.id));
    const wanted = qs.flatMap((q) => (state.on[q.id] ? q.fields.filter((f) => f.wanted && !named.has(f.id) && blank(S.settingValue(f, A, q.id)) && S.settingShown(q, f, A) && !idleOf(q, f, state)).map((f) => ({ q, f, title: f.label, why: f.wanted })) : []));
    const first = (guide.first ?? []).filter(({ any, upTo = 0 }) => any.every((id) => { const value = heldValue(id); return blank(value) || (Array.isArray(value) && value.length <= upTo); })).map(({ any, title, why }) => ({ ...bySetting(any[0]), title, why }));
    return [...needed, ...wanted, ...first];
  }
  const listRow = (title, lines, act) => h("li", null, h("div", null, h("b", null, title), lines.filter(Boolean).map((line) => (line instanceof Node ? line : h("p", null, line)))), act);
  const goBtn = (id, text, label, run) => h("button", { class: "btn", type: "button", "data-key": id, "aria-label": label, onclick: run }, text);
  const block = (id, title, line, ...kids) => h("section", { class: "set-block", "data-group": id }, h("h3", { tabindex: "-1" }, title), line ? h("p", { class: "set-intro" }, line) : null, kids);
  const listOf = (rows) => h("ul", { class: "set-list-rows" }, rows);
  /** Each feature with its switch, how it is set up in one line, and the way to its page. */
  function featureCards(state) {
    const features = qs.filter((q) => q.switch);
    return block("features", `What the agent does: ${features.filter((q) => state.on[q.id]).length} of ${features.length} turned on`, "", h("ul", { class: "set-features" }, features.map((q) => {
      const toggle = switchOf(q);
      toggle.input.setAttribute("data-key", `switch-${q.id}`);
      toggle.draw(state);
      const now = state.on[q.id] && guide.now?.[q.id] && bySetting(guide.now[q.id]);
      const moved = state.on[q.id] !== q.switch.on;
      return h("li", { class: state.on[q.id] ? "" : "off" }, toggle.el, h("div", null, h("b", null, q.text), h("p", null, q.detail),
        now && S.settingShown(now.q, now.f, A) && !blank(S.settingValue(now.f, A, now.q.id)) ? h("p", { class: "set-now" }, `${now.f.label}: `, h("b", null, shortWords(now.f, S.settingValue(now.f, A, now.q.id)))) : null,
        moved ? h("p", { class: "set-tie now" }, switchWords(q, state)) : null,
        h("button", { class: "link", type: "button", "data-key": `to-${q.id}`, "aria-label": `The settings of ${q.text}`, onclick: () => showRow(q) }, "Its settings")));
    })));
  }
  const valueLine = ({ q, f }) => { const value = S.settingValue(f, A, q.id); const found = f.found && !differs(f, value, f.value); return h("p", null, shortWords(f, value), found ? h("span", { class: "set-was seen" }, ` ${f.found}`) : null); };
  const overview = {
    title: isNew ? "Start here" : "Overview", el: h("div", { class: "set-pane" }), said: "",
    enter() {},
    draw(state) {
      const said = JSON.stringify([drawnFrom(), attempted]);
      if (said === overview.said) return;
      overview.said = said;
      const focused = overview.el.contains(document.activeElement) ? document.activeElement.getAttribute("data-key") : null;
      const top = focused ? document.activeElement.getBoundingClientRect().top : 0;
      const settle = toSettle(state);
      const first = (spec.setup?.first ?? []).map((id) => bySetting(id)).filter(Boolean);
      const held = new Set(first.map(({ f }) => f.id));
      const left = settle.filter(({ f }) => !held.has(f.id));
      // What the config already has wrong, which a change elsewhere leaves as it is.
      const broken = (guide.wrong ?? []).map(inPageWords);
      const recs = openRecommendations(state);
      const fresh = qs.flatMap((q) => [...(q.switch?.since ? [{ q, f: null, since: q.switch.since }] : []), ...q.fields.filter((f) => f.since).map((f) => ({ q, f, since: f.since }))]);
      const moved = [...switchesSet(state, false), ...changedFromDefault()];
      const many = recommendedCount();
      overview.el.replaceChildren(...[
        h("h2", { tabindex: "-1" }, guide.title || spec.title), h("p", { class: "set-intro" }, guide.intro ? `${guide.intro} ` : "", h("b", null, isNew ? "Nothing is written until you have checked it all." : "Look around freely: nothing changes until you press Apply.")),
        first.length ? block("first", "Check these first", "What the repository shows is filled in, and says where it was seen.", listOf(first.map(({ q, f }) => listRow(f.label, [valueLine({ q, f }), settle.find((each) => each.f === f) ? h("p", { class: "gap" }, settle.find((each) => each.f === f).why) : null], goBtn(`first-${f.id}`, blank(S.settingValue(f, A, q.id)) ? "Fill it in" : "Change", `Change ${f.label}`, () => seeSetting(q, f)))))) : null,
        broken.length ? block("wrong", `Wrong in the settings now (${broken.length})`, "Each was so before this page was opened. You can change other settings all the same.", listOf(broken.map(({ text, at: [by] }, i) => listRow(text, [], by ? goBtn(`wrong-${i}`, "Look", `Look at ${by.f?.label ?? by.q.text}`, () => seeSetting(by.q, by.f)) : null)))) : null,
        left.length ? block("settle", isNew ? "Worth filling in" : "Start here", isNew ? "You can also do this later." : `${left.length === 1 ? "This is" : "These are"} worth a minute. Everything else can stay as it is.`, listOf(left.map(({ q, f, title, why }) => listRow(title, [why], goBtn(`settle-${f.id}`, "Fill it in", `Fill in ${f.label}`, () => seeSetting(q, f)))))) : isNew || broken.length ? null : block("settle", "Start here", "Nothing is missing. Leave everything as it is, or pick a page to change something."),
        fresh.length ? block("fresh", `New in this version (${fresh.length})`, "Each is at its default, so nothing needs doing.", listOf(fresh.map(({ q, f, since }) => listRow(f ? f.label : q.text, [f ? f.help : q.detail, h("p", { class: "muted small" }, `New in v${since}`)], goBtn(`fresh-${f?.id ?? q.id}`, "Look", `Look at ${f ? f.label : q.text}`, () => seeSetting(q, f)))))) : null,
        featureCards(state),
        recs.length ? block("recommended", `Recommended for this project (${recs.length})`, "Take the ones you agree with. Each waits for Apply.", listOf(recs.map((rec) => listRow(rec.f ? rec.f.label : rec.q.text, [h("p", null, rec.f ? `${shortWords(rec.f, S.settingValue(rec.f, A, rec.q.id))} → ` : "", h("b", null, rec.f ? shortWords(rec.f, rec.value) : rec.value === "on" ? "Turn it on" : "Turn it off")), `${rec.why}${rec.from ? ` ${rec.from}.` : ""}`, rec.read ? h("p", { class: "set-care" }, rec.read) : null],
          rec.read || rec.f?.kind === "whole" ? goBtn(`rec-${rec.f?.id ?? rec.q.id}`, "Read it first", `Read the change to ${rec.f?.label ?? rec.q.text}`, () => seeSetting(rec.q, rec.f)) : goBtn(`rec-${rec.f?.id ?? rec.q.id}`, "Choose it", `Choose ${rec.f ? shortWords(rec.f, rec.value) : rec.value} for ${rec.f?.label ?? rec.q.text}`, () => (rec.f ? setTo(rec.q, rec.f, rec.value) : turn(rec.q, rec.value === "on")))))),
        many > 1 ? h("button", { class: "btn", type: "button", "data-key": "rec-all", onclick: () => takeSettings() }, many < recs.length ? `Choose the ${many} with nothing to read first` : `Choose these ${many}`) : null) : null,
        isNew ? null : block("changed", `Changed from the default (${moved.length})`, moved.length ? "Each is different from the value the kit starts with, set here or by the set-up." : "Everything is as the kit sets it for a new project.", moved.length ? settingsTable(state, moved.slice(0, 12)) : null, h("button", { class: "link", type: "button", "data-key": "all", onclick: () => show(ALL) }, moved.length > 12 ? `See all ${moved.length}, and every setting` : "See every setting in one list")),
        guide.often?.length ? block("often", "Things people often change", "", h("ul", { class: "set-often" }, guide.often.map(({ text, id }) => h("li", null, h("button", { class: "link", type: "button", "data-key": `often-${id}`, onclick: () => { const at = bySetting(id); if (at) { seeSetting(at.q, at.f); if (at.f.kind === "rows") fieldUi(at.q, at.f).el.querySelector(".set-add")?.focus({ preventScroll: true }); } else showRow(qs.find((q) => q.switch?.id === id)); } }, text))))) : null,
      ].filter(Boolean));
      // A press that took its own button away leaves the focus at the part it was in, never at the top of the window.
      if (focused) (overview.el.querySelector(`[data-key="${CSS.escape(focused)}"]`) ?? overview.el.querySelector(`[data-group="${focused.startsWith("rec") ? "recommended" : "features"}"] h3`) ?? overview.el.querySelector("h2")).focus({ preventScroll: true });
      // What came in above it moves the page, not what was pressed.
      const again = focused && overview.el.querySelector(`[data-key="${CSS.escape(focused)}"]`);
      if (again) scrollBy({ top: again.getBoundingClientRect().top - top, behavior: "instant" });
    },
    toc: () => [...overview.el.querySelectorAll(".set-block")].map((el) => ({ text: el.querySelector("h3").textContent, go: () => { el.scrollIntoView({ block: "start" }); el.querySelector("h3").focus({ preventScroll: true }); } })),
  };
  /** What a list of settings is drawn from: the picks, each setting as it is now, and what is recommended, which the agent may change while the page is open. */
  const drawnFrom = () => [A, qs.map((q) => [q.switch?.recommended, q.fields.map((f) => [f.id, f.recommended?.value, f.value])])];
  /** Every setting that is not at its default, with its value as the page stands, each { q, f }. */
  const changedFromDefault = () => topics.flatMap((topic) => topic.groups.flatMap((group) => group.fields.map((id) => bySetting(id)))).filter(({ q, f }) => differs(f, S.settingValue(f, A, q.id), f.normal));
  /** The features set on or off by hand, which then follow nothing; and, with every setting, all of them. */
  const switchesSet = (state, all) => qs.filter((q) => q.switch && (all || state.on[q.id] !== q.switch.on || (q.switch.pinned && A[q.id]?.fields?.[q.switch.id] !== "auto"))).map((q) => ({ q, f: null }));
  /** Settings as a table: each with its page, what it is, and its default; a feature's switch is a row too. */
  const settingsTable = (state, list) => {
    const row = ({ id, label, page, run }, now, normal) => h("tr", null,
      h("th", { scope: "row" }, h("button", { class: "link", type: "button", "data-key": `row-${id}`, onclick: run }, label), h("span", null, page), h("code", { class: "set-key" }, id)),
      h("td", { "data-of": "Here" }, now), h("td", { class: "muted", "data-of": "Default" }, normal));
    const ofSwitch = (q) => row({ id: q.switch.id, label: q.text, page: rowHomes.get(q.id).topic.name, run: () => showRow(q) }, state.on[q.id] ? "On" : "Off", q.switch.follows ? `Automatic: ${q.switch.follows}` : "");
    const ofSetting = (q, f) => row({ id: f.id, label: f.label, page: homes.get(f.id).topic.name, run: () => seeSetting(q, f) }, shortWords(f, S.settingValue(f, A, q.id)), shortWords(f, f.normal));
    return h("div", { class: "set-table-wrap" }, h("table", { class: "set-table listing" },
      h("thead", null, h("tr", null, ["Setting", "Here", "Default"].map((words) => h("th", { scope: "col" }, words)))),
      h("tbody", null, list.map(({ q, f }) => (f ? ofSetting(q, f) : ofSwitch(q))))));
  };

  // --- every setting in one list ---
  let allOf = "changed";
  const allPane = {
    title: "All settings", el: h("div", { class: "set-pane" }), said: "", toc: () => [],
    enter() {},
    draw(state) {
      const said = JSON.stringify([drawnFrom(), allOf]);
      if (said === allPane.said) return;
      allPane.said = said;
      const every = topics.flatMap((topic) => topic.groups.flatMap((group) => group.fields.map((id) => bySetting(id))));
      const lists = { changed: [...switchesSet(state, false), ...changedFromDefault()], recommended: openRecommendations(state), every: [...switchesSet(state, true), ...every] };
      const focused = allPane.el.contains(document.activeElement) ? document.activeElement.getAttribute("data-key") : null;
      allPane.el.replaceChildren(h("h2", { tabindex: "-1" }, "All settings"), h("p", { class: "set-intro" }, "Every setting, what it is here, and its default. Press one to change it."),
        h("div", { class: "seg", role: "group", "aria-label": "Which settings" }, [["changed", "Changed here"], ["recommended", "Recommended"], ["every", "Everything"]].map(([id, text]) => h("button", { type: "button", "data-key": `list-${id}`, "aria-pressed": String(allOf === id), onclick: () => { allOf = id; allPane.draw(S.settingsState(qs, A)); } }, `${text} (${lists[id].length})`))),
        lists[allOf].length ? settingsTable(state, lists[allOf]) : h("p", { class: "muted" }, "None."));
      if (focused) allPane.el.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    },
  };

  // --- find a setting ---
  let searchable = null;
  const index = () => (searchable ??= window.wfAskFind.indexOf([
    ...qs.filter((q) => q.switch).map((q) => ({ id: q.switch.id, label: q.text, key: q.switch.id, help: q.detail, options: "", place: rowHomes.get(q.id).topic.name, value: "" })),
    ...topics.flatMap((topic) => topic.groups.flatMap((group) => group.fields.map((id) => { const { f } = bySetting(id); return { id, label: f.label, key: id, help: f.help, options: [...f.options.map((o) => `${o.label} ${o.why ?? ""}`), f.add ?? "", ...(f.columns ?? []).map((c) => c.label)].join(" "), place: `${group.title} ${topic.name}`, value: typeof f.value === "string" ? f.value : "", less: Boolean(group.table) }; }))),
  ], guide.find ?? []));
  const HITS = 8;
  let cameFrom = { place: OVERVIEW, y: 0 };
  const findBox = h("input", { class: "set-find", type: "search", placeholder: "Find a setting, such as teammate or main branch", "aria-label": "Find a setting", autocomplete: "off", spellcheck: "false", oninput: () => findSettings(), onkeydown: (e) => { if (e.key === "Escape" && findBox.value) { e.stopPropagation(); clearFind(); findBox.focus({ preventScroll: true }); } } });
  const findPane = {
    title: "Find a setting", el: h("div", { class: "set-pane" }), shown: [], toc: () => [], enter() {},
    draw(state) { for (const draw of findPane.shown) draw(state); },
  };
  /** What a search found: a feature with its switch, or the setting itself, there to change, each with the page it stands on. */
  function hitOf(id) {
    const row = qs.find((q) => q.switch?.id === id);
    const { q, f } = row ? { q: row, f: null } : bySetting(id);
    const { topic, group } = f ? homes.get(id) : rowHomes.get(q.id);
    const where = h("p", { class: "set-where" }, h("button", { class: "link", type: "button", onclick: () => seeSetting(q, f) }, topic.name), group && !(f == null) ? ` › ${group.title}` : "");
    if (row) {
      const toggle = switchOf(q);
      findPane.shown.push(toggle.draw);
      return h("article", { class: "set-hit" }, where, h("div", { class: "set-top" }, toggle.el, h("div", { class: "set-title" }, h("h3", null, q.text), h("p", null, q.detail))));
    }
    const ui = fieldUi(q, f);
    const by = f.needs && q.fields.find((each) => each.id === f.needs.field);
    // One that another setting hides says so, until that one is as it needs.
    const waits = by ? h("div", null, h("b", null, f.label), h("p", { class: "set-note" }, `Asked only while “${by.label}” is ${f.needs.is ? f.needs.is.map((v) => S.settingWords(by, v)).join(" or ") : "filled in"}. `, h("button", { class: "link", type: "button", onclick: () => seeSetting(q, by) }, "Go to that setting"))) : null;
    findPane.shown.push((state) => { ui.draw(state.on[q.id], state); if (waits) waits.hidden = S.settingShown(q, f, A); });
    return h("article", { class: "set-hit" }, where, waits, ui.el);
  }
  function findSettings() {
    const text = findBox.value.trim();
    if (!text) { if (place.kind === "find") show(cameFrom.place, { y: cameFrom.y, push: false, focus: false }); return; }
    if (place.kind !== "find") cameFrom = { place, y: scrollY };
    const ids = window.wfAskFind.find(index(), text);
    const list = h("div", { class: "set-hits" });
    const more = h("button", { class: "btn", type: "button" });
    let upTo = 0;
    const add = () => {
      list.append(...ids.slice(upTo, upTo + HITS).map(hitOf));
      upTo += HITS;
      more.hidden = upTo >= ids.length;
      more.textContent = `Show more (${ids.length - upTo} left)`;
      findPane.draw(S.settingsState(qs, A));
    };
    more.onclick = () => { const at = list.children.length; add(); list.children[at]?.querySelector("button, input")?.focus({ preventScroll: true }); };
    findPane.shown = [];
    findPane.el.replaceChildren(h("h2", { tabindex: "-1", role: "status" }, ids.length ? `${plural(ids.length, "setting")} for “${text}”` : `Nothing found for “${text}”`),
      h("p", { class: "set-intro" }, ids.length ? "The likeliest first. Change one here, or " : "Try another word, or ", h("button", { class: "link", type: "button", onclick: () => { clearFind(); findBox.focus({ preventScroll: true }); } }, "go back to where you were"), "."), list, more);
    if (place.kind !== "find") { place = { kind: "find" }; host.replaceChildren(findPane.el); }
    add();
    sideDraw(S.settingsState(qs, A));
    tocDraw(findPane);
    scrollTo({ top: 0, behavior: "instant" });
  }
  /** Leave the search for the page it was started on. */
  function clearFind() {
    if (!findBox.value) return;
    findBox.value = "";
    findSettings();
  }

  // --- the list of pages ---
  const sideItems = new Map();
  const sideItem = (at, text) => {
    const note = h("span", { class: "set-side-note" });
    const link = h("a", { href: `#${addressOf(at)}`, onclick: (e) => { e.preventDefault(); show(at); } }, h("span", null, text), note);
    sideItems.set(addressOf(at), { link, note, at });
    return h("li", null, link);
  };
  const codesBox = h("input", { type: "checkbox", onchange: (e) => { local.set("wf-ask:codes", e.target.checked); document.documentElement.toggleAttribute("data-codes", e.target.checked); } });
  const pagesBtn = h("button", { class: "btn set-pages-btn", type: "button", "aria-expanded": "false", "aria-controls": "set-side", onclick: () => listPages(!sideOpen) }, "All pages");
  let sideOpen = false;
  /** On a narrow window, show the list of pages in the page's place, or put it away. */
  function listPages(open) { sideOpen = open; pagesBtn.setAttribute("aria-expanded", String(open)); document.documentElement.toggleAttribute("data-pages", open); if (open) { scrollTo({ top: 0, behavior: "instant" }); sideItems.get(addressOf(place))?.link.focus({ preventScroll: true }); } }
  function sideBuild() {
    const families = [...new Set(topics.map((topic) => topic.family))];
    if (local.get("wf-ask:codes")) { codesBox.checked = true; document.documentElement.setAttribute("data-codes", ""); }
    return h("nav", { class: "set-side", id: "set-side", "aria-label": "Pages of settings" }, h("ul", null, sideItem(OVERVIEW, overview.title)),
      families.map((family) => [family ? h("h2", null, family) : null, h("ul", null, topics.filter((topic) => topic.family === family).map((topic) => sideItem({ kind: "topic", id: topic.id }, topic.name)))]),
      h("ul", { class: "set-side-end" }, sideItem(ALL, "All settings")), h("label", { class: "set-codes" }, codesBox, "Show code names, for developers"));
  }
  function sideDraw(state) {
    const settle = toSettle(state);
    const picks = state.changes;
    const topicOf = (row, id) => (id === byId.get(row).switch?.id ? rowHomes.get(row) : homes.get(id))?.topic;
    for (const [address, { link, note, at }] of sideItems) {
      if (sameplace(at, place)) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
      const topic = at.kind === "topic" ? topics.find((each) => each.id === at.id) : null;
      const left = topic ? settle.filter(({ f }) => homes.get(f.id)?.topic === topic).length : address === "overview" ? settle.length : 0;
      const moved = topic ? picks.filter((c) => topicOf(c.row, c.id) === topic).length : 0;
      const rows = topic ? [...rowHomes].filter(([id, home]) => home.topic === topic && byId.get(id).switch).map(([id]) => state.on[id]) : [];
      // A switch that is only part of a page says nothing of the rest of it.
      const own = topic && (topic.switch || rows.length > 1);
      note.replaceChildren(...[moved ? h("span", { class: "set-count", title: `${plural(moved, "change")} not applied yet` }, moved, h("span", { class: "sr" }, " changed, not applied yet")) : null, left ? h("span", { class: "gap" }, `${left} to do`) : own ? h("span", null, rows.length > 1 ? `${rows.filter(Boolean).length} of ${rows.length} on` : rows[0] ? "On" : "Off") : null].filter(Boolean));
    }
  }
  const tocList = h("ul");
  const tocEl = h("nav", { class: "set-toc", "aria-label": "On this page" }, h("h2", null, "On this page"), tocList);
  let tocSaid = "";
  function tocDraw(pane) {
    const items = pane.toc();
    const said = JSON.stringify([pane.title, items.map(({ text }) => text)]);
    tocEl.hidden = items.length < 2;
    if (said === tocSaid) return;
    tocSaid = said;
    tocList.replaceChildren(...items.map(({ text, go: run }) => h("li", null, h("button", { class: "link", type: "button", onclick: run }, text))));
  }

  // --- from page to page ---
  const paneOf = (at) => (at.kind === "topic" ? topicPane(topics.find((topic) => topic.id === at.id)) : at.kind === "all" ? allPane : at.kind === "find" ? findPane : overview);
  const ys = new Map();
  /** Show a page, at its top or where it was left, with the focus on its heading. */
  function show(at, { y = 0, push = true, focus = true } = {}) {
    if (receiptShown) hideReceipt();
    if (place.kind !== "find") ys.set(addressOf(place), scrollY);
    if (at.kind !== "find") findBox.value = "";
    const moved = !sameplace(at, place);
    place = at;
    current = at.kind === "topic" ? [...rowHomes].find(([, home]) => home.topic.id === at.id)?.[0] ?? null : null;
    const pane = paneOf(at);
    if (sideOpen) listPages(false);
    host.replaceChildren(pane.el);
    pane.enter();
    settingsDraw();
    const title = `${pane.title}: ${spec.title}`;
    titled(title);
    if (moved && push && location.hash !== `#${addressOf(at)}`) try { window.history.pushState({ place: addressOf(at) }, "", `#${addressOf(at)}`); } catch { /* a file page */ }
    session.set(placeKey, { hash: spec.hash, at: addressOf(at) });
    scrollTo({ top: y, behavior: "instant" });
    if (focus) pane.el.querySelector("h2")?.focus({ preventScroll: true });
  }
  addEventListener("popstate", () => { if (!settings) return; const at = placeAt(location.hash.slice(1)); if (at && !sameplace(at, place)) show(at, { push: false, y: ys.get(addressOf(at)) ?? 0 }); });
  const shownRow = (q) => !receiptShown && place.kind === "topic" && place.id === rowHomes.get(q.id).topic.id;
  /** Go to the page a row stands on, at its switch. */
  function showRow(q) {
    const { topic, group } = rowHomes.get(q.id);
    if (!shownRow(q)) show({ kind: "topic", id: topic.id }, { focus: false });
    if (group) topicPane(topic).groups.find((g) => g.group === group).open();
    const { el } = uis.get(q.id);
    if (topic.switch !== q.id) el.scrollIntoView({ block: "center" });
    (el.querySelector('[role="switch"]') ?? el).focus({ preventScroll: true });
  }
  /** Go to a setting on its page, its group opened; to a row's switch with none. */
  function seeSetting(q, f = null) {
    if (lookDialog.open) lookDialog.close();
    if (!f) { showRow(q); return; }
    // One that another setting hides is not there to see: that other is.
    const asked = f;
    while (!S.settingShown(q, f, A)) { const by = f.needs.field; f = q.fields.find((each) => each.id === by); }
    if (f !== asked) toast(`“${asked.label}” is asked only for some answers here.`);
    const { topic, group } = homes.get(f.id);
    if (place.kind !== "topic" || place.id !== topic.id || receiptShown) show({ kind: "topic", id: topic.id }, { focus: false });
    const pane = topicPane(topic);
    pane.groups.find((g) => g.group === group).open();
    pane.draw(S.settingsState(qs, A));
    const field = fieldUi(q, f);
    field.el.scrollIntoView({ block: "center", behavior: "instant" });
    if (field.el.disabled) showRow(q);
    else field.focus();
  }
  /** Go to the page before or after this one. */
  function stepPage(d) {
    const order = [OVERVIEW, ...topics.map((topic) => ({ kind: "topic", id: topic.id })), ALL];
    const at = order[order.findIndex((each) => sameplace(each, place.kind === "find" ? cameFrom.place : place)) + d];
    if (at) show(at);
  }
  /** Ask the agent: about the page shown, or about them all where it is no one feature's. */
  const askHere = () => { const ui = current && uis.get(current); if (ui) ui.focusMore?.(); else header.querySelector(".page-more-btn")?.click(); };
  /** Go to the first setting that must be filled in or is wrong; false when there is none. */
  function settingsGap() {
    const { missing, wrong } = S.settingsState(qs, A);
    const all = new Set([...missing, ...wrong].map(({ id }) => id));
    const first = [...homes.keys()].find((id) => all.has(id));
    if (!first) return false;
    attempted = true;
    const { q, f } = bySetting(first);
    seeSetting(q, f);
    footerRefresh();
    return true;
  }

  // --- drawn from the answers ---
  // A press on a button takes the focus from a field first. What is then said of that field would move the button from
  // under the pointer, and the press would be lost, so it waits until the press is over.
  let pressing = false;
  let waiting = [];
  function afterPress(run) { if (pressing) waiting.push(run); else run(); }
  if (settings) {
    document.addEventListener("pointerdown", () => { pressing = true; }, true);
    const over = () => setTimeout(() => { pressing = false; const runs = new Set(waiting); waiting = []; for (const run of runs) run(); });
    for (const end of ["pointerup", "pointercancel"]) document.addEventListener(end, over, true);
  }
  function settingsDraw() {
    const state = S.settingsState(qs, A);
    const pane = paneOf(place);
    pane.draw(state);
    drawChanges(state);
    drawSuggestions(state);
    sideDraw(state);
    tocDraw(pane);
  }
  /** The rows the person wrote a reply to the agent under. */
  const repliesGiven = () => qs.filter((q) => A[q.id]?.reply);
  const toChanges = h("button", { class: "link to-changes", type: "button", onclick: () => { changePanel.scrollIntoView({ block: "start" }); changeHead.focus({ preventScroll: true }); } });
  function settingsFooter() {
    const state = S.settingsState(qs, A);
    const picks = state.changes;
    const gaps = state.missing.length + state.wrong.length;
    for (const el of [takeAllBtn, markOpenBtn, selbar]) el.hidden = true;
    toChanges.textContent = `${plural(picks.length, "change")}`;
    const replied = repliesGiven().length;
    statusEl.replaceChildren(...[picks.length ? toChanges : h("span", null, isNew ? "Not set up yet." : "No changes yet.", h("span", { class: "set-long" }, isNew ? " Nothing is written until you have checked it all." : " Nothing is saved until you press Apply.")), replied ? ` · ${plural(replied, "reply", "replies")}` : "", gaps && (!isNew || attempted) ? ` · ${gaps} to fill in` : ""].filter(Boolean));
    // What is missing comes first: the button goes to it, and never says that nothing changed.
    if (gaps && !isNew) { sendBtn.firstChild.textContent = "Go to what is missing"; statusEl.replaceChildren(...[picks.length ? toChanges : null, picks.length ? " · " : "", `${gaps} to fill in first`].filter(Boolean)); return; }
    sendBtn.firstChild.textContent = isNew ? (sent ? "Check and send again" : "Check and set up") : picks.length ? `${sent ? "Review again: " : "Review "}${plural(picks.length, "change")}` : replied ? `Send your ${replied === 1 ? "reply" : "replies"}` : "Finish without changes";
  }

  // --- the last look, before anything is sent ---
  const lookBody = h("div", { class: "set-look-in" });
  const lookHead = h("h2", { tabindex: "-1", id: "set-look-head" });
  const lookSend = h("button", { class: "btn primary", type: "button", onclick: (e) => { if (e.detail < 2) { lookDialog.close(); send(); } } });
  const lookDialog = h("dialog", { class: "set-look", "aria-labelledby": "set-look-head" }, lookHead, lookBody, h("div", { class: "acts" }, h("button", { class: "btn", type: "button", onclick: () => lookDialog.close() }, "Keep editing"), lookSend));
  const factRows = (rows) => h("dl", null, rows.map(([label, words, run]) => h("div", { class: "set-said" }, h("dt", null, label), h("dd", null, [words].flat().map((w) => h("div", null, w))), run ? h("button", { class: "link", type: "button", "aria-label": `Change ${label}`, onclick: run }, "Change") : h("span"))));
  /** One entry of a list in a line: its first column, then the rest; one person alone holds every role, so none is said. */
  const rowWords = (f, r, alone) => f.columns.filter((c) => !(alone && c.cover)).map((c) => cellWords(c, r[c.id])).filter(Boolean).join(" · ");
  /** What should change with a setting and did not, said once more with its button. */
  function goesWith(c, state) {
    const f = settingOf(c);
    const note = f && noteOf(byId.get(c.row), f, state, true);
    return note && !note.idle && note.act ? h("span", { class: "change-words set-care" }, `${note.text} `, h("button", { class: "link", type: "button", onclick: () => { note.run(); lookDraw(); lookHead.focus(); } }, note.act)) : null;
  }
  /** The config does not take what was sent: why, over everything that was to change, to put right and send again. */
  function settingsRefused({ error, stale = false }) {
    lookDraw();
    const { text, at } = inPageWords(error);
    lookBody.prepend(h("div", { class: "field-err set-refused", role: "alert" }, h("p", null, stale ? text : `Nothing was sent, as this cannot be saved: ${text}`),
      stale ? null : at.map(({ q, f }) => h("button", { class: "link", type: "button", onclick: () => seeSetting(q, f) }, `Go to ${f?.label ?? q.text}`))));
    if (!lookDialog.open) lookDialog.showModal();
    lookHead.focus();
    // The look may have been read to its end, with the reason at its top.
    lookBody.scrollTop = 0;
  }
  /** A problem as the config says it, with each setting it names by the name the page has for it; and those settings. */
  function inPageWords(problem) {
    const [, one, other] = /^([\w-]+) is on but needs ([\w-]+), which is off/.exec(problem) ?? [];
    if (byId.get(one)?.switch && byId.get(other)?.switch) return { at: [{ q: byId.get(one), f: null }], text: `${rowName(one)} is on, but it needs ${rowName(other)}, which is off. Turn ${rowName(other)} on, or ${rowName(one)} off.` };
    const at = [...settingIndex].filter(([id]) => new RegExp(`(?<![\\w.])${id.replaceAll(".", "\\.")}(?![\\w]|\\.\\w)`).test(problem) && (id.includes(".") || problem.startsWith(`${id}:`))).sort(([a], [b]) => b.length - a.length);
    return { at: at.map(([, each]) => each), text: at.reduce((words, [id, { f }]) => words.replaceAll(id, `“${f.label}”`), problem) };
  }
  function lookDraw() {
    const state = S.settingsState(qs, A);
    const picks = state.changes;
    const first = new Set(spec.setup?.first ?? []);
    const facts = [...first].map((id) => bySetting(id)).filter(Boolean);
    const features = (on) => qs.filter((q) => q.switch && state.on[q.id] === on).map((q) => q.text).join(", ") || "None";
    const rest = picks.filter((c) => !first.has(c.id) && !(isNew && !settingOf(c)));
    const beside = isNew ? facts.flatMap(({ q, f }) => [f.warn ? h("span", { class: "change-words set-care" }, f.warn) : null, goesWith({ row: q.id, id: f.id }, state)]).filter(Boolean) : [];
    const byPage = topics.map((topic) => [topic, rest.filter((c) => (settingOf(c) ? homes.get(c.id) : rowHomes.get(c.row))?.topic === topic)]).filter(([, list]) => list.length);
    lookHead.textContent = isNew ? `${sent ? "Send it again" : "Set up the project"}` : `${plural(picks.length, "change")} to apply`;
    lookSend.textContent = isNew ? (sent ? "Send it again" : "Set up the project") : `Apply ${plural(picks.length, "change")}`;
    lookBody.replaceChildren(...[
      h("p", null, isNew ? "Read it once more. The agent then shows you every file in the chat, and writes them only once you agree." : "Read what changes. Nothing is saved until you press Apply."),
      isNew ? factRows([...facts.map(({ q, f }) => { const value = S.settingValue(f, A, q.id); return [f.label, f.kind === "rows" ? (value || []).map((r) => rowWords(f, r, value.length === 1)) : blank(value) ? "Left empty" : S.pickedWords(f, value), () => seeSetting(q, f)]; }), ["Turned on", features(true), () => { lookDialog.close(); show(OVERVIEW); }], ["Turned off", features(false), null]]) : null, ...beside,
      ...byPage.map(([topic, list]) => h("section", null, h("h3", null, topic.name), h("ul", { class: "change-rows" }, list.map((c) => h("li", null, h("b", null, nameOf(c)), h("button", { class: "link", type: "button", "aria-label": `Change ${nameOf(c)}`, onclick: () => seeSetting(byId.get(c.row), settingOf(c)) }, "Change"),
        changeWords(c), c.because ? h("span", { class: "change-words muted" }, c.now === "on" ? `${rowName(c.because)} needs it.` : `It needs ${rowName(c.because)}.`) : null, warningOf(c) ? h("span", { class: "change-words set-care" }, warningOf(c)) : null, goesWith(c, state)))))),
      repliesGiven().length ? h("section", null, h("h3", null, "Your replies to the agent"), factRows(repliesGiven().map((q) => [q.text, A[q.id].reply, () => showRow(q)]))) : null,
      spec.setup?.notes?.length ? h("section", null, h("h3", null, "What happens next"), h("ul", { class: "set-notes" }, spec.setup.notes.map((text) => h("li", null, text)))) : null,
      isNew ? null : h("p", { class: "muted small" }, "Apply saves these in ", h("code", null, ".workflow/config.json"), " and updates the kit's docs, agent files, and GitHub files to match. Nothing is committed. They hold for everyone on the project."),
    ].filter(Boolean));
  }
  /** Send, by way of the last look: what is missing first, then everything once more, then the yes. */
  function settingsSend() {
    if (lookDialog.open) { lookDialog.close(); send(); return; }
    if (settingsGap()) return;
    if (!isNew && !S.settingsState(qs, A).changes.length) { send(); return; }
    lookDraw();
    lookDialog.showModal();
    lookHead.focus();
  }

  /** The page: the list of pages, the one shown with the search over it, and what will change. */
  function settingsBody() {
    for (const q of qs) for (const f of q.fields) settingIndex.set(f.id, { q, f });
    for (const q of qs) rowCard(q, qs.filter((each) => !each.switch && rowHomes.get(each.id).topic === rowHomes.get(q.id).topic).length < 2);
    const lead = h("div", { class: "set-lead" }, pagesBtn, findBox);
    // Its height, for what is scrolled to or tabbed to to stop below it.
    new ResizeObserver(([entry]) => document.documentElement.style.setProperty("--lead", `${Math.ceil(entry.borderBoxSize[0].blockSize)}px`)).observe(lead);
    app.append(lookDialog);
    app.prepend(h("a", { class: "set-skip", href: "#content", onclick: (e) => { e.preventDefault(); findBox.focus(); } }, "Skip to the settings"));
    return h("div", { class: "set-page" }, sideBuild(), h("div", { class: "set-main" }, lead, host), h("aside", { class: "set-beside", "aria-label": "This page, and what will change" }, tocEl, changePanel), sayEl);
  }
  /** Show the page the address names, or the one left, or the one it was asked for on. */
  function settingsStart() {
    const kept = session.get(placeKey);
    const same = kept?.hash === spec.hash;
    const row = qs.find((q) => `#${encodeURIComponent(q.id)}` === location.hash);
    const at = placeAt(location.hash.slice(1)) ?? (same ? placeAt(kept.at) : null);
    show(at ?? OVERVIEW, { push: false, focus: false });
    if (at && !row) return;
    const wanted = row?.id ?? spec.open;
    if (!wanted) return;
    const named = bySetting(wanted);
    if (named) seeSetting(named.q, named.f);
    else if (topics.some((topic) => topic.id === wanted)) show({ kind: "topic", id: wanted }, { push: false, focus: false });
    else if (byId.has(wanted)) showRow(byId.get(wanted));
  }

  // Whether something was sent from this page before, which the config may hold by now.
  let sentOnce = Boolean(data.previous);
  /** What was sent, as the changes themselves and the replies, with the way back to change more. */
  function settingsReceipt(next, agreed = A) {
    if (lookDialog.open) lookDialog.close();
    const changes = S.settingsState(qs, agreed).changes;
    // Something changed while it was under way is not sent, and is still there.
    const more = !S.sameJson(A, agreed);
    const replied = repliesGiven();
    const again = sentOnce;
    sentOnce = true;
    const [title, words] = isNew ? ["Sent to the agent", "It shows you in the chat which files it will write, and sets the project up once you agree. To change anything later, ask it to open the workflow settings: they are these same pages."]
      : changes.length ? [`Sent: ${plural(changes.length, "change")}`, "The agent saves these now, and says in the chat what it did."]
        : replied.length ? [`Sent: your ${replied.length === 1 ? "reply" : "replies"}`, "The agent has it. Your settings stay as they are."]
          : ["Sent: no changes", again ? "Nothing more changes, and what you sent before still stands. To reverse it, ask the agent to open this page again, and change it back there." : "Your settings stay as they are."];
    receiptView.replaceChildren(...[
      h("h2", null, title),
      h("p", { class: "sub" }, words),
      more ? h("p", { class: "field-err" }, "You changed something while this was being sent. That is not in it: go back to the settings, and send it too.") : null,
      h("div", { class: "acts" }, next ? h("button", { class: "btn primary", type: "button", onclick: () => location.assign(next.href) }, `Next waiting ask: ${next.title}`) : null,
        h("button", { class: "btn", type: "button", onclick: () => hideReceipt() }, "Back to the settings"), served ? h("a", { class: "btn", href: "/" }, "All asks") : null),
      changes.length || replied.length ? h("ol", null, changes.map((c) => h("li", null, h("div", { class: "q-t" }, nameOf(c)), h("div", { class: "a-t" }, isNew && settingOf(c)?.kind !== "rows" ? nowWords(c) : changeWords(c)))),
        replied.map((q) => h("li", null, h("div", { class: "q-t" }, `Your reply under ${q.text}`), h("div", { class: "a-t" }, A[q.id].reply)))) : null].filter(Boolean));
    receiptShow(more);
  }
