// The pull request's review comment: what the code review found and what was done with it, read from the committed
// ledger at the head against the base's, as Markdown tables. `wf review comment` prints it, and with --post the
// review workflow's comment job posts it once and edits it on each push. No model writes it: every cell is the
// ledger's own words, made plain, so nothing in it links out, mentions, or renders as HTML.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { gitProgram, spawnProgram } from "../../../shared/shell.mjs";

/** The comment's first line, by which the job finds its own comment to edit. */
export const COMMENT_MARK = "<!-- wf:review-comment -->";

const OPEN = new Set(["proposed", "accepted", "deferred"]);
const FIXED = new Set(["fixed", "verified"]);
const DECIDED = new Set(["rejected", "accepted-risk", "accepted-cost"]);
// Closed as done with, and not kept by "drop", or pruned by age with "archive".
const GONE = new Set(["verified", "superseded"]);
// A table shows this many rows, then says how many more; GitHub keeps a comment up to 65,536 characters.
const SHOWN = 50;
const MOST = 60000;
const PERIOD_FILE = /^\d{4}-(?:W\d{2}|\d{2})\.md$/;

/** A table row's cells, an escaped pipe kept inside its cell. */
const cellsOf = (line) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((each) => each.trim());

/** Each finding's summary row in a text: Map of ID to { severity, status, title, link }. */
export function summaryRows(text) {
  const rows = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const found = line.match(/^\| \[([A-Z][A-Z0-9]*-\d+)\]\(([^)]*)\) \|/);
    if (!found) continue;
    const [, severity = "", status = "", title = ""] = cellsOf(line);
    rows.set(found[1], { severity, status, title, link: found[2] });
  }
  return rows;
}

