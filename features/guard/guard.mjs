#!/usr/bin/env node
// The blind agents' guard (audit W-08), a PreToolUse hook. A blind agent's
// value is what it does not know, so its prompt's limits are enforced here,
// not only asked for: each may read, search, run, and fetch only what its
// policy allows. Any other agent, and the main session, pass untouched.
//
// It runs from the installed plugin's copy, and stays self-contained, so it uses
// nothing but Node's standard library and reads the project's
// .workflow/config.json itself. The hook sets onFailure: block, so a crash
// blocks the call rather than letting it through; for an agent this does not
// guard, it decides before reading anything that could fail.
//
// Input: the hook's JSON on stdin. Output: a deny decision on stdout, or
// nothing to let the call go on.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import nodePath, { basename, dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

import { policyFor } from "./policy.mjs";
import { gitProgram } from "./program.mjs";

/**
 * The agents this guards, by name without the plugin prefix. It is listed here, not read from the features, so a call
 * is judged before anything is read, and a policy file gone or broken blocks the agent rather than freeing it; a kit
 * test holds it equal to the agents in features/<id>/agents/.
 */
export const GUARDED = ["e2e-tester", "test-data-designer", "screen-reader", "code-reviewer", "feedback-reader"];

/**
 * File names that may hold a secret, in every folder: the one list. The guard
 * denies them to blind agents on every file tool, and `wf ai:sync` writes them
 * as deny rules for Claude Code's settings and OpenCode's agents (W-11).
 * .envrc is direnv's, which often exports a token; .pypirc holds PyPI's upload
 * token, and .vault-token HashiCorp Vault's. A name added here goes in
 * SECRET_NAMES below too, so a search pattern cannot pick it out.
 */
