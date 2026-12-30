// `wf ledger`: runs ledger.py on the config's ledger files, giving it the file of the branch at work, and moves a
// ledger still in its older layout with ledger_migrate.py; doctor asks here whether one waits for that move.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { takeIds, want } from "../../docs/lib/ids/reserve.mjs";
import { localToday } from "../../../shared/dates.mjs";
import { realWithin } from "../../../shared/files.mjs";
import { readJsonFile } from "../../../shared/json.mjs";
import { KIT_ROOT } from "../../../shared/kit.mjs";
import { gitRun } from "../../../shared/process.mjs";
import { gitProgram, python as pythonCommand } from "../../../shared/shell.mjs";
import { ledgerFiles, ownFile } from "./ledgerfiles.mjs";
import { foldPlan, stillOwn } from "./ledgerfold.mjs";
import { ownLedger } from "./ledgerown.mjs";
import { FILED_AFTER, SUMMARY_FILE, summaryHead, writeSummary } from "./summary.mjs";

export const SCRIPTS = path.join(KIT_ROOT, "features", "review", "scripts");

/** Where the ledger lived before v1.3.0 moved it into its own folder. */
export const OLD_LEDGER = { ledger: "docs/log/review-findings.md", closed: "docs/log/review-findings-closed.md" };

/**
 * The ledger files `wf ledger migrate` would move, or null when there is
 * nothing to move: a closed file that still holds the details, or, with no
 * ledger at the config's path, the two files where they were before v1.3.0.
 */
