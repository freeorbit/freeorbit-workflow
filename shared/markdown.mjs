// The Markdown pages the kit builds from a project's own docs, such as the review comment, the ledger's summary, and the
// evidence page: a text made plain so it says only what it says, a link to a project's file, and a table.

import { seen } from "./words.mjs";

/**
 * A cell of Markdown that says only what its text says, on GitHub or in any reader of Markdown: one line, cut to `max`, no tag, link, image,
 * mention, issue reference, or code span, no bare address GitHub would link, and every pipe inside its cell.
 * A commit's hash still links to the commit, in this repository.
 */
export const plain = (text, max = 160) => {
  const flat = seen(String(text ?? "").replace(/\s+/g, " "))
    .trim()
    // The ledger's escaped pipes read as pipes, then every backslash is a backslash, so none can undo an escape below.
    .replace(/\\\|/g, "|")
    .replace(/\\/g, "\\\\")
    .replace(/&/g, "&amp;")
    // Before any entity below, whose own # it would split.
    .replace(/#(?=\d)/g, "#&#8203;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[[\]]/g, (char) => `\\${char}`)
    .replace(/@/g, "@&#8203;")
    .replace(/\bGH-(?=\d)/gi, (gh) => `${gh.slice(0, 2)}&#8203;-`)
    // A code span would show the entities above as written, so a backtick is a quote.
    .replace(/`/g, "'")
    .replace(/:\/\//g, ":&#8203;//")
    .replace(/www\./gi, (www) => `${www.slice(0, 3)}&#8203;.`)
    .replace(/\|/g, "\\|");
  return flat.length > max ? `${flat.slice(0, max - 1).replace(/\\+$/, (tail) => (tail.length % 2 ? tail.slice(1) : tail))}…` : flat;
};

/** What could end a link early, or start another beside it, as its percent code. */
const coded = (text) => text.replace(/[()*_~!'#?]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/** A Markdown link to a file of the project, from a page `up` folders below its root, such as "../..": its words made plain, its target built from the path alone, and `at`, a heading's anchor. */
export function fileLink(path, up, words = path, at = "") {
  const target = `${up}/${encodeURI(path).replace(/[()#?*!']/g, coded)}`;
  return `[${plain(words, 300)}](${target}${at ? `#${coded(encodeURIComponent(at))}` : ""})`;
}

// The most rows a table shows, then how many more there are.
const SHOWN = 200;

/** A Markdown table's lines. Its cells are Markdown already, so a text from a doc goes through `plain` first. */
export const table = (columns, rows) => [
  `| ${columns.join(" | ")} |`,
  `| ${columns.map(() => "---").join(" | ")} |`,
  ...rows.slice(0, SHOWN).map((cells) => `| ${cells.join(" | ")} |`),
  ...(rows.length > SHOWN ? ["", `And ${rows.length - SHOWN} more.`] : []),
];

/** IDs as a sentence lists them, with how many more past ten. */
export const listed = (ids) => (ids.length > 10 ? `${ids.slice(0, 10).join(", ")}, and ${ids.length - 10} more` : ids.join(", "));
