// The pull request's review comment: what the code review found and what was done with it, its own findings first,
// read from the committed ledger at the head against the base's, as Markdown tables. `wf review comment` prints it,
// and with --post the review workflow's comment job posts it once and edits it on each push. No model writes it: every cell is the
// ledger's own words, made plain, so nothing in it links out, mentions, or renders as HTML; the only links are
// the kit's own, to a file this head holds, at this head.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { gitProgram, spawnProgram } from "../../../shared/shell.mjs";
import { baseSettings, runReviewCheck } from "./review.mjs";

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
// The folded details of this pull request's own findings take at most this much of it.
const DETAILS = 20000;
const PERIOD_FILE = /^\d{4}-(?:W\d{2}|\d{2})\.md$/;
// The worst first; a severity the kit does not name sorts last.
const RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
// A Where cell as the ledger writes it: a path, and a line or lines, in a code span. Only these characters, so
// the kit's own code span and link around it hold.
const WHERE = /^`?([\w./@+-]{1,300}?)(?::(\d{1,7})(?:-(\d{1,7}))?)?`?$/;

/** A table row's cells, an escaped pipe kept inside its cell. */
const cellsOf = (line) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((each) => each.trim());

/** Each finding's summary row in a text: Map of ID to { severity, status, title, where, link }. */
export function summaryRows(text) {
  const rows = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const found = line.match(/^\| \[([A-Z][A-Z0-9]*-\d+)\]\(([^)]*)\) \|/);
    if (!found) continue;
    const [, severity = "", status = "", title = "", where = ""] = cellsOf(line);
    rows.set(found[1], { severity, status, title, where, link: found[2] });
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

/** A Markdown table of `rows`, each a list of cells or null for one not shown, cut at SHOWN rows. */
function rowsTable(columns, rows) {
  const shown = rows.slice(0, SHOWN).map((cells) => `| ${cells.join(" | ")} |`);
  const more = rows.length > SHOWN ? `\nAnd ${rows.length - SHOWN} more, in the ledger.\n` : "";
  return `| ${columns.join(" | ")} |\n| ${columns.map(() => "---").join(" | ")} |\n${shown.join("\n")}\n${more}`;
}

/** A table under `heading` with its count; "None." when empty. */
const table = (heading, columns, rows) => `### ${heading} (${rows.length})\n\n${rows.length ? rowsTable(columns, rows) : "None.\n"}`;

/** A path as a project names it: no leading `./`, and null for one that leads out or is not a path. */
const cleanPath = (text) => {
  const file = String(text ?? "").replace(/^(?:\.\/)+/, "");
  return file && file.split("/").every((part) => part && part !== "." && part !== "..") ? file : null;
};

/**
 * A finding's file and lines from its Where cell, { file, from, to }, when the cell is one path, and a line or
 * lines, of a path's characters only: the form the kit links, when the head holds that file. Null otherwise.
 */
export function whereOf(cell) {
  const found = String(cell ?? "").trim().match(WHERE);
  const file = found ? cleanPath(found[1]) : null;
  return file ? { file, from: found[2] ? Number(found[2]) : null, to: found[3] ? Number(found[3]) : null } : null;
}

/**
 * The file a Where cell names, read loosely, for which part a finding goes in: its first word, before a colon,
 * comma, or space, such as `Makefile` in \`Makefile:3\`, or `src/a.js` in \`src/a.js:12, 40\`. Null when it names
 * no path, such as an advisory's ID.
 */
export function fileOf(cell) {
  const word = String(cell ?? "").trim().replace(/^`/, "").match(/^[^\s:,#`|]{1,300}/)?.[0];
  return word ? cleanPath(word) : null;
}

/**
 * A finding's Where as the comment shows it: a code span, linked to the file at the head when `pr` names the
 * repository and the head, and the head holds the file; the ledger's text, made plain, when it names no file.
 */
function whereCell(cell, pr, held) {
  const at = whereOf(cell);
  if (!at) {
    // An advisory's ID, or what else names no file: a code span when it holds only the characters a path may.
    const text = String(cell ?? "").trim().replace(/^`(.*)`$/, "$1");
    return /^[\w.:@+-]{1,80}$/.test(text) ? `\`${text}\`` : plain(text, 60);
  }
  const lines = at.from ? `:${at.from}${at.to ? `-${at.to}` : ""}` : "";
  const shown = `\`${at.file}${lines}\``;
  if (!pr.repo || !/^[0-9a-f]{40}$/.test(pr.head ?? "") || !held?.has(at.file)) return shown;
  const anchor = at.from ? `#L${at.from}${at.to ? `-L${at.to}` : ""}` : "";
  return `[${shown}](https://github.com/${pr.repo}/blob/${pr.head}/${at.file.split("/").map(encodeURIComponent).join("/")}${anchor})`;
}

