// `wf ledger`: runs ledger.py on the config's ledger files, and moves a ledger still in its older layout with
// ledger_migrate.py; doctor asks here whether one waits for that move.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { KIT_ROOT } from "../../../shared/kit.mjs";
import { gitProgram, python as pythonCommand } from "../../../shared/shell.mjs";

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

/** What doctor and `wf ledger` say while the ledger waits for its move, or "". */
export const ledgerMoveLine = (move, config) => (move ? `the closed findings' details are still in ${move.closed}; run npx wf ledger migrate to move the ledger into ${path.posix.dirname(config.logs.ledgerClosed)}/` : "");

/**
 * Run ledger.py on the config's ledger files with the given arguments, or
 * `migrate` once to move an older layout; returns the exit code.
 */
export function ledger(root, config, args) {
  const { ledger: file, ledgerClosed: closed, ledgerClosedDetails: details, ledgerClosedPeriod: period, ledgerKeep: keep, ledgerKeepFor: keepFor } = config.logs;
  const places = ["--ledger", file, "--closed", closed, "--details", details, "--period", period];
  const [py, pyArgs] = pythonCommand();
  const python = (script, rest) => spawnSync(py, [...pyArgs, "-I", path.join(SCRIPTS, script), ...rest], { cwd: root, stdio: "inherit", env: { ...process.env, WF_GIT: gitProgram() } }).status ?? 1;
  const move = ledgerToMove(root, config);
  if (args[0] === "migrate") {
    if (!move) {
      console.log(`Nothing to move: the ledger is at ${file} and the closed details in ${details}/.`);
      return 0;
    }
    const code = python("ledger_migrate.py", ["--from-ledger", move.ledger, "--from-closed", move.closed, ...places, ...args.slice(1)]);
    if (code === 0) console.log("Next: npx wf docs sync, which updates the docs index and the config schema, then commit the move.");
    return code;
  }
  if (move) {
    console.error(`The review ledger is in its older layout: ${ledgerMoveLine(move, config)}.`);
    return 1;
  }
  return python("ledger.py", [...places, "--keep", keep, "--keep-for", keepFor, ...args]);
}
