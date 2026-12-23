// Changes a JSON file's text where a value stands, so the rest of the file
// keeps its layout: its indentation, its line endings, its byte-order mark, and
// the order of its keys. It also prints a value the way the text around it is
// laid out. The caller reads the result back before writing it, as
// features/config/lib/write.mjs does: a text edit is only as good as that check.

/** JSON on one line, with a space after each comma and colon. */
export function oneLine(value) {
  if (Array.isArray(value)) return `[${value.map(oneLine).join(", ")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    return entries.length ? `{ ${entries.map(([key, inner]) => `${JSON.stringify(key)}: ${oneLine(inner)}`).join(", ")} }` : "{}";
  }
  return JSON.stringify(value);
}

/** JSON indented by `unit`, two spaces unless given, where anything that fits in 72 characters stays on one line. */
export function pretty(value, indent = "", unit = "  ") {
  const line = oneLine(value);
  if (line.length + indent.length <= 72 || !value || typeof value !== "object") return line;
  const next = `${indent}${unit}`;
  const items = Array.isArray(value) ? value.map((inner) => `${next}${pretty(inner, next, unit)}`) : Object.entries(value).map(([key, inner]) => `${next}${JSON.stringify(key)}: ${pretty(inner, next, unit)}`);
  return Array.isArray(value) ? `[\n${items.join(",\n")}\n${indent}]` : `{\n${items.join(",\n")}\n${indent}}`;
}

/**
 * Where each value of a JSON text stands, as { start, end, kind, members | items }: an object's `members` are
 * { key, start, colon, value } in the order written, a key written twice twice. The text is JSON already, as
 * editJson makes sure: nothing here checks it, and it would never end on one that is not.
 */
function parseTree(text) {
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const space = () => {
    while (" \t\r\n".includes(text[at]) && at < text.length) at += 1;
  };
  const string = () => {
    const start = at;
    at += 1;
    while (text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
    at += 1;
    return JSON.parse(text.slice(start, at));
  };
  /** Each member or item up to `close`, read by `one`. */
  const list = (close, one) => {
    const out = [];
    at += 1;
    space();
    while (text[at] !== close) {
      out.push(one());
      space();
      if (text[at] === ",") at += 1;
      space();
    }
    at += 1;
    return out;
  };
  const value = () => {
    space();
    const start = at;
    if (text[at] === "{") {
      const members = list("}", () => {
        const from = at;
        const key = string();
        const colon = at;
        space();
        at += 1;
        return { key, start: from, colon, value: value() };
      });
      return { start, end: at, kind: "object", members };
    }
    if (text[at] === "[") {
      const items = list("]", value);
      return { start, end: at, kind: "list", items };
    }
    if (text[at] === '"') string();
    else while (at < text.length && !" \t\r\n,]}".includes(text[at])) at += 1;
    return { start, end: at, kind: "scalar" };
  };
  return value();
}

const hasLine = (text) => text.includes("\n");
const inside = (node) => node.members?.map((member) => member.value) ?? node.items ?? [];

/** The spaces a line starts with, for the line `at` is on. */
const indentOfLine = (text, at) => /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1).replace(/^\uFEFF/, ""))[0];

/** The indentation of the line `at` is on, when only spaces stand before it there; else null. */
function indentAt(text, at) {
  const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at).replace(/^\uFEFF/, "");
  return /^[ \t]*$/.test(line) ? line : null;
}

/** How a text is laid out: its line ending, one level of indentation, its colon, and whether it is all on one line or every filled list and group is opened out. */
function layoutOf(text, root) {
  const first = root.members?.[0];
  const nested = [];
  const walk = (node) => {
    for (const each of inside(node)) {
      if (inside(each).length) nested.push(hasLine(text.slice(each.start, each.end)));
      walk(each);
    }
  };
  walk(root);
  const lines = !first || hasLine(text.slice(root.start, root.end));
  return {
    eol: text.includes("\r\n") ? "\r\n" : "\n",
    unit: (lines && first && indentAt(text, first.start)) || "  ",
    colon: first && !hasLine(text.slice(first.colon, first.value.start)) ? text.slice(first.colon, first.value.start) : ": ",
    lines,
    opened: nested.length > 0 && nested.every(Boolean),
  };
}

/** A value as text at an indentation, in the layout of the file: on one line while `flat`, else as the file's own lists and groups are. */
function print(value, indent, layout, flat) {
  if (flat || !layout.lines) return layout.colon.endsWith(" ") ? oneLine(value) : JSON.stringify(value);
  const text = layout.opened ? JSON.stringify(value, null, layout.unit).replaceAll("\n", `\n${indent}`) : pretty(value, indent, layout.unit);
  return text.replaceAll("\n", layout.eol);
}

/** A value under the keys left of its path: { a: { b: value } } for ["a", "b"]. */
const nest = (keys, value) => keys.reduceRight((inner, key) => ({ [key]: inner }), value);

const swap = (text, start, end, by) => `${text.slice(0, start)}${by}${text.slice(end)}`;

/** The text with a member added at the end of an object, on a line of its own where the others are. */
function added(text, node, key, value, layout) {
  if (!node.members.length) {
    const indent = indentOfLine(text, node.start);
    if (!layout.lines) return swap(text, node.start, node.end, print({ [key]: value }, indent, layout, true));
    const next = `${indent}${layout.unit}`;
    return swap(text, node.start, node.end, `{${layout.eol}${next}${JSON.stringify(key)}${layout.colon}${print(value, next, layout, false)}${layout.eol}${indent}}`);
  }
  const last = node.members.at(-1);
  const indent = indentAt(text, last.start);
  const before = node.members.at(-2);
  const gap = before ? text.slice(before.value.end, last.start).replace(/^\s*,/, "") : layout.colon.endsWith(" ") ? " " : "";
  const lead = indent === null ? gap : `${layout.eol}${indent}`;
  return swap(text, last.value.end, last.value.end, `,${lead}${JSON.stringify(key)}${layout.colon}${print(value, indent ?? "", layout, indent === null)}`);
}

/** The text without one member of an object, and without the comma and the space that parted it from the next. */
function removed(text, node, at) {
  const { members } = node;
  if (members.length === 1) return swap(text, node.start, node.end, "{}");
  if (at < members.length - 1) return swap(text, members[at].start, members[at + 1].start, "");
  return swap(text, members[at - 1].value.end, members[at].value.end, "");
}

/** The last member of an object with a key, which is the one JSON.parse reads. */
const lastOf = (node, key) => node.members.findLast((member) => member.key === key);

/** The text with the value at `path` set, its groups made as needed; one that is not a group on the way gives way to one. */
function withValue(text, path, value) {
  const root = parseTree(text);
  const layout = layoutOf(text, root);
  let node = root;
  let flat = false;
  for (const [i, key] of path.entries()) {
    const rest = nest(path.slice(i), value);
    if (node.kind !== "object") return swap(text, node.start, node.end, print(rest, indentOfLine(text, node.start), layout, flat));
    const member = lastOf(node, key);
    if (!member) return added(text, node, key, nest(path.slice(i + 1), value), layout);
    flat = indentAt(text, member.start) === null;
    node = member.value;
  }
  return swap(text, node.start, node.end, print(value, indentOfLine(text, node.start), layout, flat));
}

/** The text without the key at `path`, each time it is written, or as it was when it is not there. */
function withoutKey(text, path) {
  for (let now = text; ; ) {
    let node = parseTree(now);
    for (const key of path.slice(0, -1)) node = node?.kind === "object" ? lastOf(node, key)?.value : undefined;
    const at = node?.kind === "object" ? node.members.findLastIndex((member) => member.key === path.at(-1)) : -1;
    if (at < 0) return now;
    now = removed(now, node, at);
  }
}

/** A JSON text with each edit made where it stands, in order: { path, value } sets the value at a list of keys, and { path, unset: true } takes the key out. Throws on a text that is not JSON. */
export function editJson(text, edits) {
  JSON.parse(text.replace(/^\uFEFF/, ""));
  return edits.reduce((now, edit) => (edit.unset ? withoutKey(now, edit.path) : withValue(now, edit.path, edit.value)), text);
}
