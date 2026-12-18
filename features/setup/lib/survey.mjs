// `wf init --survey`: what an existing repository already does, read only, so
// the workflow-init skill recommends it rather than the kit's defaults: how
// its branches are named, how its commit subjects start, which tracker refs
// they carry, whether its agent files were written by hand, and which hook
// runner it uses (docs/platforms/existing-repos.md). It reports facts; a person
// chooses.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { handWritten } from "../../docs/lib/sync/sync.mjs";
import { gitProgram } from "../../../shared/shell.mjs";

const SLUG = "[a-z0-9]+(?:-[a-z0-9]+)*";
const DIGITS = /^\d{6,}$/;
const KEY = /^([A-Za-z]{2,10})-\d+$/;
const CAPS = /^[A-Z]{2,10}-\d+$/;

/**
 * The refs a word list holds: long numbers, as a tracker's item IDs, and
 * KEY-12 keys whose letters `keys` holds. A key counts only once it is seen
 * in capitals, such as RUM-496 in a subject, so a kit slug such as
 * chunk-21-scan or sec-043 is not taken for a tracker's ref.
 */
function refsIn(words, keys) {
  return words.filter((word) => DIGITS.test(word) || (KEY.test(word) && keys.has(KEY.exec(word)[1].toUpperCase())));
}

/** The keys written in capitals anywhere in these texts, such as RUM from RUM-496. */
export function capitalKeys(texts) {
  return new Set(texts.flatMap((text) => String(text).split(/[\s/:()]+/).flatMap((part) => [part, part.split("-").slice(0, 2).join("-")])).filter((word) => CAPS.test(word)).map((word) => KEY.exec(word)[1]));
}

/**
 * A ref pattern that matches every ref seen: \d{a,b} for the numbers, and
 * each key's letters, any case, then digits. Empty when none was seen.
 */
export function refPatternOf(refs) {
  const parts = [];
  const lengths = refs.filter((ref) => DIGITS.test(ref)).map((ref) => ref.length);
  if (lengths.length) {
    const [low, high] = [Math.min(...lengths), Math.max(...lengths)];
    parts.push(low === high ? `\\d{${low}}` : `\\d{${low},${high}}`);
  }
  const keys = [...new Set(refs.map((ref) => KEY.exec(ref)?.[1].toUpperCase()).filter(Boolean))].sort();
  for (const key of keys) parts.push(`(?i:${key})-\\d+`);
  return parts.join("|");
}

/** The branch forms a list of names follows, most common first, as { form, pattern, count, examples }. `keys` are the tracker keys seen in capitals. */
export function branchForms(names, keys = capitalKeys(names)) {
  const forms = new Map();
  const add = (form, name) => {
    const entry = forms.get(form) ?? { form, count: 0, examples: [] };
    entry.count += 1;
    if (entry.examples.length < 3) entry.examples.push(name);
    forms.set(form, entry);
  };
  const refs = [];
  for (const name of names) {
    const [first, rest, ...more] = name.split("/");
    if (rest === undefined || more.length) {
      add("other", name);
      continue;
    }
    const lead = rest.split("-");
    const ref = refsIn([lead[0]], keys)[0] ?? refsIn([`${lead[0]}-${lead[1]}`], keys)[0] ?? null;
    if (ref && new RegExp(`^${SLUG}$`).test(first)) {
      refs.push(ref);
      add("<user>/<ref>-<slug>", name);
    } else if (new RegExp(`^${SLUG}$`).test(first) && new RegExp(`^${SLUG}$`).test(rest)) add("<scope>/<slug>", name);
    else add("other", name);
  }
  const ref = refPatternOf(refs);
  const patterns = { "<user>/<ref>-<slug>": ref ? `^(?<user>${SLUG})/(?<ref>${ref})-(?<slug>${SLUG})$` : "", "<scope>/<slug>": "", other: "" };
  return [...forms.values()].map((entry) => ({ ...entry, pattern: patterns[entry.form] })).sort((a, b) => b.count - a.count);
}

/** How a list of subjects starts, as counts of { scope, ref, other }, with the refs seen. */
export function subjectLeads(subjects, keys = capitalKeys(subjects)) {
  const counts = { scope: 0, ref: 0, other: 0 };
  const refs = [];
  for (const subject of subjects) {
    const lead = /^([^\s:]+):\s/.exec(subject)?.[1];
    if (lead && refsIn([lead], keys).length) {
      counts.ref += 1;
      refs.push(lead);
    } else if (lead && /^[a-z][a-z0-9-]*(\([^)]*\))?$/.test(lead)) counts.scope += 1;
    else counts.other += 1;
  }
  return { counts, refs };
}