/** Severity order, the worst first, then by ID. */
const bySeverity = (a, b) => (RANK[a.severity.toLowerCase()] ?? 9) - (RANK[b.severity.toLowerCase()] ?? 9) || a.id.localeCompare(b.id, "en", { numeric: true });

/** "1 High, 2 Low", the worst first, or "". */
const severities = (list) => {
  const counts = new Map();
  for (const each of [...list].sort(bySeverity)) counts.set(each.severity || "no severity", (counts.get(each.severity || "no severity") ?? 0) + 1);
  return [...counts].map(([name, count]) => `${count} ${plain(name, 20)}`).join(", ");
};

const short = (commit) => (/^[0-9a-f]{7,40}$/.test(commit ?? "") ? commit.slice(0, 7) : "");

/**
 * The comment's Markdown, from the ledger's files as `read` gives them at the head and `readBase` at the base
 * ("" for a file not there). First the gate's verdict and this pull request's counts; then the findings open
 * from this pull request, raised in it in a file it changes, with their details; those it fixed, raised in it
 * apart from older ones; those closed by a decision; those raised in it outside its files; those already open
 * in files it changes; and, folded, those open elsewhere. Then the review's state.
 *
 * `pr` is what git says of the pull request: `base` and `head` commits, `changed`, the files it changes (null
 * when unknown: the findings are then split only by whether it raised them), `files`, those the head holds, for
 * the links, `repo`, and `gate`, { status: "off" | "passes" | "fails", depth, why }.
 *
 * A finding's details are read from the ledger, or from a closed details file named as the kit names them,
 * inside the details folder, never from a path the summary's link makes up.
 */
