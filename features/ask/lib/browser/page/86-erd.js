// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- the data model (erd) ------------------------------------------------------
  // Tables as cards of their columns, keys marked, and the links between them
  // with crow's feet: one or many at each end. What a proposed migration
  // changes is marked, added, changed, or dropped. All tables, or only the
  // changes and what they link to; a click on a table shows it whole below,
  // with its notes, indexes, sample rows, and the kit's checks, and on a
  // datamodel page a Comment for a table or a column goes in the note of the
  // model question, where a mark on the card then shows it. Drawn as SVG built
  // node by node (85-charts.js), checked and made ready in features/ask/lib/erd/erd.mjs.

  const CARD = { w: 230, head: 30, row: 19, pad: 18, gapX: 84, gapY: 26, most: 12 };
  const CHANGE_WORD = { add: "new", change: "changed", remove: "dropped" };
  const KIND_WORD = { "many-one": "many to one", "one-one": "one to one" };
  const erds = [];
  /** An erd block's model: its own, or, on a datamodel page, the page's, kept once on the spec. */
  function erdOf(b) {
    if (!b.page) return b;
    b.model ??= { ...(spec.model ?? { tables: [], links: [], checks: [] }), type: "erd", title: b.title, note: b.note, id: b.id, focus: b.focus || spec.model?.focus || "" };
    return b.model;
  }
  /** The model question's note, read for comments: each line that starts "table:" or "table.column:". */
  function erdComments() {
    const note = A.model?.note ?? "";
    const out = new Map();
    for (const line of note.split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][\w$]*)(?:\.([A-Za-z_][\w$]*))?\s*:/);
      if (m) out.set(m[1], (out.get(m[1]) ?? 0) + 1);
    }
    return out;
  }
  /** Comments on a table or a column go in the model question's note, when the page has one. */
  const commentable = () => Boolean(spec.model) && uis.has("model");
  function erdComment(at) {
    const ui = uis.get("model");
    if (!ui) return;
    const v = entry("model");
    const start = `${at}: `;
    v.note = v.note ? `${v.note.replace(/\s*$/, "")}\n${start}` : start;
    snapshot(true);
    changed("model");
    go("model", true);
    ui.focusNote();
    const area = document.activeElement;
    if (area?.setSelectionRange) area.setSelectionRange(area.value.length, area.value.length);
  }
  /** After a question draws from its answer: the model question's comments mark the cards. */
  function erdAnswerDrawn(id) {
    if (id !== "model") return;
    // A diagram drawn again, as a live page's are, is let go once it has left the page.
    for (let i = erds.length - 1; i >= 0; i--) if (!erds[i].host.isConnected) erds.splice(i, 1);
    const said = erdComments();
    erds.forEach((e) => e.marks(said));
  }

  /** Ranks for the tables shown: a table one rank past the furthest table it points to, so the tables pointed at stand left. */
  function erdLayout(tables, links) {
    const names = tables.map((t) => t.name);
    const rank = new Map(names.map((n) => [n, 0]));
    let edges = links.filter((l) => l.from.table !== l.to.table && rank.has(l.from.table) && rank.has(l.to.table));
    // A link that closes a loop, such as two tables that point at each other, is left out of the ranking, as a diagram's is.
    const out = new Map(names.map((n) => [n, []]));
    edges.forEach((l, i) => out.get(l.from.table).push(i));
    const back = new Set();
    const state = new Map();
    for (const start of names) {
      if (state.has(start)) continue;
      const stack = [[start, 0]];
      state.set(start, 1);
      while (stack.length) {
        const top = stack.at(-1);
        const list = out.get(top[0]);
        if (top[1] >= list.length) { state.set(top[0], 2); stack.pop(); continue; }
        const i = list[top[1]++];
        const to = edges[i].to.table;
        if (state.get(to) === 1) back.add(i);
        else if (!state.has(to)) { state.set(to, 1); stack.push([to, 0]); }
      }
    }
    edges = edges.filter((_, i) => !back.has(i));
    for (let pass = 0; pass < names.length; pass++) {
      let moved = false;
      for (const l of edges) if (rank.get(l.from.table) < rank.get(l.to.table) + 1) { rank.set(l.from.table, rank.get(l.to.table) + 1); moved = true; }
      if (!moved) break;
    }
    // No rank is left empty.
    const used = [...new Set(rank.values())].sort((a, b) => a - b);
    for (const [n, r] of rank) rank.set(n, used.indexOf(r));
    const columns = [];
    for (const t of tables) (columns[rank.get(t.name)] ??= []).push(t);
    // Within a rank, a table sits near the tables it points to, else in the model's order.
    const y = new Map();
    const at = new Map();
    const heightOf = (t) => CARD.head + Math.min(t.columns.length, CARD.most + (t.columns.length > CARD.most ? 1 : 0)) * CARD.row + 10;
    let height = 0;
    columns.forEach((col, r) => {
      const wish = (t) => {
        const to = edges.filter((l) => l.from.table === t.name && y.has(l.to.table)).map((l) => y.get(l.to.table));
        return to.length ? to.reduce((a, b) => a + b, 0) / to.length : Infinity;
      };
      const sorted = (col ?? []).map((t, i) => [t, wish(t), i]).sort((a, b) => (a[1] === b[1] ? a[2] - b[2] : a[1] - b[1])).map(([t]) => t);
      let top = CARD.pad;
      for (const t of sorted) {
        at.set(t.name, { x: CARD.pad + r * (CARD.w + CARD.gapX), y: top, h: heightOf(t) });
        y.set(t.name, top);
        top += heightOf(t) + CARD.gapY;
      }
      height = Math.max(height, top);
    });
    const width = CARD.pad * 2 + Math.max(1, columns.length) * CARD.w + Math.max(0, columns.length - 1) * CARD.gapX;
    return { at, width, height: height + CARD.pad };
  }

  function erdBlock(b) {
    let view = b.focus ? "focus" : "all";
    let chosen = b.focus || "";
    const changedAny = b.tables.some((t) => t.change);
    const host = h("div", { class: "viz-diagram erd-host", tabindex: "0", role: "img", "aria-label": erdSummary(b) });
    const detail = h("div", { class: "erd-detail", "aria-live": "polite" });
    const viewSeg = h("div", { class: "seg", role: "group", "aria-label": "Which tables to show" });
    const tablePick = h("select", { class: "pick", "aria-label": "Show a table", onchange: (e) => choose(e.target.value) }, h("option", { value: "" }, "Show a table…"), b.tables.map((t) => h("option", { value: t.name }, t.name)));
    const shown = () => {
      if (view === "all") return b.tables;
      // A query's tables, and what links them, from "How the app reads it".
      if (view.startsWith("query:")) {
        const q = (b.queries ?? []).find((x) => x.id === view.slice(6));
        return b.tables.filter((t) => q?.tables.includes(t.name));
      }
      const keep = new Set();
      const seed = view === "focus" ? [chosen] : b.tables.filter((t) => t.change).map((t) => t.name);
      for (const name of seed) keep.add(name);
      for (const l of b.links) if (seed.includes(l.from.table) || seed.includes(l.to.table)) { keep.add(l.from.table); keep.add(l.to.table); }
      return b.tables.filter((t) => keep.has(t.name));
    };
    const cardEls = new Map();
    let drawnFor = "";
    function draw(force = true) {
      // A resize that leaves the width as it was draws nothing again.
      const key = `${host.clientWidth}|${view}|${chosen}|${cssToken("--panel")}|${cssToken("--accent")}|${cssToken("--font")}`;
      if (!force && key === drawnFor) return;
      drawnFor = key;
      const svg = erdSvg(b, shown(), chosen, cardEls, (name) => choose(name));
      const natural = Number(svg.getAttribute("width"));
      const room = host.clientWidth;
      const scale = room && natural > room ? Math.max(0.7, room / natural) : 1;
      if (scale < 1) { svg.setAttribute("width", Math.round(natural * scale)); svg.setAttribute("height", Math.round(Number(svg.getAttribute("height")) * scale)); }
      host.replaceChildren(svg);
      b.svg = svg;
      marks();
      firstSight(host, `erd:${b.title}:${b.id}`, () => b.svg);
    }
    function marks(said = erdComments()) {
      for (const [name, g] of cardEls) {
        const n = said.get(name) ?? 0;
        g.querySelector(".erd-mark")?.remove();
        if (!n) continue;
        const r = g.querySelector("rect");
        const x = Number(r.getAttribute("x")) + CARD.w - 12;
        const y = Number(r.getAttribute("y"));
        g.append(sv("g", { class: "erd-mark" }, sv("title", null, `${n} ${n === 1 ? "comment" : "comments"} in the note`), sv("circle", { cx: x, cy: y, r: 9, fill: cssToken("--accent") }), sv("text", { x, y: y + 4, "text-anchor": "middle", fill: cssToken("--on-accent"), "font-size": 11, "font-weight": 600 }, n)));
      }
    }
    function setView(next) {
      view = next;
      viewSeg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.view === view)));
      draw();
    }
    function choose(name) {
      const was = chosen;
      chosen = name;
      tablePick.value = name;
      if (view === "focus" && !name) view = "all";
      drawDetail();
      // Only the focus view shows other tables for another choice; elsewhere the card's outline moves.
      if (view === "focus" || !cardEls.has(name || was)) { draw(); return; }
      for (const [n, g] of cardEls) {
        const t = b.tables.find((x) => x.name === n);
        const r = g.querySelector("rect");
        g.classList.toggle("on", n === name);
        if (!t.change) { r.setAttribute("stroke", n === name ? cssToken("--accent") : cssToken("--line-3")); r.setAttribute("stroke-width", n === name ? 2 : 1); }
      }
    }
    viewSeg.append(...[["all", "All tables"], ...(changedAny ? [["changes", "Changes"]] : []), ["focus", "This table and its links"]].map(([id, label]) => h("button", { type: "button", "data-view": id, "aria-pressed": String(view === id), onclick: () => { if (id === "focus" && !chosen) chosen = b.tables.find((t) => t.change)?.name ?? b.tables[0]?.name ?? ""; setView(id); drawDetail(); } }, label)));
    function drawDetail() {
      const t = b.tables.find((x) => x.name === chosen);
      detail.replaceChildren(...(t ? erdDetail(b, t, () => choose("")) : [h("p", { class: "muted small" }, "Click a table to see it whole: its columns, indexes, notes, and sample rows.")]));
    }
    const checkBox = erdCheckList(b, (name) => { choose(name); detail.scrollIntoView({ block: "nearest" }); });
    const tools = h("div", { class: "table-tools erd-tools" }, viewSeg, tablePick, h("span", { class: "muted small grow right" }, erdCount(b)));
    erds.push({ marks, host });
    fitted(host, () => draw(false));
    drawDetail();
    const reads = erdQueries(b, (q) => { view = `query:${q.id}`; viewSeg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", "false")); draw(); host.scrollIntoView({ block: "nearest" }); });
    return h("div", { class: "viz erd" }, tools, checkBox, host, detail, reads);
  }

  /** A table's lifecycle line in its panel, or null. */
  function erdLife(b, t) {
    const x = (b.lifecycle ?? []).find((y) => y.table === t.name);
    return x ? h("p", { class: "small erd-life" }, h("b", null, "Its data: "), x.said, ".") : null;
  }
  /** How the app reads the model: each query, what it reads, its SQL and its plan, and the tables it reads, to show. */
  function erdQueries(b, onShow) {
    const qs = b.queries ?? [];
    if (!qs.length) return null;
    const scanning = qs.filter((q) => q.scans.length).length;
    return h("details", { class: "erd-reads", open: scanning > 0 },
      h("summary", null, `How the app reads it: ${qs.length} ${qs.length === 1 ? "query" : "queries"}${scanning ? `, ${scanning} reading a whole table` : ""}`),
      h("ol", { class: "erd-queries" }, qs.map((q) => h("li", { class: q.scans.length ? "scans" : "" },
        h("div", { class: "erd-q-head" }, h("b", null, q.id), q.story ? h("span", { class: "chip" }, q.story) : null, h("span", { class: "grow" }, q.text),
          q.scans.length ? h("span", { class: "chip erd-chip erd-change" }, `reads the whole of ${q.scans.join(", ")}`) : null,
          q.tables.length ? h("button", { class: "ghost", type: "button", onclick: () => onShow(q) }, "Show its tables") : null),
        q.sql ? h("pre", { class: "erd-sql" }, q.sql) : null,
        q.plan ? h("ul", { class: "erd-plan muted small" }, q.plan.map((line) => h("li", { class: /^SCAN \S+$/.test(line) ? "scan" : "" }, line))) : q.sql ? h("p", { class: "muted small" }, "No plan: the model lists its tables, so there is no database to ask.") : null))));
  }

  /** PK, FK, and UK for a column; a primary key is unique already, so it says PK alone. */
  const keyBadge = (c, sep = " ") => [c.pk ? "PK" : "", c.fk ? "FK" : "", c.unique && !c.pk ? "UK" : ""].filter(Boolean).join(sep);
  /** How many tables, and how many of them the change adds, changes, or drops. */
  function erdCount(b) {
    const counts = ["add", "change", "remove"].map((c) => [c, b.tables.filter((t) => t.change === c).length]).filter(([, n]) => n);
    return `${b.tables.length} ${b.tables.length === 1 ? "table" : "tables"}${counts.length ? `: ${counts.map(([c, n]) => `${n} ${CHANGE_WORD[c]}`).join(", ")}` : ""}${b.from === "migrations" ? ", read from the migrations" : ""}`;
  }
  /** The kit's checks, warnings first, open while any warns; each names the table to show. */
  function erdCheckList(b, onAt) {
    if (!b.checks.length) return null;
    const warn = b.checks.filter((k) => k.level === "warn").length;
    return h("details", { class: "erd-checkbox", open: warn > 0 }, h("summary", null, `The kit's checks: ${warn} to look at, ${b.checks.length - warn} to note`),
      h("ul", { class: "erd-checks" }, b.checks.map((k) => h("li", { class: `erd-check ${k.level}` }, h("span", { class: "erd-level" }, k.level === "warn" ? "⚠" : "i"), " ", h("button", { class: "linkish", type: "button", onclick: () => onAt(k.at.split(".")[0]) }, k.at), `: ${k.text}`))));
  }
  /** One table whole: its columns, notes, indexes, checks, and sample rows; on a datamodel page, Comment for it and each column. */
  function erdDetail(b, t, onClose) {
    // Asked each time: the page's questions are built after its blocks.
    const comments = commentable();
    const points = (c) => (c.fk ? `${c.fk.table}.${c.fk.column}, on delete ${c.fk.onDelete}` : "");
    const cols = h("table", { class: "rows data erd-columns" },
      h("thead", null, h("tr", null, ["Column", "Type", "Keys", "Empty", "Default", "Points to", "Why", ...(comments ? [""] : [])].map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", null, t.columns.map((c) => h("tr", { class: c.change ? `erd-${c.change}` : "" },
        h("td", null, h("b", null, c.name), c.change ? h("span", { class: `chip erd-chip erd-${c.change}`, title: c.was ? `Was ${c.was}` : "" }, CHANGE_WORD[c.change]) : null, c.personal ? h("span", { class: "chip erd-chip erd-personal", title: "Personal data" }, "personal") : null),
        h("td", { class: "num" }, c.type || "any"),
        h("td", null, keyBadge(c)),
        h("td", null, c.notnull || c.pk ? "No" : "Yes"),
        h("td", { class: "num" }, c.default),
        h("td", null, points(c)),
        h("td", { class: "muted" }, c.note),
        comments ? h("td", null, h("button", { class: "ghost", type: "button", onclick: () => erdComment(`${t.name}.${c.name}`) }, "Comment")) : null))));
    const own = b.checks.filter((k) => k.at === t.name || k.at.startsWith(`${t.name}.`));
    const sample = t.rows?.length ? Object.keys(t.rows[0]) : [];
    return [
      h("div", { class: "block-head" }, h("h4", { class: "erd-name grow" }, t.name, t.change ? h("span", { class: `chip erd-chip erd-${t.change}` }, CHANGE_WORD[t.change]) : null),
        comments ? h("button", { class: "btn", type: "button", onclick: () => erdComment(t.name) }, "Comment on the table") : null,
        h("button", { class: "ghost", type: "button", onclick: onClose }, "Close")),
      t.note ? h("p", { class: "block-note" }, t.note) : null,
      erdLife(b, t),
      h("div", { class: "table-wrap" }, cols),
      t.indexes.length ? h("p", { class: "small" }, h("b", null, "Indexes: "), t.indexes.flatMap((ix, i) => [i ? "; " : "", `${ix.name} (${ix.columns.join(", ")})${ix.unique ? " unique" : ""}${ix.change ? ` ${CHANGE_WORD[ix.change]}` : ""}`])) : null,
      own.length ? h("ul", { class: "erd-checks" }, own.map((k) => h("li", { class: `erd-check ${k.level}` }, h("b", null, k.at), `: ${k.text}`))) : null,
      sample.length ? h("div", null, h("h5", { class: "erd-sub" }, "Sample rows"), h("div", { class: "table-wrap" }, h("table", { class: "rows data" }, h("thead", null, h("tr", null, sample.map((k) => h("th", { scope: "col" }, k)))), h("tbody", null, t.rows.map((r) => h("tr", null, sample.map((k) => h("td", null, r[k] ?? "")))))))) : null,
    ].filter(Boolean);
  }

  function erdSummary(b) {
    const changed = b.tables.filter((t) => t.change).map((t) => `${t.name} ${CHANGE_WORD[t.change]}`);
    return `Data model${b.title ? ` ${b.title}` : ""}: ${b.tables.length} tables${changed.length ? `, ${changed.join(", ")}` : ""}. ${b.links.map((l) => `${l.from.table} to ${l.to.table}, ${KIND_WORD[l.kind]}`).join("; ")}.`;
  }

  /** The tables shown, as cards, with a link for each foreign key: a crow's foot at the many end, a bar at the one. */
  function erdSvg(b, tables, chosen, cardEls, onPick) {
    const links = b.links.filter((l) => tables.some((t) => t.name === l.from.table) && tables.some((t) => t.name === l.to.table));
    const { at, width, height } = erdLayout(tables, links);
    const ink = cssToken("--text");
    const muted = cssToken("--muted");
    const panel = cssToken("--panel");
    const sunk = cssToken("--sunk");
    const line = cssToken("--line-3");
    const tones = { add: cssToken("--ok"), change: cssToken("--warn"), remove: cssToken("--bad"), info: cssToken("--info") };
    const tone = (change) => tones[change] ?? line;
    const accent = cssToken("--accent");
    const svg = sv("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "viz-svg erd-svg", "font-family": cssToken("--font") || "system-ui", "font-size": 12 });
    const edges = sv("g");
    const cards = sv("g");
    const rowY = (t, name) => {
      const p = at.get(t.name);
      const i = t.columns.findIndex((c) => c.name === name);
      const shownAt = i < 0 ? 0 : Math.min(i, CARD.most);
      return p.y + CARD.head + shownAt * CARD.row + CARD.row / 2;
    };
    const byName = new Map(tables.map((t) => [t.name, t]));
    const linkEls = [];
    for (const l of links) {
      const from = byName.get(l.from.table);
      const to = byName.get(l.to.table);
      const a = at.get(from.name);
      const z = at.get(to.name);
      const y1 = rowY(from, l.from.column);
      const y2 = rowY(to, l.to.column);
      const stroke = l.change ? tone(l.change) : line;
      let d;
      let fx;
      let fdir;
      let tx;
      let tdir;
      if (from === to) {
        fx = a.x + CARD.w; tx = a.x + CARD.w; fdir = 1; tdir = 1;
        d = `M${fx},${y1}C${fx + 40},${y1} ${tx + 40},${y2} ${tx},${y2}`;
      } else if (z.x + CARD.w <= a.x) {
        fx = a.x; tx = z.x + CARD.w; fdir = -1; tdir = 1;
        d = `M${fx},${y1}C${fx - CARD.gapX / 2},${y1} ${tx + CARD.gapX / 2},${y2} ${tx},${y2}`;
      } else if (a.x + CARD.w <= z.x) {
        fx = a.x + CARD.w; tx = z.x; fdir = 1; tdir = -1;
        d = `M${fx},${y1}C${fx + CARD.gapX / 2},${y1} ${tx - CARD.gapX / 2},${y2} ${tx},${y2}`;
      } else {
        fx = a.x + CARD.w; tx = z.x + CARD.w; fdir = 1; tdir = 1;
        const out = fx + 36;
        d = `M${fx},${y1}C${out},${y1} ${out},${y2} ${tx},${y2}`;
      }
      const path = sv("path", { d, fill: "none", stroke, "stroke-width": l.change ? 2 : 1.5, "stroke-dasharray": l.change === "remove" ? "5 4" : null, "data-line": "" });
      // The many end: three short lines spread at the column; one to one, a bar. The one end: a bar.
      const foot = l.kind === "many-one"
        ? sv("path", { d: `M${fx + fdir * 12},${y1}L${fx},${y1 - 6}M${fx + fdir * 12},${y1}L${fx},${y1}M${fx + fdir * 12},${y1}L${fx},${y1 + 6}`, stroke, "stroke-width": 1.5, fill: "none" })
        : sv("path", { d: `M${fx + fdir * 8},${y1 - 6}L${fx + fdir * 8},${y1 + 6}`, stroke, "stroke-width": 1.5 });
      const head = sv("path", { d: `M${tx + tdir * 8},${y2 - 6}L${tx + tdir * 8},${y2 + 6}`, stroke, "stroke-width": 1.5 });
      const g = sv("g", { class: "erd-link" }, sv("title", null, `${l.from.table}.${l.from.column} → ${l.to.table}.${l.to.column}: ${KIND_WORD[l.kind]}, on delete ${l.onDelete}${l.change ? ` (${CHANGE_WORD[l.change]})` : ""}`), path, foot, head);
      edges.append(g);
      linkEls.push({ l, g, stroke });
    }
    for (const t of tables) {
      const p = at.get(t.name);
      const border = t.change ? tone(t.change) : t.name === chosen ? accent : line;
      const g = sv("g", { class: `erd-card${t.name === chosen ? " on" : ""}`, tabindex: "0", role: "button", "aria-label": `${t.name}${t.change ? `, ${CHANGE_WORD[t.change]}` : ""}, ${t.columns.length} columns`, onclick: () => onPick(t.name), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(t.name); } } },
        sv("title", null, t.note ? `${t.name}: ${t.note}` : t.name),
        sv("rect", { x: p.x, y: p.y, width: CARD.w, height: p.h, rx: 8, fill: panel, stroke: border, "stroke-width": t.change || t.name === chosen ? 2 : 1, "stroke-dasharray": t.change === "remove" ? "6 4" : null }),
        sv("rect", { x: p.x + 1, y: p.y + 1, width: CARD.w - 2, height: CARD.head - 2, rx: 7, fill: sunk }),
        sv("text", { x: p.x + 10, y: p.y + 19, fill: ink, "font-weight": 600, "text-decoration": t.change === "remove" ? "line-through" : null }, t.name.length > 24 ? `${t.name.slice(0, 23)}…` : t.name),
        t.change ? sv("text", { x: p.x + CARD.w - 26, y: p.y + 19, "text-anchor": "end", fill: tone(t.change), "font-size": 11 }, CHANGE_WORD[t.change]) : null);
      t.columns.slice(0, CARD.most).forEach((c, i) => {
        const y = p.y + CARD.head + i * CARD.row + 14;
        const badge = keyBadge(c);
        const colour = c.change ? tone(c.change) : ink;
        if (c.change) g.append(sv("rect", { x: p.x + 1, y: y - 13, width: 3, height: CARD.row - 2, fill: tone(c.change) }));
        g.append(
          sv("text", { x: p.x + 10, y, fill: colour, "font-weight": c.pk ? 600 : 400, "text-decoration": c.change === "remove" ? "line-through" : null }, c.name.length > 18 ? `${c.name.slice(0, 17)}…` : c.name, c.notnull || c.pk ? "" : "?", c.personal ? sv("tspan", { fill: tones.info, "font-size": 10, dx: 4 }, "personal") : null),
          sv("text", { x: p.x + CARD.w - 10, y, "text-anchor": "end", fill: muted, "font-size": 11 }, `${(c.type || "any").toLowerCase().slice(0, 12)}${badge ? ` ${badge}` : ""}`));
      });
      if (t.columns.length > CARD.most) g.append(sv("text", { x: p.x + 10, y: p.y + CARD.head + CARD.most * CARD.row + 14, fill: muted, "font-size": 11 }, `+ ${t.columns.length - CARD.most} more`));
      // Hovering a card brings out its links.
      g.addEventListener("pointerenter", () => linkEls.forEach(({ l, g: el }) => el.style.opacity = l.from.table === t.name || l.to.table === t.name ? "1" : "0.25"));
      g.addEventListener("pointerleave", () => linkEls.forEach(({ g: el }) => (el.style.opacity = "1")));
      cardEls.set(t.name, g);
      cards.append(g);
    }
    svg.append(sv("rect", { class: "viz-bg", width: "100%", height: "100%", fill: "none" }), edges, cards);
    return svg;
  }

  /** The model as Mermaid's erDiagram, which Markdown viewers draw. */
  function erdMermaid(b) {
    const word = (s) => String(s || "any").replace(/[^A-Za-z0-9_]/g, "_");
    const said = (s) => String(s).replace(/["\r\n]+/g, " ");
    const out = ["erDiagram"];
    for (const l of b.links) {
      const from = b.tables.find((t) => t.name === l.from.table)?.columns.find((c) => c.name === l.from.column);
      const parent = from?.notnull || from?.pk ? "||" : "|o";
      out.push(`  ${word(l.to.table)} ${parent}--${l.kind === "one-one" ? "o|" : "o{"} ${word(l.from.table)} : "${said(l.from.column)}"`);
    }
    for (const t of b.tables) {
      out.push(`  ${word(t.name)} {`);
      for (const c of t.columns) out.push(`    ${word(c.type)} ${word(c.name)}${keyBadge(c) ? ` ${keyBadge(c, ", ")}` : ""}${c.change || c.note ? ` "${said([c.change ? CHANGE_WORD[c.change] : "", c.note].filter(Boolean).join(": "))}"` : ""}`);
      out.push("  }");
    }
    return `${out.join("\n")}\n`;
  }
  /** The model as Markdown: each table's columns, then the links and the checks. */
  function erdMd(b) {
    const out = [];
    for (const t of b.tables) {
      out.push(`### ${mdCell(t.name)}${t.change ? ` (${CHANGE_WORD[t.change]})` : ""}`, "");
      if (t.note) out.push(mdCell(t.note), "");
      out.push(tableMd([{ label: "Column" }, { label: "Type" }, { label: "Keys" }, { label: "Empty" }, { label: "Points to" }, { label: "Change" }, { label: "Why" }], t.columns.map((c) => [c.name, c.type, keyBadge(c), c.notnull || c.pk ? "no" : "yes", c.fk ? `${c.fk.table}.${c.fk.column} (on delete ${c.fk.onDelete})` : "", c.change ? `${CHANGE_WORD[c.change]}${c.was ? `, was ${c.was}` : ""}` : "", c.note])));
    }
    if (b.links.length) out.push("### Links", "", ...b.links.map((l) => `- ${mdCell(`${l.from.table}.${l.from.column} → ${l.to.table}.${l.to.column}`)}: ${KIND_WORD[l.kind]}, on delete ${mdCell(l.onDelete)}${l.change ? ` (${CHANGE_WORD[l.change]})` : ""}`), "");
    // The agent's words and SQL are text in the file, never Markdown of their own: each mark is escaped, and SQL is fenced longer than any run of backticks in it.
    const md = (s) => mdCell(s).replace(/[\\`*_[\]()!<>#~]/g, "\\$&");
    const fence = (s) => "`".repeat(Math.max(3, ...[...String(s).matchAll(/`+/g)].map((m) => m[0].length + 1)));
    if (b.queries?.length) out.push("### How the app reads it", "", ...b.queries.flatMap((q) => [`- **${md(q.id)}**${q.story ? ` (${md(q.story)})` : ""}: ${md(q.text)}${q.scans.length ? ` (reads the whole of ${md(q.scans.join(", "))})` : ""}`, ...(q.sql ? ["", `  ${fence(q.sql)}sql`, ...String(q.sql).split("\n").map((l) => `  ${l}`), `  ${fence(q.sql)}`, ""] : []), ...(q.plan ?? []).map((l) => `  - ${md(l)}`)]), "");
    if (b.lifecycle?.length) out.push("### What a delete takes", "", ...b.lifecycle.map((x) => `- **${md(x.table)}**: ${md(x.said)}`), "");
    if (b.checks.length) out.push("### The kit's checks", "", ...b.checks.map((k) => `- ${k.level === "warn" ? "⚠ " : ""}${mdCell(k.at)}: ${mdCell(k.text)}`), "");
    return `${out.join("\n")}\n`;
  }
