#!/usr/bin/env node
// The kit's lint and type check, as CI runs them: tsc and ESLint's promise rules on the JavaScript, ruff and pyright on the
// Python. It installs the pinned tools into dev/lint on its first run, or when their pins change; the kit itself installs nothing.
//
//   node dev/lint.mjs      every check; each finding as path:line:col  tool/rule  message, then a count per tool
//
// It exits 0 when no check finds anything, 1 when one does, and 2 when a tool cannot be installed or run.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, python } from "../shared/shell.mjs";

const KIT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LINT = join(KIT, "dev", "lint");
const MODULES = join(LINT, "node_modules");
const VENV = join(LINT, ".venv");
const WINDOWS = process.platform === "win32";
const VENV_BIN = join(VENV, WINDOWS ? "Scripts" : "bin");
// A tool's output can be long; past this, spawnSync would cut it off and the JSON would not parse.
const MAX_BUFFER = 64 * 1024 * 1024;

// tsc's errors that, in JavaScript with no JSDoc types, come from how TypeScript guesses a type, not from a defect: on
// main when this list was made, every one of them was such a guess. Each is left out and counted under its reason; every
// other code is reported. A JSDoc type on the value lets tsc check it instead.
export const TSC_SKIPPED = new Map([
  // An object's type is its first literal's, such as an options parameter's `= {}`, so a property it is given later, or one
  // on a value that takes several shapes, reads as missing.
  [2339, "a property on an object typed from its first literal"],
  [2345, "an argument, such as a test's stand-in, checked against a type guessed from a literal"],
  [2353, "an options key the parameter's `= {}` default never named"],
  [2561, "an options key the parameter's `= {}` default never named"],
  [2322, "an assignment checked against a type guessed from a first value, such as the literal type false"],
  [2740, "an object checked against a type guessed from a literal with more keys"],
  [2741, "an object checked against a type guessed from a literal with more keys"],
  [2554, "a call to a variable first set to a stub with fewer parameters, as a test or a lazy load does"],
  [2769, "an overloaded call, such as Node's, given options typed from a literal"],
  [2349, "a call on a value that takes several shapes, which the code tells apart first"],
  [2488, "a loop over a value that takes several shapes, which the code tells apart first"],
  [2698, "a spread of a value with no type"],
  [2362, "arithmetic on booleans, as the kit's sorts by (a === x) - (b === x) do on purpose"],
  [2363, "arithmetic on booleans, as the kit's sorts by (a === x) - (b === x) do on purpose"],
  [2365, "a comparison of a value that takes several shapes"],
  [7036, "import() given a URL object, which Node reads as its string"],
]);

/** A tool that did not check: its exit code and what it said, never read as finding nothing. */
const failed = (name, { status, stdout, stderr }) => new Error(`${name} did not run: exit code ${status}\n${stderr || stdout}`.trim());

function parse(name, result) {
  try {
    return JSON.parse(result.stdout);
  } catch (err) {
    throw new Error(`${name} gave no report: exit code ${result.status}\n${result.stderr}`.trim(), { cause: err });
  }
}

/** The kit's folders tsc's config includes, which ESLint reads too, so both check the same files. */
export function jsFolders(tsconfig) {
  const { include } = JSON.parse(tsconfig.replace(/^\s*\/\/.*$/gm, ""));
  return [...new Set(include.map((glob) => glob.replace(/^(?:\.\.\/)+/, "").split("/")[0]))];
}

/**
 * tsc's errors from its --pretty false output, a message's further lines joined to its first, as { findings, skipped }:
 * those TSC_SKIPPED leaves out are only counted, by code. tsc exits 1 or 2 when it finds errors; one that exits
 * otherwise, or fails with none listed, did not check.
 */
export function readTsc(result) {
  const all = [];
  for (const line of result.stdout.split(/\r?\n/)) {
    const m = line.match(/^(.+?)\((\d+),(\d+)\): error TS(\d+): (.*)$/);
    if (m) all.push({ file: m[1], line: +m[2], col: +m[3], rule: `TS${m[4]}`, code: +m[4], message: m[5] });
    else if (line.trim() && all.length) all.at(-1).message += ` ${line.trim()}`;
  }
  if (result.status !== 0 && (all.length === 0 || result.status > 2)) throw failed("tsc", result);
  const skipped = new Map();
  for (const f of all) if (TSC_SKIPPED.has(f.code)) skipped.set(f.code, (skipped.get(f.code) ?? 0) + 1);
  return { findings: all.filter((f) => !TSC_SKIPPED.has(f.code)), skipped };
}

/** ESLint's JSON report; it exits 1 when it finds something, 2 when its config or a file cannot be read. */
export function readEslint(result, root) {
  if (result.status !== 0 && result.status !== 1) throw failed("eslint", result);
  return parse("eslint", result).flatMap((file) =>
    file.messages.map((m) => ({ file: rel(root, file.filePath), line: m.line ?? 0, col: m.column ?? 0, rule: m.ruleId ?? "parse", message: m.message })),
  );
}

/** ruff's JSON report; it exits 1 when it finds something, 2 when it cannot check. */
export function readRuff(result, root) {
  if (result.status !== 0 && result.status !== 1) throw failed("ruff", result);
  return parse("ruff", result).map((f) => ({ file: rel(root, f.filename), line: f.location.row, col: f.location.column, rule: f.code ?? "syntax", message: f.message }));
}