export const SECRET_GLOBS = [".env", ".env.*", ".envrc", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore", "id_rsa*", "id_ed25519*", "id_ecdsa*", ".npmrc", ".netrc", ".git-credentials", ".pgpass", ".pypirc", ".vault-token", "credentials.json", "*.tfstate", "*.tfstate.*", "*.tfplan"];
// A line break is refused anywhere; the shell's other syntax, outside quotes, by shellWords.
const LINE_BREAK = /[\n\r]/;
// A command that chains, pipes, or redirects could run anything. Inside single quotes the shell reads none of these.
const CHAINS = new Set([";", "&", "|", "<", ">"]);
const CHAINS_WHY = "it chains, pipes, redirects, or substitutes; run one command at a time";

// Each pattern is made a RegExp once, as a folder search tests every file against each of them.
const globs = new Map();
const glob = (pattern) => {
  if (!globs.has(pattern)) globs.set(pattern, globRegex(pattern));
  return globs.get(pattern);
};
function globRegex(pattern) {
  let out = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === "*" && pattern[i + 1] === "*") {
      out += ".*";
      i += pattern[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") out += "[^/]*";
    else out += c.replace(/[.+^${}()|[\]\\?]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}
// The plan is matched without case: on a volume that ignores it, such as macOS's, User-Stories.md opens user-stories.md.
const planGlob = (pattern) => {
  const key = `i:${pattern}`;
  if (!globs.has(key)) globs.set(key, new RegExp(glob(pattern).source, "i"));
  return globs.get(key);
};
const isPlan = (notRead, path) => Boolean(notRead?.some((pattern) => planGlob(pattern).test(path)));

/**
 * A file name as Windows opens it: with no NTFS stream after a colon, such as
 * .env::$DATA, and no trailing dots or spaces, which Windows drops.
 */
export const windowsName = (name) => name.replace(/:.*$/s, "").replace(/[. ]+$/, "");

// Every SECRET_GLOBS name in one RegExp, made on first use, so a folder search tests each file once rather than once a glob.
let secretNames = null;
const secretName = (name) => {
  secretNames ??= new RegExp(`^(?:${SECRET_GLOBS.map((pattern) => glob(pattern).source.slice(1, -1)).join("|")})$`, "i");
  return secretNames.test(name);
};

/**
 * Whether a path's file name is one SECRET_GLOBS names: whatever its case, and
 * as Windows would open it, so .ENV, server.pem., and .env::$DATA are .env and
 * server.pem there. On Linux that refuses a few more names, never fewer.
 */
export function isSecret(path) {
  // A Windows path names its file after a \\ as well as a /.
  const name = String(path ?? "").split(/[\\/]/).pop();
  return secretName(name) || secretName(windowsName(name));
}

/** The agent's name from the hook input, without a plugin prefix such as "wf:", or a 1.x one such as "e2e:". */
export function agentName(input) {
  const type = input?.agent_type;
  return typeof type === "string" && type ? type.split(":").pop() : null;
}

/**
 * A tool path as a path inside the project, with / between its parts on every
 * platform, since every pattern the guard holds a path to is written with /;
 * or null when it is outside. `p` is node:path, or path.win32 in a test.
 */
export function inside(root, path, p = nodePath) {
  if (typeof path !== "string" || !path) return null;
  const windows = p.sep === "\\";
  // Git Bash writes C:\Users as /c/Users, which Windows' own path functions would read as a folder on the current drive.
  // Only the project's own drive is read so: a path on another drive is outside it either way, and /p/ under a root of /p is /p/.
  const drive = windows ? /^([A-Za-z]):/.exec(root)?.[1] : null;
  const given = drive ? path.replace(new RegExp(`^/(${drive})(?=/|$)`, "i"), `${drive}:/`) : path;
  // A drive with no folder after it, such as C:.env, is relative to that drive's own current folder, which the guard cannot know.
  if (windows && /^[A-Za-z]:(?![\\/])/.test(given)) return null;
  const rel = p.relative(root, p.resolve(root, given));
  if (rel.startsWith("..") || p.isAbsolute(rel)) return null;
  if (rel === "") return "";
  const parts = rel.split(p.sep);
  // A colon in a part names an NTFS stream, such as .env::$DATA, which opens the file before it: such a path is refused whole.
  if (windows && parts.some((part) => part.includes(":"))) return null;
  // Each part as Windows opens it, so user-stories.md. is user-stories.md.
  return parts.map((part) => (windows ? windowsName(part) : part)).join("/");
}

// realpathSync.native: on Windows the long name of each part, so an 8.3 short name such as CREDEN~1.JSO is credentials.json.
const realRoot = (root) => {
  try {
    return realpathSync.native(root);
  } catch {
    return root;
  }
};

/**
 * A project path as the path it really leads to, through any link on the way
 * (SEC-082), or null when that is outside the project. The part that does not
 * exist yet is kept as written, after the deepest part that does.
 */
export function where(root, path) {
  const rel = inside(root, path);
  if (rel === null) return null;
  const parts = rel ? rel.split("/") : [];
  for (let n = parts.length; n >= 0; n -= 1) {
    const head = join(root, ...parts.slice(0, n));
    if (!existsSync(head)) continue;
    let real;
    try {
      real = realpathSync.native(head);
    } catch {
      return null;
    }
    return inside(realRoot(root), join(real, ...parts.slice(n)));
  }
  return rel;
}

/** A path inside the project, through its links, that is in one of `dirs` and names no secret; else null. */
function allowedIn(root, path, dirs) {
  const rel = where(root, path);
  if (rel === null || isSecret(rel) || isSecret(inside(root, path))) return null;
  return dirs.some((dir) => dir === "**" || rel === dir || rel.startsWith(`${dir}/`)) ? rel : null;
}

// A tool's own glob, as a search pattern: ** any depth, * and ? within a name, [...] a class.
const searchGlob = (pattern) => {
  let out = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === "*" && pattern[i + 1] === "*") {
      out += ".*";
      i += pattern[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "[") {
      const end = pattern.indexOf("]", i + 2);
      if (end < 0) out += "\\[";
      else {
        out += `[${pattern.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
};

// One level of {a,b} at a time, so *.{rs,pem} is checked as *.rs and *.pem.
const braces = (pattern) => {
  const m = pattern.match(/^(.*?)\{([^{}]*)\}(.*)$/);
  return m ? m[2].split(",").flatMap((alt) => braces(`${m[1]}${alt}${m[3]}`)) : [pattern];
};

// A name of each kind SECRET_GLOBS names; a test holds patternProblem to refuse each glob there.
const SECRET_NAMES = [".env", ".env.local", ".envrc", "server.pem", "server.key", "cert.p12", "cert.pfx", "release.jks", "app.keystore", "id_rsa", "id_rsa.pub", "id_ed25519", "id_ecdsa", ".npmrc", ".netrc", ".git-credentials", ".pgpass", ".pypirc", ".vault-token", "credentials.json", "terraform.tfstate", "terraform.tfstate.backup", "dev.tfplan"];
const PLAIN_NAMES = ["a.rs", "main.mjs", "README.md", "notes.txt", "Cargo.toml", "data.csv", "shot.png", "main.tf", "dev.tfvars"];

/**
 * A Grep glob's patterns: Claude Code's Grep passes each as its own ripgrep --glob, split at spaces, and at commas
 * outside braces.
 */
export function globParts(pattern) {
  const text = String(pattern);
  const parts = [];
  let depth = 0;
  let part = "";
  for (const c of text) {
    if (c === "{") depth += 1;
    else if (c === "}") depth = Math.max(0, depth - 1);
    if (/\s/.test(c) || (c === "," && depth === 0)) {
      if (part) parts.push(part);
      part = "";
    } else part += c;
  }
  if (part) parts.push(part);
  return parts;
}

// The patterns that may name files a search reads: each part, and the whole too, for a build that passes it as one.
const namingParts = (pattern) => [...new Set([...globParts(pattern), String(pattern)])].filter((part) => !part.startsWith("!"));

/**
 * Why a Glob pattern or a Grep glob is refused, or null (SEC-082): it may not
 * leave its folder, and it may not pick out the files SECRET_GLOBS names. A
 * pattern that matches ordinary files as well, such as *, is left to the folder check.
 * Each of a glob's patterns is checked, and a backslash is refused: ripgrep reads
 * it as an escape, so \.env names .env.
 */
export function patternProblem(pattern) {
  if (pattern === undefined || pattern === null || pattern === "") return null;
  const whole = String(pattern);
  if (whole.includes("\\")) return `the pattern ${whole} holds a backslash; write it with / and no escapes`;
  for (const part of new Set([...globParts(whole), whole])) {
    // A ! pattern leaves files out, so it picks out none; it still may not leave the folder.
    const text = part.replace(/^!/, "");
    const why = oneProblem(text, part !== text);
    if (why) return why.replace(`pattern ${text} `, `pattern ${whole} `);
  }
  return null;
}

// Why one pattern is refused, or null; one that leaves files out is checked only for leaving the folder.
function oneProblem(text, leavesOut) {
  if (isAbsolute(text) || text.startsWith("~")) return `the pattern ${text} starts outside the folder`;
  for (const alt of braces(text)) {
    if (alt.split("/").includes("..")) return `the pattern ${text} climbs out of the folder`;
    if (leavesOut) continue;
    const name = searchGlob(alt.split("/").pop());
    if (SECRET_NAMES.some((file) => name.test(file)) && !PLAIN_NAMES.some((file) => name.test(file))) return `the pattern ${text} picks out files that may hold a secret`;
  }
  return null;
}

// Outside quotes the shell expands these, or reads them as syntax, so the
// guard would check text other than what runs (SEC-077).
const EXPANDS = new Set(["$", "~", "{", "}", "*", "?", "[", "]", "(", ")", "#", "!", "`"]);

/**
 * A command split into words as the shell reads them: quoted parts joined to
 * their neighbours, quotes removed, and backslashes undone (SEC-078). Returns
 * the words, or a string saying why the command cannot be read safely: an
 * unbalanced quote, or anything the shell would expand.
 */
export function shellWords(text) {
  const out = [];
  let word = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === " " || c === "\t") {
      if (word !== null) out.push(word);
      word = null;
      continue;
    }
    word ??= "";
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end < 0) return "it has an unbalanced quote";
      word += text.slice(i + 1, end);
      i = end;
    } else if (c === '"') {
      let j = i + 1;
      for (; j < text.length && text[j] !== '"'; j += 1) {
        if (text[j] === "$" || text[j] === "`") return "it expands a variable or a command inside double quotes; use single quotes";
        if (text[j] === "\\" && j + 1 < text.length && '$`"\\'.includes(text[j + 1])) j += 1;
        word += text[j];
      }
      if (j >= text.length) return "it has an unbalanced quote";
      i = j;
    } else if (c === "\\") {
      if (i + 1 >= text.length) return "it ends in a backslash";
      i += 1;
      word += text[i];
    } else if (CHAINS.has(c) || (c === "$" && text[i + 1] === "(") || c === "`") return CHAINS_WHY;
    else if (EXPANDS.has(c)) return `the shell would expand its ${c}; quote it, or name the path in full`;
    else word += c;
  }
  if (word !== null) out.push(word);
  return out;
}

// The flags each looking command may take, none of which reads a file or a
// name list (SEC-077); any other flag, long ones included, is refused.
const FLAGS = {
  grep: /^-[rnilcwvxHhsEFoLq]+$/,
  ls: /^-[laRh1tSrd]+$/,
  head: /^-\d+$/,
  wc: /^-[lwcm]+$/,
  file: /^-[bi]+$/,
};

// A run step split into words, and an eval step's script, as the app reads them (features/app/lib/page/page.mjs's words
// and evalSource): the guard runs from the plugin alone, so it keeps its own copy, which a test holds to the app's.
const stepWords = (step) => [...step.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1].replace(/\\"/g, '"') : m[2] ?? m[3]));
function stepScript(step) {
  const rest = step.replace(/^\s*eval\b\s*/, "").trim();
  const one = stepWords(rest);
  return one.length === 1 && /^(["']).*\1$/s.test(rest) ? one[0] : rest;
}

/**
 * The scripts a wf app command would run in the page: `eval`'s, and each `eval` step of a `run`. The driver runs
 * only eval's first word; each is checked, so none slips past behind another.
 */
export function appScripts(sub, args) {
  if (sub === "eval") return args;
  if (sub === "run") return args.filter((step) => stepWords(step)[0] === "eval").map(stepScript);
  return [];
}

// A <name> in one of e2e.evals' scripts. Alone in a quoted string it takes letters, digits, spaces, and _ . / : @ -,
// which cannot end the string, and evalValue then checks it; anywhere else, digits alone, which cannot read, call, or assign.
const PLACEHOLDER = /<[A-Za-z][\w-]*>/g;
const QUOTED = /^[\w ./:@-]+$/;
const BARE = /^\d+$/;
const templates = new Map();
// A template's literal pieces, and whether each <name> between them sits inside a quoted string.
function template(text) {
  if (!templates.has(text)) {
    const pieces = text.split(PLACEHOLDER);
    const quoted = [];
    let quote = null;
    for (const [n, piece] of pieces.slice(0, -1).entries()) {
      let opened = -1;
      for (let i = 0; i < piece.length; i += 1) {
        const c = piece[i];
        if (quote && c === "\\") i += 1;
        else if (quote ? c === quote : "'\"`".includes(c)) {
          quote = quote ? null : c;
          opened = i;
        }
      }
      // Quoted only when a quote opens in this piece with value characters alone after it, and the same quote closes
      // the next piece after value characters alone: a regular expression or a comment cannot pass for a string so.
      const after = pieces[n + 1];
      const close = quote ? after.indexOf(quote) : -1;
      quoted.push(quote !== null && opened >= 0 && /^[\w ./:@-]*$/.test(piece.slice(opened + 1)) && close >= 0 && /^[\w ./:@-]*$/.test(after.slice(0, close)));
    }
    templates.set(text, { pieces, quoted });
  }
  return templates.get(text);
}

/**
 * Whether `script` is one of `evals`, the scripts e2e.evals lets the tester run in the page, each `<name>` in it filled
 * as PLACEHOLDER says, and each quoted value one `value` accepts, as a picker stub takes a file in the run's folder and
 * a mail step a port. Each literal piece is found in turn with indexOf, never a RegExp that could backtrack, and the
 * first fit is the one tried: a value cannot hold a piece with a quote in it, so only two values in one string can
 * split another way, and such a template, as '<dir>/<name>', may refuse a script; '<path>' takes the whole.
 */
export function evalAllowed(evals, script, value = () => true) {
  return evals.some((text) => {
    const { pieces, quoted } = template(text);
    if (pieces.length === 1) return script === text;
    if (!script.startsWith(pieces[0])) return false;
    const last = pieces.at(-1);
    const end = script.length - last.length;
    if (end < pieces[0].length || !script.endsWith(last)) return false;
    let at = pieces[0].length;
    for (let n = 0; n < quoted.length; n += 1) {
      const next = n + 1 < quoted.length ? script.indexOf(pieces[n + 1], at + 1) : end;
      if (next < 0 || next > end) return false;
      const fill = script.slice(at, next);
      if (!(quoted[n] ? QUOTED.test(fill) && value(fill) : BARE.test(fill))) return false;
      at = next + pieces[n + 1].length;
    }
    return at === script.length;
  });
}

/**
 * Whether a quoted value the tester fills in is one it may hand the app: a path inside the project, under .cache/e2e/,
 * through any link, or a word with no / that cannot name a file, letters, digits, _ and - alone, or an IPv4 address.
 */
const evalValue = (root) => (fill) => (fill.includes("/") ? allowedIn(root, fill, [".cache/e2e"]) !== null : /^[\w-]+$/.test(fill) || /^\d{1,3}(\.\d{1,3}){3}$/.test(fill));

/**
 * Whether a Bash command is one the e2e tester may run, or why not. `search` is the folders it may search; `evals` the
 * scripts it may run in the page, from e2e.evals, or null when the project lists none and its prompt alone holds them.
 */
export function e2eCommand(command, root, search = [".cache/e2e"], evals = null) {
  const text = String(command ?? "").trim();
  if (LINE_BREAK.test(text)) return CHAINS_WHY;
  const words = shellWords(text);
  if (typeof words === "string") return words;
  const [first, ...rest] = words;
  if (words.join(" ") === "npx wf config") return null;
  const lead = first === "npx" && rest[0] === "wf" && rest[1] === "app" ? 3 : first === "pnpm" && rest[0] === "app" ? 2 : first === "pnpm" && rest[0] === "-s" && rest[1] === "app" ? 3 : 0;
  if (lead && words[lead] !== undefined) {
    const sub = words[lead];
    if (["db", "logs", "reset"].includes(sub)) return `wf app ${sub} is not something a user has`;
    if (words.some((word) => word === "--real" || word.startsWith("--real="))) return "--real would open the user's real data";
    if (evals && appScripts(sub, words.slice(lead + 1)).some((script) => !evalAllowed(evals, script, evalValue(root)))) return "it evals only the scripts e2e.evals lists, each <name> in quotes filled with a file under .cache/e2e/ or a word, and one outside quotes with a number";
    return null;
  }
  const flags = FLAGS[first];
  if (!flags) return "the tester runs only npx wf app, npx wf config, grep in its own folders, and ls, head, wc, or file on the files the app wrote";
  const bad = rest.find((word) => word.startsWith("-") && word !== "-" && !flags.test(word));
  if (bad) return `${first} may not take ${bad}: the flags it may use read no other file`;
  const plain = rest.filter((word) => !(word.startsWith("-") && word !== "-"));
  // Some Claude Code builds have no Grep tool, so the tester searches with grep, in its own folders only.
  if (first === "grep") {
    const paths = plain.slice(1);
    if (!plain[0] || paths.length === 0) return "grep needs a pattern and a path inside the folders it may search";
    return paths.every((path) => allowedIn(root, path, search) !== null) ? null : `grep may search only ${search.join(", ")}, and no file that may hold a secret`;
  }
  if (plain.length === 0) return `${first} needs a path under .cache/e2e/`;
  return plain.every((path) => allowedIn(root, path, [".cache/e2e"]) !== null) ? null : `${first} may look only at the files the app wrote, under .cache/e2e/`;
}

/**
 * The files git lists under a folder, tracked or not, less what it ignores, as ripgrep reads them. ripgrep reads into a
 * submodule and a nested clone too, which git lists only by name, so each is listed by its own git, and a folder
 * inside one is listed from it. A depth past four, or a submodule folder with files but no git, fails the call. Each
 * repository listed, with the folder listed in it, goes in `repos`.
 */
const gitFiles = (root) => (dir, repos = []) => repoFiles(root, dir || "", 0, repos);
const lsFiles = (root, repo, args) => execFileSync(gitProgram(), ["ls-files", "-z", ...args, "--", repo.rel || "."], { cwd: join(root, repo.base), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
function repoFiles(root, dir, depth, repos) {
  if (depth > 4) throw new Error(`${dir} is a repository nested more than four deep, which the guard does not list`);
  const parts = dir ? dir.split("/") : [];
  let base = "";
  for (let n = parts.length; n > 0 && !base; n -= 1) if (existsSync(join(root, ...parts.slice(0, n), ".git"))) base = parts.slice(0, n).join("/");
  const repo = { base, rel: base ? dir.slice(base.length + 1) : dir };
  repos.push(repo);
  const prefix = base ? `${base}/` : "";
  const files = [];
  for (const entry of lsFiles(root, repo, ["--stage", "--cached", "--others", "--exclude-standard"])) {
    // --stage gives a tracked file as "<mode> <hash> <stage>\t<path>", a submodule's mode 160000; an untracked one is its path, a nested clone's ending in /.
    const staged = /^(\d{6}) [0-9a-f]+ \d\t(.*)$/s.exec(entry);
    const path = `${prefix}${staged ? staged[2] : entry}`;
    if (!(staged ? staged[1] === "160000" : path.endsWith("/"))) {
      files.push(path);
      continue;
    }
    const at = path.replace(/\/$/, "");
    if (existsSync(join(root, at, ".git"))) files.push(...repoFiles(root, at, depth + 1, repos));
    else if (readdirSync(join(root, at)).length) throw new Error(`${at} is a submodule's folder holding files but no git, which the guard cannot list`);
  }
  return files;
}

/**
 * What git ignores in each of `repos`, from gitFiles: each file, and each folder it ignores whole as its path and a /,
 * never the files under it. A glob that names a file makes ripgrep read it though it is ignored.
 */
const ignoredIn = (root, repos) => repos.flatMap((repo) => lsFiles(root, repo, ["--others", "--ignored", "--exclude-standard", "--directory"]).map((entry) => `${repo.base ? `${repo.base}/` : ""}${entry}`));

/**
 * Whether an .ignore or .rgignore that ripgrep reads for a search of `folder` has a line starting with !, which makes
 * ripgrep read a file git ignores: one in the folder or a folder above it, or one of `files`, those listed in it.
 */
function reopensIgnored(root, folder, files) {
  const names = [".ignore", ".rgignore"];
  const parts = folder ? folder.split("/") : [];
  const dirs = ["", ...parts.map((_, n) => parts.slice(0, n + 1).join("/"))];
  const near = dirs.flatMap((dir) => names.map((name) => (dir ? `${dir}/${name}` : name)));
  const listed = files.filter((file) => names.includes(file.split("/").pop()));
  return [...new Set([...near, ...listed])].some((file) => {
    const at = join(root, file);
    return statSync(at, { throwIfNoEntry: false })?.isFile() && /^\s*!/m.test(readFileSync(at, "utf8"));
  });
}

/**
 * The file names each ripgrep type reads, from ripgrep 16's `rg --type-list`, for a Grep `type`, read from
 * rg-types.json on the first typed Grep. A type reads more than its language's code: sh reads .env, json reads
 * credentials.json. A type not there, or all, which reads every typed file, is taken to read every file, so it is
 * refused in a folder that holds a secret or a plan file.
 */
let rgTypes = null;
const typeNames = new Map();
// Each type's globs are made RegExps once, matched without case, which refuses a few more names, never fewer.
const typeReads = (type) => {
  rgTypes ??= JSON.parse(readFileSync(new URL("./rg-types.json", import.meta.url), "utf8"));
  if (!Object.hasOwn(rgTypes, type)) return null;
  if (!typeNames.has(type)) typeNames.set(type, rgTypes[type].map((each) => new RegExp(searchGlob(each).source, "i")));
  return typeNames.get(type);
};

/**
 * The files of `found` a Grep with this `glob` and `type` would read, as ripgrep picks them. Its glob wins over its
 * type: a glob names the files it reads, whatever their type. A glob that starts with !, which ripgrep reads as "leave
 * these out", leaves in every file it does not name, and the type then narrows those. With several patterns, a file
 * any plain one names is read, whatever a ! one says, which counts a few more files, never fewer. Each name is matched
 * as ripgrep matches a glob with no slash.
 */
function readBy(found, { glob: pattern, type } = {}) {
  let left = found;
  if (pattern) {
    const names = (list) => list.flatMap((part) => braces(part).map((alt) => searchGlob(alt.split("/").pop())));
    const named = (list) => (path) => list.some((name) => name.test(path.split("/").pop()));
    const plain = names(namingParts(pattern));
    if (plain.length) return found.filter(named(plain));
    const out = named(names(globParts(pattern).map((part) => part.slice(1))));
    left = found.filter((path) => !out(path));
  }
  if (!type) return left;
  const reads = typeReads(String(type));
  return reads ? left.filter((path) => reads.some((name) => name.test(path.split("/").pop()))) : left;
}

/**
 * The files that SECRET_GLOBS names which a Grep of `folder` would print lines from (SB-7): those git lists there,
 * tracked or not, less what it ignores, as ripgrep reads them, narrowed by the Grep's `glob` and `type` as ripgrep
 * narrows them. An empty list lets the search go on; the first file names why it is refused. `list` lists a folder's
 * files, git's listing unless a test or a caller that has the listing already gives its own.
 */
export function secretsUnder(root, folder, args = {}, list = gitFiles(root)) {
  return readBy(list(folder).filter((path) => isSecret(path)), args);
}

/** The plan's files a search of `folder` would print lines from, as secretsUnder finds secret ones. */
export function planUnder(root, folder, args = {}, notRead = [], list = gitFiles(root)) {
  return readBy(list(folder).filter((path) => isPlan(notRead, path)), args);
}

/**
 * Whether a project path is in git's own folder, or is that folder: its config can hold a token in a remote URL, and
 * no blind agent needs what git keeps. Whatever its case, as a volume that ignores case, such as macOS's, opens .GIT.
 */
export const inGit = (path) => String(path ?? "").split("/").some((part) => part.toLowerCase() === ".git");

/**
 * Where a path a tool names leads, or why it is refused: outside the
 * project, out of it through a link, git's own folder, or a file that may
 * hold a secret. The one check Read, Grep, and Glob share (TB-10). Gives
 * { path } or { why }.
 */
function pathCheck(root, given) {
  if (inside(root, given) === null) return { why: `${given} is outside the project` };
  // Where the path leads, through any link, is what is read (SEC-082).
  const path = where(root, given);
  if (path === null) return { why: `${given} leads outside the project` };
  if (inGit(path) || inGit(inside(root, given))) return { why: `${path} is git's own folder or in it, and its config can hold a token` };
  if (isSecret(path) || isSecret(inside(root, given))) return { why: `${path} may hold a secret` };
  return { path };
}

/** Read: a file the agent may read. */
function readCall(args, root, policy, deny) {
  const { path, why } = pathCheck(root, args.file_path);
  if (why) return deny(why);
  if (isPlan(policy.notRead, path)) return deny(`${path} is the product plan, which it judges the code without`);
  return policy.read.some((pattern) => glob(pattern).test(path)) ? null : deny(`${path} is not among what it may read`);
}

/** Grep and Glob: a folder it may search, or one file it may read, with no secret file in reach. */
function searchCall(tool, args, root, policy, deny) {
  const { path, why } = pathCheck(root, args.path ?? root);
  if (why) return deny(why);
  const pattern = patternProblem(tool === "Glob" ? args.pattern : args.glob);
  if (pattern) return deny(pattern);
  // A Grep over a folder prints lines from every file in it, a secret one too (SB-7).
  if (tool === "Grep" && statSync(join(root, path), { throwIfNoEntry: false })?.isDirectory()) {
    // ripgrep reads an ignored file a glob names, and a folder git ignores whole when the glob names that folder, as an
    // .ignore or .rgignore line that starts with ! makes it read what git ignores. One listing serves every check.
    const repos = [];
    const files = gitFiles(root)(path, repos);
    const naming = args.glob ? namingParts(args.glob) : [];
    // A glob that ends in / names a folder, so .git/ names .git.
    const named = naming.flatMap((part) => braces(part).map((alt) => searchGlob(alt.replace(/\/+$/, "").split("/").pop())));
    // Claude Code's Grep leaves .git out with a glob of its own, but a glob that names it, such as * or **, reads it
    // again, config and all: refused wherever the search reaches a repository's git folder.
    if (named.some((name) => name.test(".git")) && repos.some((repo) => path === "" || repo.base === path || repo.base.startsWith(`${path}/`))) {
      return deny(`${path || "the project"} holds git's own folder, which the glob ${args.glob} would read, and its config can hold a token; search it with a glob that names files, such as *.rs`);
    }
    const unignores = reopensIgnored(root, path, files);
    if (naming.length || unignores) {
      const ignored = ignoredIn(root, repos);
      const shut = ignored.find((each) => each.endsWith("/") && (unignores || named.some((name) => name.test(each.slice(0, -1).split("/").pop()))));
      if (shut) return deny(`${path || "the project"} holds ${shut}, a folder git ignores, which this search would read into and the guard cannot list; search it with a glob that names files, such as *.rs`);
      files.push(...ignored.filter((each) => !each.endsWith("/")));
    }
    const listed = () => files;
    const secret = secretsUnder(root, path, args, listed)[0];
    if (secret) return deny(`${path || "the project"} holds ${secret}, which may hold a secret; search it with a glob or a type that leaves such files out`);
    const plan = policy.notRead?.length ? planUnder(root, path, args, policy.notRead, listed)[0] : null;
    if (plan) return deny(`${path || "the project"} holds ${plan}, the product plan; search it with a glob or a type that leaves the plan out, such as *.rs`);
  }
  // Searching one file it may read shows nothing reading it would not, such as the Risk lines in user-stories.md.
  const check = (at) => {
    if (tool === "Grep" && isPlan(policy.notRead, at)) return deny(`${at} is the product plan, which it judges the code without`);
    const readable = policy.read.some((each) => glob(each).test(at));
    const ok = readable || policy.search.some((dir) => dir === "**" || at === dir || at.startsWith(`${dir}/`));
    return ok ? null : deny(`search only in ${policy.search.join(", ") || "nothing"}, or in one file it may read, with that as the path`);
  };
  // A Glob may name its folder in the pattern, docs/app/test-data/**/*.md with no path: it searches that
  // folder, or the one file when the pattern has no wildcard. The pattern has passed the checks above.
  if (tool === "Glob" && args.pattern) {
    const parts = String(args.pattern).split("/");
    const wild = parts.findIndex((part) => /[*?[{]/.test(part));
    const lead = (wild < 0 ? parts : parts.slice(0, wild)).join("/");
    const narrowed = lead ? where(root, join(args.path ?? root, lead)) : null;
    if (inGit(narrowed)) return deny(`${narrowed} is git's own folder or in it, and its config can hold a token`);
    if (narrowed !== null && narrowed !== path && (path === "" || narrowed.startsWith(`${path}/`))) return check(narrowed);
  }
  return check(path);
}

/** WebFetch: only a host its policy lists, or any with "any". */
function fetchCall(args, policy, deny) {
  if (policy.web === "any") return null;
  if (!policy.web) return deny("it fetches nothing from the web");
  let host = "";
  try {
    host = new URL(args.url).hostname.toLowerCase();
  } catch {
    return deny(`${args.url} is not a web address`);
  }
  const ok = policy.web.some((domain) => host === domain || host.endsWith(`.${domain}`));
  return ok ? null : deny(`${host} is not an advisory or official source it may fetch`);
}

/** WebSearch: with a list of hosts, a search names its allowed_domains, each one of them; with "any", any search. */
function searchWeb(args, policy, deny) {
  if (!policy.web) return deny("it searches nothing on the web");
  if (policy.web === "any") return null;
  const given = Array.isArray(args.allowed_domains) ? args.allowed_domains.map((d) => String(d).toLowerCase()) : [];
  if (!given.length) return deny(`a search names its sources in allowed_domains, from ${policy.web.join(", ")}`);
  const off = given.find((d) => !policy.web.some((domain) => d === domain || d.endsWith(`.${domain}`)));
  return off ? deny(`${off} is not an advisory or official source it may search`) : null;
}

/** The scripts e2e.evals lets the tester eval, or null when the project sets none; a value of another kind blocks. */
function evalsOf(config) {
  const evals = config.e2e?.evals;
  if (evals === undefined || evals === null) return null;
  if (!Array.isArray(evals) || evals.some((each) => typeof each !== "string")) throw new Error("e2e.evals is not a list of scripts");
  return evals;
}

/** Why a guarded agent's tool call is denied, or null: each tool's own check, chosen here. */
export function decide(input, root, config) {
  const name = agentName(input);
  if (!name || !GUARDED.includes(name)) return null;
  if (config.hooks?.blindness === false) return null;
  const policy = policyFor(name, config);
  const tool = input.tool_name;
  const args = input.tool_input ?? {};
  const deny = (why) => `${name} is blind (W-08): ${why}.`;
  if (policy.tools && !policy.tools.includes(tool)) return deny(`it uses no tool but ${policy.tools.join(", ")}`);
  if (["Edit", "Write", "NotebookEdit", "MultiEdit"].includes(tool)) return deny("it never edits a file");
  if (tool === "Read") return readCall(args, root, policy, deny);
  if (tool === "Grep" || tool === "Glob") return searchCall(tool, args, root, policy, deny);
  if (tool === "Bash") {
    if (policy.bash !== "e2e") return deny("it runs no commands");
    const why = e2eCommand(args.command, root, policy.search, evalsOf(config));
    return why ? deny(why) : null;
  }
  if (tool === "WebFetch") return fetchCall(args, policy, deny);
  if (tool === "WebSearch") return searchWeb(args, policy, deny);
  return null;
}

/**
 * Whether `dir` is a linked worktree of the repository whose git folder is `repoGit`. Its .git is a file, "gitdir:
 * <repo>/.git/worktrees/<name>", relative to the worktree when git writes it so (worktree.useRelativePaths), and that
 * folder's own gitdir file leads back to it, as git checks. A submodule's .git names <repo>/.git/modules/<name>, and a
 * .git file a fixture or a tool wrote has no way back: neither is the project, and its config never sets the policy.
 */
function isWorktree(dir, repoGit, real) {
  const link = join(dir, ".git");
  const given = existsSync(link) && statSync(link).isFile() ? /^gitdir:\s*(.+)$/m.exec(readFileSync(link, "utf8"))?.[1]?.trim() : null;
  if (!given) return false;
  const gitdir = nodePath.resolve(dir, given);
  if (basename(dirname(gitdir)) !== "worktrees" || real(dirname(dirname(gitdir))) !== real(repoGit)) return false;
  const back = join(gitdir, "gitdir");
  if (!existsSync(back)) return false;
  return real(nodePath.resolve(gitdir, readFileSync(back, "utf8").trim())) === real(link);
}

/**
 * The project the call works in. Claude Code's CLAUDE_PROJECT_DIR names the
 * main checkout even in a chunk worktree, which put every worktree file
 * outside the root. So the root is the nearest folder up from the call's cwd
 * that is the project itself or a git worktree of the same repository, and
 * has a .workflow/config.json. Any other folder's config, a parent's or a
 * fixture's, never sets the guard's policy.
 */
export function rootOf(cwd, projectDir = "") {
  if (!projectDir) return cwd || process.cwd();
  const real = (p) => { try { return realpathSync(p); } catch { return nodePath.normalize(p); } };
  const project = real(projectDir);
  const repoGit = join(project, ".git");
  for (let dir = cwd ? real(cwd) : ""; dir; ) {
    if (existsSync(join(dir, ".workflow", "config.json"))) {
      if (dir === project) return dir;
      if (isWorktree(dir, repoGit, real)) return dir;
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return projectDir;
}

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const input = JSON.parse(raw);
  const name = agentName(input);
  // Most calls are the main session's or an unguarded agent's: decide them before anything can fail, and before any
  // file is read, as docs/performance/hot-paths.md budgets and features/guard/test/unguarded.test.mjs holds.
  if (!name || !GUARDED.includes(name)) return;
  const root = rootOf(input.cwd, process.env.CLAUDE_PROJECT_DIR);
  const file = join(root, ".workflow", "config.json");
  let config;
  try {
    config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  } catch (error) {
    throw new Error(`.workflow/config.json is not valid JSON (${error.message}); fix it, and the guard reads it again`, { cause: error });
  }
  const why = decide(input, root, config);
  if (why) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: why } }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Exit 2 blocks the call on any Claude Code build, with or without onFailure: block. No await at the top, so the
  // registry's hook() can require a hook file whose imports reach this one.
  main().catch((error) => {
    process.stderr.write(`The blind agents' guard failed, so the call is blocked: ${error.message}\n`);
    process.exit(2);
  });
}
