// One part of the ask page's script. features/ask/lib/page.mjs joins the parts in
// file order inside a single function, so they share its names; a part is
// not a script on its own. The parts are listed at pageScript
// in features/ask/lib/page.mjs.
  // --- a setting that is a list of entries, such as the people -----------------------

  /** A cell of an entry in words. */
  const cellWords = (c, value) => (c.kind === "flag" ? (value ? c.label : "") : c.kind === "one" ? c.options.find((o) => o.id === value)?.label ?? value ?? "" : c.options.length ? [...c.options.filter((o) => (value ?? []).includes(o.id)).map((o) => o.label), ...[value ?? []].flat().filter((id) => !c.options.some((o) => o.id === id))].join(", ") : [value ?? []].flat().join(", "));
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
    // A cell left empty is no cell, so an entry put back as it was is no change.
    const edit = (i, change) => rows().map((r, n) => (n === i ? JSON.parse(JSON.stringify({ ...r, ...change(r) })) : r));
    function type(i, c, text) {
      put(edit(i, (r) => {
        if (c !== first) return { [c.id]: text || undefined };
        const follow = f.columns.filter((x) => x.derive && (!r[x.id] || r[x.id] === S.derived(x, r[first.id])));
        return { [c.id]: text, ...Object.fromEntries(follow.map((x) => [x.id, S.derived(x, text)])) };
      }), true);
    }
    const addBtn = h("button", { class: "btn set-add", type: "button", onclick: () => {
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
        const help = c.help ? h("span", { class: "muted small", id: `${cid}-help` }, c.help) : null;
        const plainInput = (attrs) => ({ id: cid, "aria-describedby": `${help ? `${cid}-help ` : ""}${cid}-err`, "aria-required": c.must ? "true" : null, onblur: () => { (touched[i] ??= new Set()).add(c.id); afterPress(settingsDraw); }, ...attrs });
        const cellOf = (control, wide = false) => h("div", { class: `set-cell ${wide ? "wide" : ""}` }, h("label", { for: cid }, c.label), control, help, said);
        if (c.kind === "one") {
          const pick = h("select", plainInput({ class: "pick", onchange: (e) => put(edit(i, () => ({ [c.id]: e.target.value || undefined }))) }), h("option", { value: "" }, c.placeholder || (c.must ? "Pick one" : "Not set")), c.options.map((o) => h("option", { value: o.id }, o.label)));
          return { c, said, input: pick, set: (v) => { pick.value = v ?? ""; }, el: cellOf(pick) };
        }
        if (c.kind === "flag") {
          const box = h("input", { type: "checkbox", id: cid, onchange: (e) => put(edit(i, () => ({ [c.id]: e.target.checked || undefined }))) });
          return { c, said, input: box, set: (v) => { box.checked = v === true; }, el: h("div", { class: "set-cell" }, h("div", { class: "set-boxes" }, h("label", null, box, c.label)), help, said) };
        }
        if (c.kind === "lines") {
          const area = h("textarea", plainInput({ rows: "2", spellcheck: "false", placeholder: c.placeholder || null, oninput: (e) => put(edit(i, () => { const lines = e.target.value.split("\n").map((each) => each.trim()).filter(Boolean); return { [c.id]: lines.length ? lines : undefined }; }), true) }));
          return { c, said, input: area, set: (v) => { if (document.activeElement !== area) area.value = (v ?? []).join("\n"); }, el: cellOf(area, true) };
        }
        if (c.kind === "number") {
          const box = h("input", plainInput({ type: "text", inputmode: "decimal", placeholder: c.placeholder || null, oninput: (e) => { const text = e.target.value.trim(); put(edit(i, () => ({ [c.id]: text === "" ? undefined : Number.isFinite(Number(text)) ? Number(text) : text })), true); } }));
          return { c, said, input: box, set: (v) => { if (document.activeElement !== box) box.value = v ?? ""; }, el: cellOf(box) };
        }
        if (c.options.length) {
          const boxes = c.options.map((o) => h("input", { type: "checkbox", value: o.id, onchange: (e) => put(edit(i, (r) => ({ [c.id]: c.options.map((x) => x.id).filter((x) => (x === o.id ? e.target.checked : (r[c.id] ?? []).includes(x))) }))) }));
          return { c, said, boxes, el: h("fieldset", { class: "set-cell wide", "aria-describedby": `${help ? `${cid}-help ` : ""}${cid}-err` }, h("legend", null, c.label), h("div", { class: "set-boxes" }, c.options.map((o, n) => h("label", { title: o.why || null }, boxes[n], o.label))), help, said) };
        }
        const known = c.suggest ? h("datalist", { id: `${cid}-known` }, c.suggest.map((value) => h("option", { value }))) : null;
        const input = h("input", { type: "text", id: cid, list: known ? `${cid}-known` : null, class: c.long ? "mono" : null, spellcheck: "false", autocomplete: "off", placeholder: c.placeholder || null, "aria-describedby": `${cid}-err`, "aria-required": c.must ? "true" : null,
          oninput: (e) => type(i, c, e.target.value), onblur: () => { (touched[i] ??= new Set()).add(c.id); afterPress(settingsDraw); } });
        return { c, said, input, set: (v) => { if (input.value !== (v ?? "")) input.value = v ?? ""; }, el: cellOf([input, known].filter(Boolean), c.long) };
      });
      // What few entries need is folded away, open where there is something in it.
      const rare = cells.filter((cell) => cell.c.rare);
      const gone = h("button", { class: "ghost set-gone", type: "button", onclick: () => { touched.splice(i, 1); put(rows().filter((_, n) => n !== i)); addBtn.focus({ preventScroll: true }); } }, "Remove");
      const up = f.ordered ? h("button", { class: "ghost", type: "button", onclick: () => { const next = [...rows()]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; put(next); cards[i - 1].up.focus({ preventScroll: true }); } }, "Move up") : null;
      return { cells, gone, up, el: h("div", { class: "set-item", role: "group", style: { "--n": Math.min(3, f.columns.filter((c) => !c.rare && !c.long && c.kind !== "lines" && !(c.options.length && c.kind !== "one")).length) || 1 } }, cells.filter((cell) => !cell.c.rare).map((cell) => cell.el), rare.length ? h("details", { class: "set-cell wide set-rare", open: rare.some((cell) => rows()[i]?.[cell.c.id] != null) }, h("summary", null, "Less common"), h("div", { class: "set-rare-in" }, rare.map((cell) => cell.el))) : null, h("div", { class: "set-item-acts" }, up, gone)) };
    }
    return {
      el: h("div", { class: "set-line" }, list, err, h("div", null, addBtn)),
      focus: () => {
        const problems = S.rowsProblems(f, rows());
        // A role nobody holds is no one row's problem: it is given in the first one's boxes.
        const bad = problems.find((p) => p.row != null) ?? problems.find((p) => p.column != null);
        const cell = bad ? cards[bad.row ?? 0]?.cells.find((each) => each.c.id === bad.column) : cards[0]?.cells[0];
        (cell?.input ?? (bad?.words?.length && cell?.boxes?.find((box) => box.value === bad.words[0])) ?? cell?.boxes?.[0] ?? addBtn).focus({ preventScroll: true });
      },
      draw(_, said = "") {
        const now = rows();
        while (cards.length > now.length) cards.pop().el.remove();
        touched.length = Math.min(touched.length, now.length);
        while (cards.length < now.length) { const one = card(cards.length); cards.push(one); list.append(one.el); if (built) M.enter(one.el); }
        addBtn.hidden = now.length >= S.MOST_ROWS;
        const problems = S.rowsProblems(f, now);
        cards.forEach(({ cells, gone, up, el }, i) => {
          const name = now[i][first.id] || `${i + 1}`;
          el.setAttribute("aria-label", `${f.label}: ${name}`);
          gone.hidden = (now.length === 1 && Boolean(f.must)) || Boolean(f.keep?.includes(now[i][first.id]));
          gone.setAttribute("aria-label", `Remove ${name}`);
          if (up) { up.hidden = i === 0; up.setAttribute("aria-label", `Move ${name} up`); }
          for (const { c, said, input, set, boxes, el: cell } of cells) {
            const v = now[i][c.id];
            set?.(v);
            boxes?.forEach((box) => { box.checked = (v ?? []).includes(box.value); });
            // One person holds every role, so roles are asked only once there are two.
            if (c.cover) cell.hidden = now.length === 1 && !(f.alone === false && v != null);
            const problem = problems.find((p) => p.row === i && p.column === c.id)?.problem ?? "";
            const say = problem && (attempted || touched[i]?.has(c.id)) ? problem : "";
            said.textContent = say;
            if (c.kind !== "flag") input?.setAttribute("aria-invalid", String(Boolean(say)));
          }
        });
        const whole = problems.filter((p) => p.row == null).map((p) => p.problem).join(" ");
        // With nothing wrong in it, what is said is how it stands beside another setting.
        err.textContent = problems.length ? (attempted || !problems.some((p) => p.row != null) ? whole : "") : said;
      },
    };
  }