/** pyright's JSON report; it exits 1 when it finds errors, 2 or more when it cannot check. */
export function readPyright(result, root) {
  if (result.status !== 0 && result.status !== 1) throw failed("pyright", result);
  return parse("pyright", result).generalDiagnostics.map((d) => ({
    file: rel(root, d.file),
    line: d.range.start.line + 1,
    col: d.range.start.character + 1,
    rule: d.rule ?? d.severity,
    message: d.message.replace(/\s*\n\s*/g, " "),
  }));
}

const rel = (root, file) => relative(root, resolve(root, file)).split("\\").join("/");

/** Runs a program with fixed arguments, its output read whole; a program that cannot start is a failure of the run. */
function run(command, args, opts = {}) {
  const result = spawnSync(command, args, { cwd: KIT, encoding: "utf8", maxBuffer: MAX_BUFFER, ...opts });
  if (result.error) throw new Error(`${command} cannot run: ${result.error.message}`, { cause: result.error });
  return result;
}

/** Runs a step that must succeed, or stops the run; its output goes to stderr, so stdout holds only the findings. */
function mustRun(what, command, args, opts = {}) {
  const result = run(command, args, { stdio: ["ignore", 2, 2], ...opts });
  if (result.status !== 0) throw new Error(`${what} failed with exit code ${result.status}`);
}

const hashOf = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Installs what a pin file names, again only when that file has changed since the last install. */
function installed(stampFile, pinFile, install) {
  const want = hashOf(pinFile);
  if (existsSync(stampFile) && readFileSync(stampFile, "utf8") === want) return;
  install();
  writeFileSync(stampFile, want);
}

/** The pinned tools: npm's from the lockfile, ruff from its wheels' hashes, each with no install script run. */
function install() {
  installed(join(MODULES, ".lint-pins"), join(LINT, "package-lock.json"), () => {
    // npm is npm.cmd on Windows, which launch runs in the kit's sh, so no cmd.exe reads the checkout's path. npm ci's audit
    // stays on: it lists an advisory against a pinned tool, though one does not stop the run.
    const npm = launch(["npm", "ci", "--ignore-scripts", "--no-fund", "--prefix", LINT]);
    mustRun("npm ci", npm.args[0], npm.args.slice(1), { env: { ...process.env, ...npm.env } });
  });
  installed(join(VENV, ".lint-pins"), join(LINT, "requirements.txt"), () => {
    // -I, as the kit runs Python everywhere: the checkout is not on Python's path, so no file there stands in for venv or pip.
    const [py, pre] = python();
    mustRun("python -m venv", py, [...pre, "-I", "-m", "venv", "--clear", VENV]);
    const pip = ["-I", "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--require-hashes", "--only-binary", ":all:", "--no-deps"];
    mustRun("pip install", join(VENV_BIN, WINDOWS ? "python.exe" : "python"), [...pip, "-r", join(LINT, "requirements.txt")]);
  });
}

const node = (pkg, bin, args) => run(process.execPath, [join(MODULES, pkg, bin), ...args]);
const pythonFiles = () => run("git", ["ls-files", "*.py"]).stdout.split("\n").filter(Boolean);

/** Each tool's findings, and the tsc errors left out, by code. */
function check() {
  const tsc = readTsc(node("typescript", "bin/tsc", ["-p", join(LINT, "tsconfig.json"), "--pretty", "false"]));
  const folders = jsFolders(readFileSync(join(LINT, "tsconfig.json"), "utf8"));
  const eslint = readEslint(node("eslint", "bin/eslint.js", ["--config", join(LINT, "eslint.config.mjs"), "--format", "json", ...folders]), KIT);
  // ruff and pyright get the same files: every Python file git tracks.
  const py = pythonFiles();
  const ruffArgs = ["check", "--no-cache", "--config", join(LINT, "ruff.toml"), "--output-format", "json", ...py];
  const ruff = readRuff(run(join(VENV_BIN, WINDOWS ? "ruff.exe" : "ruff"), ruffArgs), KIT);
  const pyright = readPyright(node("pyright", "index.js", ["-p", join(LINT, "pyrightconfig.json"), "--outputjson", ...py]), KIT);
  return { results: [["tsc", tsc.findings], ["eslint", eslint], ["ruff", ruff], ["pyright", pyright]], skipped: tsc.skipped };
}

function main() {
  try {
    install();
    const { results, skipped } = check();
    for (const [name, findings] of results) for (const f of findings) console.log(`${f.file}:${f.line}:${f.col}  ${name}/${f.rule}  ${f.message}`);
    console.log(`\n${results.map(([name, findings]) => `${name}: ${findings.length}`).join(", ")}`);
    if (skipped.size) {
      console.log("tsc errors left out, as TypeScript's guesses in untyped JavaScript:");
      for (const [code, n] of [...skipped].sort((a, b) => b[1] - a[1])) console.log(`  TS${code}  ${n}  ${TSC_SKIPPED.get(code)}`);
    }
    return results.some(([, findings]) => findings.length > 0) ? 1 : 0;
  } catch (err) {
    console.error(`dev/lint.mjs: ${err.message}`);
    return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
