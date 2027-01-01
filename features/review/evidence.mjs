// Review's part of a chunk's evidence page: the code reviews of its pull requests, and what became of each finding. A
// ledger file says its branch and not its chunk, and `wf ledger prune` folds the older ones together, so a merged one is
// read as the pull request's own commit added it, and each finding's status is what the ledger says of it now.

import { listed, plain, table } from "../../shared/markdown.mjs";
import { plural } from "../../shared/words.mjs";
import { bySeverity } from "./lib/comment.mjs";
import { deferral, findingsOf, OPEN_STATUSES, stateLine, summaryRows, wholeState } from "./lib/ledger.mjs";
import { reviewCoversHead } from "./lib/gate.mjs";
import { closedFile, isWeekFile, ledgerFiles, ownFiles } from "./lib/ledgerfiles.mjs";

/** The ledger files the commits touched: { added: [{ path, text }], shared, unread }, `shared` when any wrote in a file it did not add, `unread` how many wrote in none. */
function merged({ config, git, commits }) {
  const { ledger, ledgerClosed, ledgerReviews } = config.logs;
  if (!commits.length) return { added: [], shared: false, unread: 0 };
  const added = [];
  const wrote = new Set();
  let shared = false;
  const out = git(["log", "--no-walk", "-m", "--first-parent", "--no-renames", "--name-status", "--format=%x1e%H", "--end-of-options", ...commits.map((commit) => commit.hash), "--", ledger, ledgerClosed, ledgerReviews]);
  for (const record of out.split("\x1e").slice(1)) {
    const [hash, ...lines] = record.trim().split("\n");
    for (const line of lines.filter(Boolean)) {
      const [status, path] = line.split("\t");
      wrote.add(hash);
      if (status === "A" && path.startsWith(`${ledgerReviews}/`) && !isWeekFile(config, path)) added.push({ path, text: git(["show", `${hash}:${path}`]) });
      else if (status === "M" || status === "A") shared = true;
    }
  }
  // One of docs alone needs no review, so how many have none is said, and never asked for.
  return { added, shared, unread: commits.filter((commit) => !commit.followUp && !wrote.has(commit.hash)).length };
}

/** The day a ledger file's last deferral was, or "". */
const deferredOn = (text) => (deferral(text).count ? stateLine(text, "Deferred").match(/\b\d{4}-\d\d-\d\d\b/)?.[0] ?? "" : "");

/** What became of a finding, in words, from its status now: one the ledger has no more was settled and pruned. */
const NOW = { proposed: "waits for the reviewer's word", accepted: "accepted, not fixed yet", deferred: "put off", fixed: "fixed, waits for the next review" };

const FINDING = ["Finding", "Severity", "What", "Now"];
const cellsFor = (row) => [plain(row.id, 40), plain(row.severity, 40), plain(row.title, 300), row.gone ? "settled, and pruned from the ledger" : NOW[row.status] ?? plain(row.status, 40)];

/** Where findings stand, by their status now: those still to settle, `owed`, and how many are put off, `later`, and `settled`. */
function standing(found) {
  const open = found.filter((row) => !row.gone && OPEN_STATUSES.has(row.status));
  const owed = open.filter((row) => row.status !== "deferred");
  return { owed, later: open.length - owed.length, settled: found.length - open.length };
}

/** How many findings of each severity there were, the worst first, and where they stand. */
function countTable(found) {
  const groups = new Map();
  for (const row of [...found].sort(bySeverity)) {
    const name = row.severity.trim().toLowerCase();
    groups.set(name, [...(groups.get(name) ?? []), row]);
  }
  const rows = [...groups].map(([name, list]) => {
    const { owed, later, settled } = standing(list);
    return [plain(name ? `${name[0].toUpperCase()}${name.slice(1)}` : "Not said", 40), ...[list.length, settled, owed.length, later].map(String)];
  });
  return table(["Severity", "Found", "Settled", "Still open", "Put off"], rows);
}