export function ledgerToMove(root, config) {
  const { ledger: file, ledgerClosed: closed } = config.logs;
  const at = (p) => path.join(root, p);
  if (existsSync(at(closed)) && /^## Details$/m.test(readFileSync(at(closed), "utf8"))) return { ledger: file, closed };
  if (!existsSync(at(file)) && existsSync(at(OLD_LEDGER.ledger)) && existsSync(at(OLD_LEDGER.closed))) return { ...OLD_LEDGER };
  return null;
}

/**
 * What doctor and `wf ledger` say while the ledger waits for `wf ledger migrate`, or "": the move above, or, since
 * v2.36.0, a shared file that still has its summary tables, whose neighbouring rows two branches would conflict over.
 */
export function ledgerMoveLine(root, config) {
  const move = ledgerToMove(root, config);
  if (move) return `the closed findings' details are still in ${move.closed}; run npx wf ledger migrate to move the ledger into ${path.posix.dirname(config.logs.ledgerClosed)}/`;
  return hasTables(root, config) ? `${config.logs.ledger} still has its summary tables, from before v2.36.0; run npx wf ledger migrate, which leaves each finding's section, so two pull requests do not conflict` : "";
}

/** Whether the shared ledger has the tables it had before v2.36.0. */
const hasTables = (root, config) => ledgerFiles(root, config).some((file) => file.path === config.logs.ledger && /^## Summary$/m.test(file.text));

/**
 * Why the branch's own file at `own` may not be written, or "": a folder that leads out of the project, or, where git
 * ignores the shared ledger, as a public repository can, since open findings are its weaknesses, a file git would take.
 */
function ownProblem(root, config, own) {
  const { ledger: file, ledgerReviews: reviews } = config.logs;
  if (realWithin(root, path.join(root, own), { below: true, missing: true }) === null) return `logs.ledgerReviews, ${reviews}, leads out of the project, so nothing is written there`;
  const ignored = (each) => gitRun(root, ["check-ignore", "-q", "--", each]).status === 0;
  return ignored(file) && !ignored(own) ? `git ignores ${file}, so this project keeps its findings out of git, but it would take ${own}: add ${reviews}/ to .gitignore, then run this again` : "";
}

/**
 * Run ledger.py on the config's ledger files with the given arguments, then build the summary page again; `summary`
 * builds and prints it, `own` moves what the branch wrote in the shared ledger into its own file, and `migrate`, once,
 * moves an older layout. Returns the exit code.
 */
export function ledger(root, config, args) {
  const { ledger: file, ledgerClosed: closed, ledgerClosedDetails: details, ledgerReviews: reviews, ledgerClosedPeriod: period, ledgerKeep: keep, ledgerKeepFor: keepFor } = config.logs;
  const places = ["--ledger", file, "--closed", closed, "--details", details, "--period", period];
  const [py, pyArgs] = pythonCommand();
  const python = (script, rest, input) => spawnSync(py, [...pyArgs, "-I", path.join(SCRIPTS, script), ...rest], { cwd: root, stdio: [input === undefined ? "inherit" : "pipe", "inherit", "inherit"], input, env: { ...process.env, WF_GIT: gitProgram() } }).status ?? 1;
  const move = ledgerToMove(root, config);
  if (args[0] === "migrate") {
    if (!move && !hasTables(root, config)) {
      console.log(`Nothing to move: the ledger is at ${file} and the closed details in ${details}/.`);
      return 0;
    }
    const code = move ? python("ledger_migrate.py", ["--from-ledger", move.ledger, "--from-closed", move.closed, ...places, ...args.slice(1)]) : 0;
    const done = code || python("ledger.py", [...places, "migrate"]);
    if (done === 0) {
      writeSummary(root, config);
      console.log("Next: npx wf docs sync, which updates the docs index and the config schema, then commit the move.");
    }
    return done;
  }
  // In a merge the shared file can be the branch's old one still: own takes the base's, so it does not wait for a move.
  const waits = args[0] === "summary" || args[0] === "own" ? "" : ledgerMoveLine(root, config);
  if (waits) {
    console.error(`The review ledger is in an older layout: ${waits}.`);
    return 1;
  }
  if (args[0] === "summary") {
    const page = writeSummary(root, config);
    console.log(page ? `${summaryHead(page)}\n\nEvery finding is in ${SUMMARY_FILE}.` : `${file} is not here, so there is no ledger to sum up.`);
    return page ? 0 : 1;
  }
  const own = ownFile(root, config, localToday());
  const problem = args[0] === "check" ? "" : ownProblem(root, config, own.path);
  if (problem) {
    console.error(`${problem}.`);
    return 1;
  }
  const all = [...places, "--reviews", reviews, "--own", own.path, "--branch", own.branch, "--keep", keep, "--keep-for", keepFor];
  const firsts = args[0] === "add" && args.length === 2 ? firstIds(root, config, args[1]).flatMap((id) => ["--first", id]) : [];
  const code =
    args[0] === "own" && args.length === 1
      ? ownLedger(root, config, (input) => python("ledger.py", [...all, "own"], input))
      : args[0] === "prune"
        ? pruneLedger(root, config, args, (rest, input) => python("ledger.py", [...all, ...rest], input))
        : python("ledger.py", [...all, ...args, ...firsts]);
  if (args[0] !== "check") writeSummary(root, config);
  return code;
}

/** `wf ledger prune [--after <days>]`, by `run`: what closed is filed, then the pull request files as old are folded, one a week. */
function pruneLedger(root, config, args, run) {
  // The last one given, as ledger.py reads it, in either form.
  const given = args.flatMap((arg, i) => (arg === "--after" ? [args[i + 1]] : arg.startsWith("--after=") ? [arg.slice("--after=".length)] : [])).at(-1);
  const after = given === undefined ? FILED_AFTER : /^\d{1,5}$/.test(given) ? Number(given) : null;
  // ledger.py says what is wrong with any other number, and with any other argument.
  if (after === null) return run(args);
  const { weeks, left } = foldPlan(ledgerFiles(root, config), config, { today: localToday(), after, own: stillOwn(root, config) });
  const code = run([...args, ...(given === undefined ? ["--after", String(after)] : []), "--fold"], JSON.stringify(weeks));
  if (code === 0) for (const { path: file, strange } of left) console.log(`Left ${file} as it is, not folded: ${strange === "a heading is missing" ? strange : `"${strange.trim().slice(0, 60)}" is in no finding, and would be lost`}.`);
  return code;
}

/**
 * The first ID reserved for each prefix in a findings file, as many as it has findings, so no other branch takes them.
 * None for a file ledger.py will refuse: it says what is wrong. ledger.py starts past its own last one whatever this gives.
 */
function firstIds(root, config, file) {
  let findings;
  try {
    findings = readJsonFile(path.resolve(root, file));
  } catch {
    return [];
  }
  if (!Array.isArray(findings) || findings.some((each) => !/^[A-Z][A-Z0-9]*$/.test(String(each?.prefix)))) return [];
  const count = new Map();
  for (const { prefix } of findings) count.set(prefix, (count.get(prefix) ?? 0) + 1);
  if (!count.size) return [];
  return takeIds(root, config, [...count].map(([prefix, n]) => want("finding", prefix, { count: n, next: 1 }))).map((ids) => ids[0]);
}