export function reviewComment(config, read, readBase, pr = {}) {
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
  const changed = pr.changed ? new Set(pr.changed) : null;
  // The files the head holds, of those the findings name: asked once, for those names alone.
  const named = [...new Set([...head.values()].map((row) => fileOf(row.where)).filter(Boolean))];
  const held = typeof pr.files === "function" ? pr.files(named) : (pr.files ?? null);
  const all = [...head].map(([id, row]) => {
    const word = fileOf(row.where);
    // A word is a file when the pull request changes it, the head holds it, or it reads as a path.
    const file = word && (changed?.has(word) || held?.has(word) || /[./]/.test(word)) ? word : null;
    // Raised: not in the base's ledger, so a run on this pull request found it. Touched: in a file it changes.
    return { id, label: plain(id, 40), ...row, was: base.get(id)?.status ?? null, raised: !base.has(id), touched: Boolean(file && changed?.has(file)), file };
  });
  const fixedNow = all.filter((each) => FIXED.has(each.status) && !FIXED.has(each.was)).sort(bySeverity);
  const decided = all.filter((each) => DECIDED.has(each.status) && each.was !== each.status).sort(bySeverity);
  const open = all.filter((each) => OPEN.has(each.status)).sort(bySeverity);
  // A finding raised here is this pull request's when it is in a file it changes, or names no file; with the
  // changed files unknown, every finding raised here is.
  const mine = open.filter((each) => each.raised && (!changed || !each.file || each.touched));
  const raisedOutside = open.filter((each) => each.raised && changed && each.file && !each.touched);
  const touched = open.filter((each) => !each.raised && each.touched);
  const elsewhere = open.filter((each) => !each.raised && !each.touched);
  const ids = (list) => list.map((each) => each.id ?? each).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).map((id) => plain(id, 40));
  const superseded = ids(all.filter((each) => each.status === "superseded" && each.was !== "superseded"));
  // Gone since the base: verified or superseded in this pull request and not kept. One already gone at the base was pruned by age, not by this work.
  const dropped = ids([...base].filter(([id, row]) => !head.has(id) && !GONE.has(row.status) && !DECIDED.has(row.status)).map(([id]) => id));
  const list = (names) => `${names.slice(0, SHOWN * 2).join(", ")}${names.length > SHOWN * 2 ? `, and ${names.length - SHOWN * 2} more` : ""}`;
  const fieldOf = (each, name, max) => plain(details(each.id, each)[name] ?? "", max);
  // Only the rows a table shows have their details read; the count is the whole list's.
  const shown = (rows, cells) => [...rows.slice(0, SHOWN).map(cells), ...rows.slice(SHOWN).map(() => null)];
  const where = (each) => whereCell(each.where, pr, held);
  const openCells = (each) => [each.label, plain(each.severity, 20), each.status, plain(each.title), where(each), fieldOf(each, "Decision")];
  const OPEN_COLUMNS = ["ID", "Severity", "Status", "Title", "Where", "Decision"];
  // What was done: the commit that fixed it and the note, the commit once when the note already names it.
  const done = (each) => {
    const commit = fieldOf(each, "Fixed in", 60);
    const note = fieldOf(each, "Note");
    return commit && !note.includes(commit) ? [commit, note].filter(Boolean).join(": ") : note || commit;
  };
  const fixedTable = (heading, rows) => table(heading, ["ID", "Severity", "Status", "Title", "Where", "What was done"], shown(rows, (each) => [each.label, plain(each.severity, 20), each.status, plain(each.title), where(each), done(each)]));
  // The details of this pull request's own open findings, so its reviewer need not open the ledger.
  // Each with its own budget, so the details never crowd out the tables after them.
  const withDetails = mine.slice(0, SHOWN).map((each) => [each, ["Evidence", "Why it matters", "Suggestion"].map((name) => [name, fieldOf(each, name, 600)]).filter(([, value]) => value)]).filter(([, fields]) => fields.length);
  const detailLines = [];
  let detailSize = 0;
  let detailCount = 0;
  for (const [each, fields] of withDetails) {
    const block = [`**${each.label}**: ${plain(each.title)}`, "", ...fields.map(([name, value]) => `- **${name}:** ${value}`), ""];
    const size = block.join("\n").length + 1;
    if (detailSize + size > DETAILS) break;
    detailLines.push(...block);
    detailSize += size;
    detailCount += 1;
  }
  const detailsLeft = withDetails.length - detailCount;
  const mineDetails = withDetails.length
    ? ["<details><summary>Details of the findings from this pull request</summary>", "", ...detailLines, ...(detailsLeft ? [`And ${detailsLeft} more, in the ledger.`, ""] : []), "</details>", ""].join("\n")
    : null;
  const gate = pr.gate;
  const verdict = !gate
    ? null
    : gate.status === "off"
      ? "**Review gate:** off, as `review.gates.pr` is at the base."
      : `**Review gate${["light", "deep"].includes(gate.depth) ? ` (${gate.depth})` : ""}: ${gate.status}.**${gate.why ? ` ${plain(gate.why.charAt(0).toUpperCase() + gate.why.slice(1), 400)}` : ""}`;
  const fixedCount = all.filter((each) => each.status === "fixed").length;
  const decidedCount = all.filter((each) => DECIDED.has(each.status)).length;
  const counts = [
    `**This pull request:** ${mine.length} open from it${mine.length ? ` (${severities(mine)})` : ""}, ${fixedNow.length} fixed, ${decided.length} closed by a decision.`,
    raisedOutside.length ? ` ${raisedOutside.length} more raised during it, outside the files it changes.` : "",
    changed ? ` Already open before it: ${touched.length} in files it changes, ${elsewhere.length} elsewhere.` : ` Already open before it: ${touched.length + elsewhere.length}; the files it changes could not be read, so these are not split.`,
  ].join("");
  const commits = short(pr.base) && short(pr.head) ? `Base \`${short(pr.base)}\` → head \`${short(pr.head)}\`, from the ledger at the head against the base's. Edited on each push.` : "From the ledger at the head against the base's. Edited on each push.";
  const state = (name) => plain(stateLine(ledger, name), 200) || "not recorded";
  const folded = (heading, columns, rows) => (rows.length ? `<details><summary>${heading} (${rows.length})</summary>\n\n${rowsTable(columns, rows)}\n</details>\n` : null);
  const top = [COMMENT_MARK, "## Code review", "", ...(verdict ? [verdict, ""] : []), counts, "", commits, ""].join("\n");
  const tail = [
    "### Review state",
    "",
    `- **Last review run:** ${state("Last run")}`,
    `- **Last reviewed commit:** ${state("Last reviewed")}`,
    `- **Last deep review:** ${state("Deep reviewed")}`,
    `- **Review deferred at a chunk end:** ${state("Deferred")}`,
    `- **Light reviews since the last deep one:** ${lightRuns(ledger)}`,
    "",
    `In the whole ledger: ${open.length} open, ${fixedCount} fixed and waiting for the next run, ${decidedCount} closed by a decision.`,
  ].join("\n");
  // The parts, this pull request's own first. Each goes in whole or not at all, so a cut never leaves a table or
  // a fold open, and those that would pass GitHub's limit are named instead.
  const sections = [
    ["Open, from this pull request", table("Open, from this pull request", OPEN_COLUMNS, shown(mine, openCells))],
    ["the details", mineDetails],
    ["Raised and fixed", fixedNow.some((each) => each.raised) ? fixedTable("Raised and fixed in this pull request", fixedNow.filter((each) => each.raised)) : null],
    ["Older findings fixed", fixedNow.some((each) => !each.raised) ? fixedTable("Older findings fixed in this pull request", fixedNow.filter((each) => !each.raised)) : null],
    ["Superseded", superseded.length ? `Superseded in this pull request, each replaced by another finding: ${list(superseded)}.\n` : null],
    ["Not kept", dropped.length ? `Verified or superseded in this pull request, and not kept${config.logs.ledgerKeep === "archive" ? "" : ', as \`logs.ledgerKeep\` is "drop"'}: ${list(dropped)}.\n` : null],
    ["Closed by a decision", decided.length ? table("Closed by a decision in this pull request", ["ID", "Severity", "Status", "Title", "Where", "Decision"], shown(decided, (each) => [each.label, plain(each.severity, 20), each.status, plain(each.title), where(each), fieldOf(each, "Decision")])) : null],
    ["Raised outside its files", raisedOutside.length ? table("Open, raised during this pull request outside the files it changes", OPEN_COLUMNS, shown(raisedOutside, openCells)) : null],
    ["Already open in its files", touched.length ? table("Already open, in files this pull request changes", OPEN_COLUMNS, shown(touched, openCells)) : null],
    ["Already open elsewhere", folded(changed ? "Already open elsewhere" : "Already open before this pull request", OPEN_COLUMNS, shown(elsewhere, openCells))],
  ].filter(([, text]) => text !== null);
  const kept = [];
  const left = [];
  let size = top.length + tail.length + 400;
  for (const [name, text] of sections) {
    if (!left.length && size + text.length + 1 <= MOST) {
      kept.push(text);
      size += text.length + 1;
    } else left.push(name);
  }
  const cut = left.length ? `Left out, to stay within GitHub's size for a comment: ${left.join(", ")}. The ledger holds them.\n` : null;
  return `${[top, ...kept, cut, tail].filter((part) => part !== null).join("\n")}\n`;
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