/** The hook runner a repository uses, and what hooks.chain would name, or null. */
export function hookRunner(root, hooksPath = "") {
  if (existsSync(join(root, ".pre-commit-config.yaml"))) return { found: ".pre-commit-config.yaml", chain: "pre-commit" };
  if (existsSync(join(root, "lefthook.yml")) || existsSync(join(root, "lefthook.yaml"))) return { found: "lefthook.yml", chain: "lefthook" };
  if (existsSync(join(root, ".husky"))) return { found: ".husky/", chain: ".husky" };
  if (hooksPath && hooksPath !== ".workflow/hooks") return { found: `core.hooksPath ${hooksPath}`, chain: existsSync(join(root, hooksPath)) ? hooksPath : "" };
  return null;
}

/** Each root agent file, and whether it was written by hand, so sync would back it up. */
export function agentFiles(root) {
  return ["AGENTS.md", "CLAUDE.md"]
    .filter((file) => existsSync(join(root, file)))
    .map((file) => {
      const text = readFileSync(join(root, file), "utf8");
      return { file, bytes: Buffer.byteLength(text), handWritten: handWritten(text) };
    });
}

/** The whole survey, with a recommended answer for each question. `git` runs a git command in the root. */
/** The remote's default branch, such as origin/master, from a git that gives "" when it fails; "" with no remote. */
export const remoteBase = (git) => git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]).trim();

export function survey(root, git = (args) => execFileSync(gitProgram(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) {
  const tryGit = (args) => {
    try {
      return git(args);
    } catch {
      return "";
    }
  };
  const remoteHead = remoteBase(tryGit);
  const base = remoteHead || (tryGit(["rev-parse", "--verify", "--quiet", "main"]).trim() ? "main" : "HEAD");
  const names = tryGit(["for-each-ref", "--sort=-committerdate", "--count=51", "--format=%(refname:short)", "refs/remotes/origin"])
    .split("\n")
    .map((name) => name.trim().replace(/^origin\//, ""))
    .filter((name) => name && name !== "origin" && name !== "HEAD" && name !== base.replace(/^origin\//, ""))
    .slice(0, 50);
  const subjects = tryGit(["log", "-50", "--format=%s", base]).split("\n").filter(Boolean);
  const keys = capitalKeys([...names, ...subjects]);
  const forms = branchForms(names, keys);
  const leads = subjectLeads(subjects, keys);
  const branchRefs = forms.find((form) => form.form === "<user>/<ref>-<slug>");
  const top = forms.find((form) => form.form !== "other");
  const refsSeen = [...leads.refs, ...names.flatMap((name) => refsIn(name.split(/[/]/).flatMap((part) => [part.split("-")[0], part.split("-").slice(0, 2).join("-")]), keys))];
  const runner = hookRunner(root, tryGit(["config", "core.hooksPath"]).trim());
  return {
    base,
    branches: { looked: names.length, forms, recommended: top?.pattern ?? "" },
    subjects: { looked: subjects.length, ...leads.counts, recommended: leads.counts.ref > leads.counts.scope ? "{ref}: " : "{scope}: " },
    refs: { seen: [...new Set(refsSeen)].slice(0, 10), recommended: branchRefs || leads.counts.ref ? refPatternOf(refsSeen) : "" },
    agentFiles: agentFiles(root),
    hooks: { runner: runner?.found ?? "", recommended: runner?.chain ?? "" },
  };
}

/** The survey as lines for a person, each fact with what init would set. */
export function surveyLines(found) {
  const lines = [`Read from ${found.base}: the last ${found.branches.looked} branches and ${found.subjects.looked} commit subjects.`];
  for (const form of found.branches.forms) lines.push(`  branches ${form.form}: ${form.count}, such as ${form.examples.join(", ")}`);
  lines.push(found.branches.recommended ? `branches.pattern: ${found.branches.recommended}` : "branches.pattern: empty, the kit's <scope>/<slug>");
  lines.push(`Subjects: ${found.subjects.scope} start with a scope, ${found.subjects.ref} with a ref, ${found.subjects.other} with neither.`);
  lines.push(`commits.subject: ${JSON.stringify(found.subjects.recommended)}`);
  lines.push(found.refs.recommended ? `buildOrder.ref: ${found.refs.recommended} (seen: ${found.refs.seen.join(", ")})` : "buildOrder.ref: empty, no tracker refs seen");
  for (const file of found.agentFiles) lines.push(`${file.file}: ${file.bytes} bytes, ${file.handWritten ? "hand-written: sync keeps a copy in docs/archive/agent-rules-<date>/ and replaces it" : "synced by the kit before"}`);
  lines.push(found.hooks.runner ? `hooks.chain: ${JSON.stringify(found.hooks.recommended)} (found ${found.hooks.runner})` : "hooks.chain: empty, no hook runner found");
  return lines;
}