/** Every finding's detail fields in a text, in one pass: Map of ID to { Field: value }, from each `### <ID>` table. */
export function allDetails(text) {
  const found = new Map();
  let fields = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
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

/** A finding's detail fields, { Field: value }, from its `### <ID>` table in a text, or {}. */
export const detailsOf = (text, id) => allDetails(text).get(id) ?? {};

/** The ledger's state line that starts with `name:`, or "". */
const stateLine = (text, name) => String(text ?? "").match(new RegExp(`^${name}: (.*)$`, "m"))?.[1] ?? "";

/** How many light runs wait for a deep run: the rows of the Light runs table. */
const lightRuns = (text) => {
  const part = String(text ?? "").split(/^## /m).find((each) => each.startsWith("Light runs")) ?? "";
  return part.split("\n").filter((line) => /^\| /.test(line) && !/^\| (Range|-+) \|/.test(line)).length;
};

/**
 * A cell as GitHub shows it, saying only what the ledger says: one line, cut to `max`, no tag, link, image,
 * mention, issue reference, or code span, no bare address GitHub would link, and every pipe inside its cell.
 * A commit's hash still links to the commit, in this repository.
 */
export const plain = (text, max = 160) => {
  const flat = String(text ?? "")
    .replace(/\s+/g, " ")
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

/** A table of `rows`, each a list of cells, under `heading` with its count, cut at SHOWN rows; "None." when empty. */
function table(heading, columns, rows) {
  const head = `### ${heading} (${rows.length})\n\n`;
  if (!rows.length) return `${head}None.\n`;
  const shown = rows.slice(0, SHOWN).map((cells) => `| ${cells.join(" | ")} |`);
  const more = rows.length > SHOWN ? `\nAnd ${rows.length - SHOWN} more, in the ledger.\n` : "";
  return `${head}| ${columns.join(" | ")} |\n| ${columns.map(() => "---").join(" | ")} |\n${shown.join("\n")}\n${more}`;
}

/**
 * The comment's Markdown, from the ledger's files as `read` gives them at the head and `readBase` at the base
 * ("" for a file not there): the last run, then the findings fixed and closed by a decision since the base,
 * those dropped, and those still open, the new ones marked. A finding's details are read from the ledger, or
 * from a closed details file named as the kit names them, inside the details folder, never from a path the
 * summary's link makes up.
 */
export function reviewComment(config, read, readBase) {
  const { ledger: ledgerPath, ledgerClosed, ledgerClosedDetails } = config.logs;
  const ledger = read(ledgerPath);
  const head = new Map([...summaryRows(ledger), ...summaryRows(read(ledgerClosed))]);
  const base = new Map([...summaryRows(readBase(ledgerPath)), ...summaryRows(readBase(ledgerClosed))]);
  // Each file is read and parsed once, however many of its findings are shown.
  const parsed = new Map();
  const detailsIn = (file) => {
    if (!parsed.has(file)) parsed.set(file, allDetails(file === ledgerPath ? ledger : read(file)));
    return parsed.get(file);
  };
  const details = (id, row) => {
    if (row.link.startsWith("#")) return detailsIn(ledgerPath).get(id) ?? {};
    const name = path.posix.basename(row.link.split("#")[0]);
    return PERIOD_FILE.test(name) ? (detailsIn(`${ledgerClosedDetails}/${name}`).get(id) ?? {}) : {};
  };
  const all = [...head].map(([id, row]) => ({ id, ...row, was: base.get(id)?.status ?? null }));
  const byId = (a, b) => a.id.localeCompare(b.id, "en", { numeric: true });
  const fixed = all.filter((each) => FIXED.has(each.status) && !FIXED.has(each.was)).sort(byId);
  const decided = all.filter((each) => DECIDED.has(each.status) && each.was !== each.status).sort(byId);
  const open = all.filter((each) => OPEN.has(each.status)).sort(byId);
  const ids = (list) => list.map((each) => each.id ?? each).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const superseded = ids(all.filter((each) => each.status === "superseded" && each.was !== "superseded"));
  // Gone since the base: verified or superseded in this pull request and not kept. One already gone at the base was pruned by age, not by this work.
  const dropped = ids([...base].filter(([id, row]) => !head.has(id) && !GONE.has(row.status) && !DECIDED.has(row.status)).map(([id]) => id));
  const list = (names) => `${names.slice(0, SHOWN * 2).join(", ")}${names.length > SHOWN * 2 ? `, and ${names.length - SHOWN * 2} more` : ""}`;
  const fieldOf = (each, name) => plain(details(each.id, each)[name] ?? "");
  // Only the rows a table shows have their details read; the count is the whole list's.
  const shown = (list, cells) => [...list.slice(0, SHOWN).map(cells), ...list.slice(SHOWN).map(() => null)];
  const state = (name) => plain(stateLine(ledger, name), 200) || "not recorded";
  const parts = [
    COMMENT_MARK,
    "## Code review",
    "",
    `The review's record at this head, from the ledger, against the base: what was fixed, decided, and is still open. It is edited on each push.`,
    "",
    `- **Last run:** ${state("Last run")}`,
    `- **Last reviewed:** ${state("Last reviewed")}`,
    `- **Deep reviewed:** ${state("Deep reviewed")}`,
    `- **Deferred:** ${state("Deferred")}`,
    `- **Light runs waiting for a deep run:** ${lightRuns(ledger)}`,
    "",
    table("Fixed in this pull request", ["ID", "Severity", "Status", "Title", "Fixed in", "What was done"], shown(fixed, (each) => [each.id, plain(each.severity, 20), each.status, plain(each.title), fieldOf(each, "Fixed in"), fieldOf(each, "Note")])),
    superseded.length ? `Superseded in this pull request, each replaced by another finding: ${list(superseded)}.\n` : null,
    dropped.length ? `Verified or superseded in this pull request, and not kept${config.logs.ledgerKeep === "archive" ? "" : ', as `logs.ledgerKeep` is "drop"'}: ${list(dropped)}.\n` : null,
    table("Closed by a decision in this pull request", ["ID", "Severity", "Status", "Title", "Decision"], shown(decided, (each) => [each.id, plain(each.severity, 20), each.status, plain(each.title), fieldOf(each, "Decision")])),
    table("Open", ["ID", "Severity", "Status", "Title", "Decision"], shown(open, (each) => [each.was === null ? `${each.id} (new)` : each.id, plain(each.severity, 20), each.status, plain(each.title), fieldOf(each, "Decision")])),
    `${open.length} open, ${all.filter((each) => each.status === "fixed").length} fixed and waiting for the next run, ${all.filter((each) => DECIDED.has(each.status)).length} closed by a decision.`,
  ];
  const body = `${parts.filter((part) => part !== null).join("\n")}\n`;
  return body.length > MOST ? `${body.slice(0, MOST)}\n\nCut at ${MOST} characters; the ledger holds the rest.\n` : body;
}

/** A file's text at a commit, through git, or "" when it is not there. */
const atCommit = (root, commit) => (file) => {
  const shown = spawnSync(gitProgram(), ["show", `${commit}:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return shown.status === 0 ? shown.stdout : "";
};

/** A file's text in the working tree, inside `root` once every link is followed, or "". */
const inTree = (root) => (file) => {
  const full = path.resolve(root, file);
  if (!existsSync(full)) return "";
  const real = realpathSync(full);
  return real.startsWith(realpathSync(root) + path.sep) ? readFileSync(real, "utf8") : "";
};

/**
 * Post the comment on pull request `pr` of `repo`, or edit the one the job posted before: the Actions bot's
 * comment that starts with the mark. Resolves to what was done: "posted", "edited", or "unchanged"; throws on gh's error.
 */
export function postComment(gh, repo, pr, body) {
  const listed = gh(["api", "--paginate", `repos/${repo}/issues/${pr}/comments`, "--jq", `.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("${COMMENT_MARK}"))) | {id, body}`]);
  if (listed.status !== 0) throw new Error(`gh could not list the pull request's comments: ${String(listed.stderr || listed.error?.message || "").trim()}`);
  const ours = String(listed.stdout ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line))[0];
  if (ours && ours.body === body) return "unchanged";
  const call = ours ? ["api", "-X", "PATCH", `repos/${repo}/issues/comments/${ours.id}`, "--input", "-"] : ["api", "-X", "POST", `repos/${repo}/issues/${pr}/comments`, "--input", "-"];
  const done = gh(call, JSON.stringify({ body }));
  if (done.status !== 0) throw new Error(`gh could not ${ours ? "edit" : "post"} the comment: ${String(done.stderr || done.error?.message || "").trim()}`);
  return ours ? "edited" : "posted";
}

/**
 * `wf review comment --base <commit> [--post --pr <number>]`: print the comment, or post it on the pull request
 * in GITHUB_REPOSITORY with gh. The ledger's paths are the base's config's, as the check reads them.
 */
export function runReviewComment(root, config, { base, post = false, pr = null }, { env = process.env, log = console.log, gh = (args, input) => spawnProgram("gh", args, { cwd: root, encoding: "utf8", input, timeout: 60000, maxBuffer: 16 * 1024 * 1024 }) } = {}) {
  const body = reviewComment(config, inTree(root), atCommit(root, base));
  if (!post) {
    log(body.trimEnd());
    return 0;
  }
  const repo = env.GITHUB_REPOSITORY ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    log("FAIL GITHUB_REPOSITORY names no repository, such as acme/app; the comment is posted from the review workflow.");
    return 1;
  }
  try {
    log(`${postComment(gh, repo, pr, body)} the review comment on #${pr}.`);
    return 0;
  } catch (error) {
    log(`FAIL ${error.message}`);
    return 1;
  }
}