// A git call the comment makes ends in a minute, as a failure, never a job that waits on it.
const GIT = { encoding: "utf8", timeout: 60000, maxBuffer: 64 * 1024 * 1024 };

/** The paths git lists with -z in `root`, or null when git fails. */
const namesIn = (root, args) => {
  const run = spawnSync(gitProgram(), args, { cwd: root, ...GIT });
  return run.status === 0 ? run.stdout.split("\0").filter(Boolean) : null;
};

/**
 * Of `files`, the set the head holds, from one `git cat-file --batch-check`: those named alone, never the whole
 * tree. Empty when git fails, so nothing is linked.
 */
export const heldAtHead = (root) => (files) => {
  if (!files.length) return new Set();
  const run = spawnSync(gitProgram(), ["cat-file", "--batch-check=%(objecttype)"], { cwd: root, ...GIT, input: files.map((file) => `HEAD:${file}`).join("\n") + "\n" });
  if (run.status !== 0) return new Set();
  const types = run.stdout.split("\n");
  return new Set(files.filter((_, i) => types[i] === "blob"));
};

/**
 * What the comment says of the pull request beyond the ledger, as `reviewComment` takes it: the head, the files
 * it changes since its merge base with `base`, a check of which files the head holds, for the links, and the
 * gate's verdict, as `wf review check --base` gives it.
 */
export function pullRequest(root, config, base, repo) {
  const run = spawnSync(gitProgram(), ["rev-parse", "HEAD"], { cwd: root, ...GIT });
  const head = run.status === 0 ? run.stdout.trim() : null;
  const changed = namesIn(root, ["diff", "-z", "--no-renames", "--name-only", `${base}...HEAD`]);
  const said = [];
  const code = runReviewCheck(root, config, (line) => said.push(String(line)), { base });
  const depth = baseSettings(root, base)?.review.gates?.pr ?? "off";
  const why = said.join(" ").replace(/^(?:ok|FAIL)\s+/, "");
  const status = code !== 0 ? "fails" : depth === "off" ? "off" : "passes";
  return { base, head, changed, files: heldAtHead(root), repo, gate: { status, depth, why } };
}

/**
 * `wf review comment --base <commit> [--post --pr <number>]`: print the comment, or post it on the pull request
 * in GITHUB_REPOSITORY with gh. The ledger's paths are the base's config's, as the check reads them.
 */
export function runReviewComment(root, config, { base, post = false, pr = null }, { env = process.env, log = console.log, gh = (args, input) => spawnProgram("gh", args, { cwd: root, encoding: "utf8", input, timeout: 60000, maxBuffer: 16 * 1024 * 1024 }) } = {}) {
  const repo = env.GITHUB_REPOSITORY ?? "";
  if (post && !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    log("FAIL GITHUB_REPOSITORY names no repository, such as acme/app; the comment is posted from the review workflow.");
    return 1;
  }
  const body = reviewComment(config, inTree(root), atCommit(root, base), pullRequest(root, config, base, /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : null));
  if (!post) {
    log(body.trimEnd());
    return 0;
  }
  try {
    log(`${postComment(gh, repo, pr, body)} the review comment on #${pr}.`);
    return 0;
  } catch (error) {
    log(`FAIL ${error.message}`);
    return 1;
  }
}