/** Review's part, as { title, said, todo, body, brief, also }: `brief` the reviews, the count by severity, and the findings still to settle, for a page that does not list every finding. */
export function evidence(ctx) {
  const { root, config, mine, commits, closed } = ctx;
  // A chunk built before pull requests said their chunk has only its follow-ups here, so its own review is not known.
  const built = commits.some((commit) => !commit.followUp);
  const { added, shared, unread } = merged(ctx);
  const files = ledgerFiles(root, config);
  const own = mine ? files.filter((file) => ownFiles(root, config)(file.path)) : [];
  const runs = [...own, ...added.filter((file) => !own.some((each) => each.path === file.path))];
  const title = "Code review";
  if (!runs.length) {
    const said = shared ? "Reviewed in the shared ledger, where a finding does not say its chunk." : mine ? "None on this branch yet." : built ? "None is recorded in its pull requests." : closed ? "Not known: no merged pull request says it built it." : "None yet.";
    return { title, said, also: [said], todo: !shared && (mine || built) ? ["Review its code: no review is recorded for it"] : [], body: [said] };
  }
  const now = new Map(findingsOf(files, closedFile(root, config)).map((row) => [row.id, row]));
  const found = [...new Map(runs.flatMap((file) => [...summaryRows(file.text)])).entries()].map(([id, was]) => ({ id, ...was, ...now.get(id), gone: !now.has(id) }));
  const { owed, later, settled } = standing(found);
  const putOff = runs.reduce((sum, file) => sum + deferral(file.text).count, 0);
  const ran = runs.filter((file) => stateLine(file.text, "Last run") || stateLine(file.text, "Last reviewed"));
  // A run on any branch since covers a deferral.
  const lastRun = wholeState(files).last?.at.slice(0, 10) ?? "";
  const waits = ran.length ? runs.map((file) => deferredOn(file.text)).filter((day) => day && day >= lastRun).sort() : [];
  // An earlier pull request's review is none of this branch's, which wf done asks of the same gate.
  const bare = mine && ctx.ahead && !own.length && !reviewCoversHead(root, config).covers;
  const unknown = [!built && !mine ? "Only its follow-ups are known, not its build." : "", unread ? `${plural(unread, "pull request")} of it ${unread === 1 ? "has" : "have"} no review recorded.` : ""].filter(Boolean);
  const more = [bare ? "None on this branch yet." : "", ...unknown, waits.length ? `One was put off on ${waits.at(-1)}, and none has run since.` : ""].filter(Boolean).map((each) => ` ${each}`).join("");
  const ranOn = runs.map((file) => `- ${ctx.tracked.includes(file.path) ? ctx.link(file.path) : plain(file.path, 200)}: ${plain(stateLine(file.text, "Last run") || stateLine(file.text, "Last reviewed") || `Deferred: ${stateLine(file.text, "Deferred")}`, 300)}`);
  const counts = [`${plural(found.length, "finding")}`, settled ? `${settled} settled` : "", owed.length ? `${owed.length} still open` : "", later ? `${later} put off` : ""].filter(Boolean).join(", ");
  return {
    title,
    also: [...(later ? [`${plural(later, "finding")} put off.`] : []), ...unknown],
    said: `${ran.length ? `Reviewed on ${plural(ran.length, "branch", "branches")}: ${counts}.` : `Put off ${plural(putOff, "time")}, and not reviewed yet.`}${more}`,
    todo: [...(ran.length ? [] : ["Review its code: every review of it was put off"]), ...(bare ? ["Review this branch's code: no review is recorded for it"] : []), ...(waits.length ? [`Run the code review put off on ${waits.at(-1)}`] : []), ...(owed.length ? [`Settle ${plural(owed.length, "open finding")}: ${listed(owed.map((row) => row.id))}`] : [])],
    body: [...ranOn, ...(found.length ? ["", ...table(FINDING, found.map(cellsFor))] : [])],
    brief: [
      ...ranOn,
      ...(found.length ? ["", ...countTable(found)] : []),
      ...(owed.length ? ["", "Still to settle:", "", ...table(FINDING, [...owed].sort(bySeverity).map(cellsFor))] : []),
      ...(found.length > owed.length ? ["", `To list every finding here: \`npx wf config set tracks.evidence.full '${JSON.stringify([...ctx.config.tracks.evidence.full, "review"])}' --write\`.`] : []),
    ],
  };
}
