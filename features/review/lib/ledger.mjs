// Reads the review ledger's Markdown, as ledger.py writes it: its state lines, its Light runs table, each finding's
// summary row, and each finding's detail table. The gates, the choice page, and the review comment read it here
// alone, so they read one format; nothing here writes it.

/** The statuses of a finding still open, as ledger.py's OPEN; a fixed one waits for review, and is not open. */
export const OPEN_STATUSES = new Set(["proposed", "accepted", "deferred"]);

/** A commit as the state lines name it: a short or full hash, as a word of its own. */
const COMMIT = "([0-9a-f]{7,40})\\b";

/** The text of a ledger, or "" for none. */
const textOf = (text) => String(text ?? "");

/** A table row's cells, an escaped pipe kept inside its cell. */
export const cellsOf = (line) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((each) => each.trim());

/** The ledger's state line that starts with `name:`, such as "Last run", or "". */
export const stateLine = (text, name) => textOf(text).match(new RegExp(`^${name}: (.*)$`, "m"))?.[1] ?? "";

/** The commit a state line names, "Last reviewed" or "Deep reviewed", or null when it names none. */
export const stateCommit = (text, name) => textOf(text).match(new RegExp(`^${name}: ${COMMIT}`, "m"))?.[1] ?? null;

/** The Deferred line: how many times the review was deferred, and the commit it was last deferred at, or null. */
export function deferral(text) {
  const line = stateLine(text, "Deferred");
  return { count: Number(line.match(/^(\d+) times?/)?.[1] ?? 0), at: line.match(new RegExp(`last at ${COMMIT}`))?.[1] ?? null };
}

/** How many light runs wait for a deep run: the rows of the Light runs table, not its head. */
export function lightRunCount(text) {
  const part = textOf(text).split(/^## Light runs[ \t]*$/m)[1]?.split(/^#/m)[0] ?? "";
  return part.split("\n").filter((line) => /^\|/.test(line.trim()) && !/^\|\s*(?:Range|:?-+:?)\s*\|/.test(line.trim())).length;
}

/** Each finding's summary row in a text: Map of ID to { severity, status, title, where, link }, in the text's order. */
export function summaryRows(text) {
  const rows = new Map();
  for (const line of textOf(text).split(/\r?\n/)) {
    const found = line.match(/^\| \[([A-Z][A-Z0-9]*-\d+)\]\(([^)]*)\) \|/);
    if (!found) continue;
    const [, severity = "", status = "", title = "", where = ""] = cellsOf(line);
    rows.set(found[1], { severity, status, title, where, link: found[2] });
  }
  return rows;
}

/** The open findings' summary rows in a ledger, each { id, severity, status, title, where, link }, in its order. */
export const openFindings = (text) => [...summaryRows(text)].filter(([, row]) => OPEN_STATUSES.has(row.status)).map(([id, row]) => ({ id, ...row }));

/** Every finding's detail fields in a text, in one pass: Map of ID to { Field: value }, from each `### <ID>` table. */
export function allDetails(text) {
  const found = new Map();
  let fields = null;
  for (const line of textOf(text).split(/\r?\n/)) {
    const head = line.match(/^### ([A-Z][A-Z0-9]*-\d+)$/);
    if (head || /^#{2,3} /.test(line)) {
      fields = head && !found.has(head[1]) ? {} : null;
      if (fields) found.set(head[1], fields);
      continue;
    }
    const [name, value] = fields && /^\| /.test(line) ? cellsOf(line) : [];
    if (name && name !== "Field" && !/^-+$/.test(name)) fields[name] = value ?? "";
  }
  return found;
}
