// Writes changes.diff, the diff a light review run's reviewer starts from: the change since a commit, each text file's lines shown whatever .gitattributes says.
import { lstatSync, writeFileSync } from "node:fs";
import path from "node:path";

import { git, gitRun, zPaths } from "../../../shared/process.mjs";

/** The flags every diff a reviewer reads is made with: no colour, and no external diff or text conversion a config names. */
export const DIFF_FLAGS = ["--no-color", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty"];

/** `files` as pathspecs git reads as they are, with no glob or magic. */
export const literal = (files) => files.map((file) => `:(literal)${file}`);

/**
 * How many bytes of the changes git shows as binary changes.diff checks for text, the two sides of each counted in
 * order; a change past it is not checked, and stays binary.
 */
export const TEXT_CAP = 256 * 1024;

/** How many characters of paths one `git diff --text` takes, so its command line stays inside Windows' 32,767. */
const BATCH_CHARS = 8000;

// A diff of many files can pass git()'s 64 MiB; changes.diff takes up to 1 GiB of it.
const run = (root, args, options = {}) => gitRun(root, args, { maxBuffer: 1 << 30, ...options });

/**
 * The changes `git diff -z --raw --numstat --no-abbrev` shows as binary, each { was, now, oid, next }: a rename's two
 * paths, else the one twice, and the old and the new side's blob, null when it has none or git has not hashed it. The two lists come from one diff, in
 * one order; when they do not pair up, each change's blobs are undefined, so the caller leaves it binary rather than guess.
 */
export function binaryChanges(out) {
  const parts = out.split("\0");
  const raw = [];
  const stats = [];
  for (let i = 0; i < parts.length; i++) {
    const head = /^:\d{6} \d{6} ([0-9a-f]+) ([0-9a-f]+) ([A-Z])\d*$/.exec(parts[i]);
    if (head) {
      // A rename's or copy's record names two paths; any other's one.
      const two = head[3] === "R" || head[3] === "C";
      const [oid, next] = [head[1], head[2]].map((each) => (/^0+$/.test(each) ? null : each));
      raw.push({ oid, next, was: parts[i + 1], now: parts[i + (two ? 2 : 1)] });
      i += two ? 2 : 1;
      continue;
    }
    const stat = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(parts[i]);
    if (!stat) continue;
    // A rename's numstat record has no path of its own; its two paths are the next two parts.
    const [was, now] = stat[3] ? [stat[3], stat[3]] : [parts[++i], parts[++i]];
    stats.push({ was, now, binary: stat[1] === "-" && stat[2] === "-" });
  }
  const paired = raw.length === stats.length && raw.every((each, i) => each.was === stats[i].was && each.now === stats[i].now);
  return stats.flatMap((each, i) => (each.binary ? [{ was: each.was, now: each.now, oid: paired ? raw[i].oid : undefined, next: paired ? raw[i].next : undefined }] : []));
}

/** Each blob's size, by its id, from one `git cat-file --batch-check`; one it cannot find is left out. */
function blobSizes(root, oids) {
  if (!oids.length) return new Map();
  const out = run(root, ["cat-file", "--batch-check"], { input: `${oids.join("\n")}\n` }).stdout ?? "";
  return new Map(
    out
      .split("\n")
      .map((line) => line.split(" "))
      .filter((fields) => fields.length === 3 && /^\d+$/.test(fields[2]))
      .map((fields) => [fields[0], Number(fields[2])]),
  );
}

/** A work-tree path's size as lstat gives it, never reading the file, so a link or a device costs nothing; 0 when it is not there. */
function workSize(root, file) {
  try {
    return lstatSync(path.join(root, file)).size;
  } catch {
    return 0;
  }
}

/** A diff's sections, one a file, each starting `diff --git `; content lines start with a space, + or -, so none splits one. */
const sections = (diff) => diff.split(/^(?=diff --git )/m).filter(Boolean);
const BINARY = /^Binary files .* differ$/m;

/**
 * What matches a section to its text: its header line and whether it adds or deletes the file, since a change from a
 * link to a file, or back, is two sections under one header.
 */
const keyOf = (section) => `${section.slice(0, section.indexOf("\n"))}\n${/^(new|deleted) file mode /m.exec(section)?.[1] ?? ""}`;

/** git's output for `args`, or null when it is larger than the cap allows; a git that fails otherwise throws, so a run never reads it as no change. */
function textDiff(root, args, ok = [0]) {
  const res = run(root, args, { maxBuffer: 4 * TEXT_CAP + (1 << 20) });
  if (res.error?.code === "ENOBUFS") return null;
  if (ok.includes(res.status)) return res.stdout;
  throw new Error(`git diff failed while writing changes.diff: ${String(res.stderr || res.error?.message || `exit ${res.status}`).trim()}`);
}

/** `changes` in batches whose paths, the two of each, fit BATCH_CHARS, at least one change each. */
function batches(changes) {
  const out = [];
  let size = Infinity;
  for (const change of changes) {
    const paths = [...new Set([change.was, change.now])];
    const chars = paths.reduce((sum, each) => sum + each.length + 12, 0);
    if (size + chars > BATCH_CHARS) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(...paths);
    size += chars;
  }
  return out;
}

/** The text sections of the changes chosen, by keyOf: `git diff --text` in batches, keeping each section git's own output holds no NUL in. */
function textSections(root, range, chosen) {
  const byKey = new Map();
  for (const paths of batches(chosen)) {
    const out = textDiff(root, ["diff", ...DIFF_FLAGS, "--text", ...range, "--", ...literal([...new Set(paths)])]);
    for (const section of sections(out ?? "")) {
      if (section.includes("\0")) continue;
      byKey.set(keyOf(section), [...(byKey.get(keyOf(section)) ?? []), section]);
    }
  }
  return byKey;
}

/**
 * The tracked change over `range`, git diff's own arguments: one commit up to the work tree, or two. Each change git shows as binary, by .gitattributes or by its bytes, shown again
 * with `--text` when git's own output for it holds no NUL byte, so an attribute that marks a code file `binary` or
 * `-diff` cannot hide its lines, while a real binary, such as an image, stays `Binary files ... differ`. Git makes
 * every side, as the attributes convert it, such as `working-tree-encoding`, and no file is read here.
 */
function trackedDiff(root, range, pathspec, budget) {
  const whole = run(root, ["diff", ...DIFF_FLAGS, ...range, "--", ...pathspec]);
  if (whole.status !== 0) throw new Error(`git diff failed while writing changes.diff: ${String(whole.stderr || whole.error?.message || `exit ${whole.status}`).trim()}`);
  const diff = whole.stdout;
  const binary = binaryChanges(git(root, ["diff", "-z", "--raw", "--numstat", "--no-abbrev", ...DIFF_FLAGS, ...range, "--", ...pathspec]));
  if (!binary.length) return diff;
  const sizes = blobSizes(root, binary.flatMap((each) => [each.oid, each.next]).filter(Boolean));
  // A change whose old blob's size is unknown, or that is past the cap, is not checked, and stays binary.
  const chosen = binary.filter((each) => {
    const old = each.oid === null ? 0 : sizes.get(each.oid);
    return old !== undefined && budget.take(old + (sizes.get(each.next) ?? workSize(root, each.now)), `${each.oid} ${each.next} ${each.now}`);
  });
  const byKey = textSections(root, range, chosen);
  // Each binary section swapped for its text, matched by keyOf. A text section whose key no section of the diff has,
  // as when a batch pairs a copy otherwise, is added at the end, so none is lost; one the diff already shows as text, such
  // as a link's deletion beside the file that replaced it, is not.
  const parts = sections(diff);
  const out = parts.map((section) => (BINARY.test(section) && byKey.get(keyOf(section))?.length ? byKey.get(keyOf(section)).shift() : section));
  const shown = new Set(parts.map(keyOf));
  return [...out, ...[...byKey].flatMap(([key, rest]) => (shown.has(key) ? [] : rest))].join("");
}

/** What is left of TEXT_CAP in one diff: `take` says whether a change of `size` bytes fits, counting it when it does, and one named by the same `key` again once. */
function textBudget() {
  let left = TEXT_CAP;
  const asked = new Map();
  return {
    take(size, key) {
      if (key && asked.has(key)) return asked.get(key);
      const fits = size <= left;
      if (fits) left -= size;
      if (key) asked.set(key, fits);
      return fits;
    },
  };
}

/** An untracked file's diff as new, with `--text` when git shows it as binary and its text output holds no NUL byte, as for a tracked one. */
function untrackedDiff(root, file, budget) {
  const args = ["diff", "--no-index", ...DIFF_FLAGS];
  const plain = run(root, [...args, "--", "/dev/null", file]).stdout ?? "";
  if (!BINARY.test(plain) || !budget.take(workSize(root, file))) return plain;
  const text = textDiff(root, [...args, "--text", "--", "/dev/null", file], [0, 1]);
  return text != null && !text.includes("\0") ? text : plain;
}

/**
 * The note at the top of changes.diff when a section still shows only as binary, naming each by its header's paths, as
 * git quotes them: an image is expected there, but a code file can be too, past the cap, or with a NUL byte in it, or
 * saved as UTF-16 with no attribute to say so, for the reviewer to read in the work tree.
 */
export function binaryNote(diff) {
  const names = sections(diff)
    .filter((section) => BINARY.test(section))
    .map((section) => section.slice("diff --git ".length, section.indexOf("\n")));
  if (!names.length) return "";
  const head = `# ${names.length} ${names.length === 1 ? "change shows" : "changes show"} below only as "Binary files ... differ": git's text of each holds a NUL byte, as an image's does, or is past the ${TEXT_CAP / 1024} KiB of such changes this diff checks. Code can hold a NUL byte or be saved as UTF-16 too: read any that is not an image or other binary in the work tree, or with git show when it is gone.`;
  return `${[head, ...names.map((name) => `# - ${name}`)].join("\n")}\n`;
}

/** `files` in lists whose paths each fit one command line. */
function fitting(files) {
  const out = [[]];
  let size = 0;
  for (const file of files) {
    if (size + file.length + 12 > BATCH_CHARS && out.at(-1).length) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(file);
    size += file.length + 12;
  }
  return out.filter((list) => list.length);
}

/** A diff's sections as a reader is shown them: one past TEXT_CAP by its name and size alone, such as a large fixture's deletion. */
const cut = (section) => (section.length > TEXT_CAP ? `${section.slice(0, section.indexOf("\n"))}\n# ${Math.round(section.length / 1024)} KiB of change, too long to show here: read it with git.\n` : section);

/**
 * The committed change to `files`, none in the work tree as a file to read, from each of `froms`, each change once: those
 * the head has not either, taken out; then those it still has.
 */
export function goneDiff(root, froms, files) {
  if (!files.length) return "";
  const missing = new Set(files);
  const kept = zPaths(git(root, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", "HEAD"])).filter((file) => missing.has(file));
  const budget = textBudget();
  const diff = (since, list) => sections(trackedDiff(root, ["--no-renames", since, "HEAD"], literal(list), budget)).map(cut);
  const shown = (some) => [...new Set(froms.flatMap(({ since }) => fitting(some).flatMap((list) => diff(since, list))))].join("");
  const held = new Set(kept);
  const undone = shown(kept);
  return `${shown(files.filter((file) => !held.has(file)))}${undone ? `# Committed, but not in this work tree to read, such as a file deleted since, a link to nothing, or one outside a sparse checkout. A run is recorded at the commit, which has it:\n${undone}` : ""}`;
}

/**
 * Write `file`, changes.diff, for a light run: the tracked change since `since`, outside `exclude`'s globs, then each
 * untracked file of `scope` as new, a text file's lines shown whatever .gitattributes says, under `note` and
 * binaryNote's, with `more` after it.
 */
export function writeChangesDiff(root, file, { since, scope, exclude, note = "", more = "" }) {
  const budget = textBudget();
  let diff = trackedDiff(root, [since], [".", ...exclude.map((glob) => `:(exclude,glob)${glob}`)], budget);
  // -z: each name as it is, as scope.txt has it, not quoted as git quotes a name with a letter outside ASCII.
  const untracked = new Set(zPaths(git(root, ["ls-files", "-z", "--others", "--exclude-standard"])));
  for (const name of scope.filter((each) => untracked.has(each))) diff += untrackedDiff(root, name, budget);
  writeFileSync(file, note + binaryNote(diff + more) + diff + more);
}
