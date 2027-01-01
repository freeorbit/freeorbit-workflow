// The pages of a settings page: how its settings are laid out, apart from the rows its answers are kept by. Each page has
// groups, each with settings of any row, a row's switch, or a table of settings that are one thing repeated; beside them,
// what the overview says first and what its search goes by.

import { list, str } from "./blocks.mjs";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const ID = /^[a-z][a-z0-9-]{0,39}$/;

/** One group of a page, with only the settings that are there. */
function groupOf(raw, at, known, problems) {
  if (!isObject(raw) || !ID.test(str(raw.id)) || !str(raw.title)) { problems.push(`${at}: a group has an id, a title, and fields`); return null; }
  const fields = list(raw.fields).map(str);
  for (const id of fields) if (!known.fields.has(id)) problems.push(`${at}: ${id} is no setting of the page's rows`);
  const turns = str(raw.switch);
  if (turns && !known.switches.has(turns)) problems.push(`${at}: ${turns} is no row with a switch`);
  const out = { id: str(raw.id), title: str(raw.title), line: str(raw.line), note: str(raw.note), open: raw.open === true, switch: turns, fields };
  if (raw.table == null) return out;
  const heads = list(raw.table.heads).map(str);
  const rows = list(raw.table.rows).map((row) => ({ label: str(row?.label), help: str(row?.help), ids: list(row?.ids).map(str) }));
  const held = rows.flatMap((row) => row.ids);
  if (rows.some((row) => !row.label || row.ids.length !== heads.length - 1)) problems.push(`${at}: a table has a head for each row's label and each of its settings`);
  if (held.length !== fields.length || new Set(held).size !== held.length || held.some((id) => !fields.includes(id))) problems.push(`${at}: a table holds each of its group's settings once`);
  return { ...out, table: { heads, rows } };
}

/** The pages of a spec with none of its own: one for each row, with its less common settings in a group after. */
const pagesOfRows = (rows) => rows.map((q) => {
  const [main, more] = [false, true].map((less) => q.fields.filter((f) => Boolean(f.more) === less).map((f) => f.id));
  const group = (id, title, line, open, fields) => ({ id, title, line, note: "", open, switch: "", fields });
  return { id: q.id, name: q.text, family: q.group, intro: q.detail, word: "", switch: q.switch ? q.id : "", links: [], groups: [...(main.length ? [group("main", "Settings", "", true, main)] : []), ...(more.length ? [group("more", "More settings", "Settings few projects change.", false, more)] : [])] };
});

/**
 * A settings page's layout from its spec, as { topics, guide }: each page with its groups, and `guide`, what to settle
 * first, what people often change, the setting that says most of each feature, and the words searched by. Every setting
 * stands in one group; one left out would be there to apply and nowhere to see, so it is a problem.
 */
export function layoutOf(raw, questions, problems) {
  const rows = questions.filter((q) => q.type === "settings");
  const all = rows.flatMap((q) => q.fields.map((f) => f.id));
  const known = { fields: new Set(all), switches: new Set(rows.filter((q) => q.switch).map((q) => q.id)) };
  const guide = guideOf(raw.guide, known, rows, problems);
  const open = str(raw.open);
  if (open && ![...questions.map((q) => q.id), ...all, ...list(raw.topics).map((page) => page?.id)].includes(open)) problems.push(`open names ${open}, which is no page, row, or setting`);
  // For a project with no settings yet: what to check first, and what happens once it is sent.
  const setup = isObject(raw.setup) ? { setup: { first: list(raw.setup.first).map(str).filter((id) => known.fields.has(id)), notes: list(raw.setup.notes).map(str).filter(Boolean) } } : {};
  if (raw.topics == null) return { topics: pagesOfRows(rows), guide, ...setup };
  const topics = list(raw.topics).map((page, i) => {
    const at = `page ${i + 1}`;
    if (!isObject(page) || !ID.test(str(page.id)) || !str(page.name)) { problems.push(`${at}: a page of settings has an id, a name, and groups`); return null; }
    if (str(page.switch) && !known.switches.has(str(page.switch))) problems.push(`${at}: ${page.switch} is no row with a switch`);
    return {
      id: str(page.id), name: str(page.name), family: str(page.family), intro: str(page.intro), word: str(page.word), switch: str(page.switch),
      groups: list(page.groups).map((group, j) => groupOf(group, `${at} group ${j + 1}`, known, problems)).filter(Boolean),
      links: list(page.links).map(str).filter((id) => known.fields.has(id)),
    };
  }).filter(Boolean);
  const placed = topics.flatMap((page) => page.groups.flatMap((group) => group.fields));
  const ids = topics.map((page) => page.id);
  if (new Set(ids).size !== ids.length) problems.push("two pages of settings have one id");
  const twice = placed.filter((id, i) => placed.indexOf(id) !== i);
  if (twice.length) problems.push(`settings on two pages, or twice on one: ${[...new Set(twice)].join(", ")}`);
  const lost = all.filter((id) => !placed.includes(id));
  if (lost.length) problems.push(`settings on no page: ${lost.join(", ")}`);
  const turned = topics.flatMap((page) => [page.switch, ...page.groups.map((group) => group.switch)]).filter(Boolean);
  for (const id of known.switches) if (turned.filter((each) => each === id).length !== 1) problems.push(`the switch of ${id} stands on one page`);
  return { topics, guide, ...setup };
}

/** What the overview and the search go by, with only what the page holds. */
function guideOf(raw, known, rows, problems) {
  if (raw != null && !isObject(raw)) problems.push("guide holds first, often, now, and find");
  const from = isObject(raw) ? raw : {};
  const ids = new Set([...known.fields, ...rows.flatMap((q) => (q.switch ? [q.switch.id] : []))]);
  const held = (value) => list(value).map(str).filter((id) => ids.has(id));
  return {
    title: str(from.title), intro: str(from.intro), ...(list(from.wrong).length ? { wrong: list(from.wrong).map(str).filter(Boolean) } : {}),
    first: list(from.first).map((each) => ({ any: held(each?.any), title: str(each?.title), why: str(each?.why), ...(Number.isInteger(each?.upTo) ? { upTo: each.upTo } : {}) })).filter((each) => each.any.length && each.title),
    often: list(from.often).map((each) => ({ text: str(each?.text), id: str(each?.id) })).filter((each) => each.text && ids.has(each.id)),
    now: Object.fromEntries(Object.entries(isObject(from.now) ? from.now : {}).map(([row, id]) => [row, str(id)]).filter(([row, id]) => known.switches.has(row) && known.fields.has(id))),
    find: list(from.find).map((each) => ({ words: str(each?.words), ids: held(each?.ids) })).filter((each) => each.words && each.ids.length),
  };
}
