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
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import nodePath, { dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

/** The agents this guards, by name without the plugin prefix. */
export const GUARDED = ["e2e-tester", "test-data-designer", "screen-reader", "code-reviewer", "feedback-reader"];

/** The one file the feedback reader reads: the board comments `wf board feedback --brief` wrote (SB-3). */
export const FEEDBACK_FILE = ".cache/board/feedback.json";

/** Hosts the code reviewer may fetch when the config names none: advisory and official sources only. */
export const WEB_DOMAINS = [
  "osv.dev",
  "github.com",
  "nvd.nist.gov",
  "rustsec.org",
  "crates.io",
  "docs.rs",
  "npmjs.com",
  "www.npmjs.com",
  "registry.npmjs.org",
  "pypi.org",
];

/**
 * File names that may hold a secret, in every folder: the one list. The guard
 * denies them to blind agents on every file tool, and `wf ai:sync` writes them
 * as deny rules for Claude Code's settings and OpenCode's agents (W-11).
 */
export const SECRET_GLOBS = [".env", ".env.*", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore", "id_rsa*", "id_ed25519*", "id_ecdsa*", ".npmrc", ".netrc", ".git-credentials", ".pgpass", "credentials.json", "*.tfstate", "*.tfstate.*", "*.tfplan"];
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

const secretGlob = (pattern) => {
  const key = `s:${pattern}`;
  if (!globs.has(key)) globs.set(key, new RegExp(glob(pattern).source, "i"));
  return globs.get(key);
};

/**
 * Whether a path's file name is one SECRET_GLOBS names: whatever its case, and
 * as Windows would open it, so .ENV, server.pem., and .env::$DATA are .env and
 * server.pem there. On Linux that refuses a few more names, never fewer.
 */
export function isSecret(path) {
  // A Windows path names its file after a \\ as well as a /.
  const name = String(path ?? "").split(/[\\/]/).pop();
  return [name, windowsName(name)].some((each) => SECRET_GLOBS.some((pattern) => secretGlob(pattern).test(each)));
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

const SECRET_NAMES = [".env", ".env.local", "server.pem", "server.key", "cert.p12", "cert.pfx", "release.jks", "app.keystore", "id_rsa", "id_rsa.pub", "id_ed25519", "id_ecdsa", ".npmrc", ".netrc", ".git-credentials", ".pgpass", "credentials.json", "terraform.tfstate", "terraform.tfstate.backup", "dev.tfplan"];
const PLAIN_NAMES = ["a.rs", "main.mjs", "README.md", "notes.txt", "Cargo.toml", "data.csv", "shot.png", "main.tf", "dev.tfvars"];

/**
 * Why a Glob pattern or a Grep glob is refused, or null (SEC-082): it may not
 * leave its folder, and it may not pick out the files SECRET_GLOBS names. A
 * pattern that matches ordinary files as well, such as *, is left to the folder check.
 */
export function patternProblem(pattern) {
  if (pattern === undefined || pattern === null || pattern === "") return null;
  const text = String(pattern);
  if (isAbsolute(text) || text.startsWith("~")) return `the pattern ${text} starts outside the folder`;
  for (const alt of braces(text)) {
    if (alt.split("/").includes("..")) return `the pattern ${text} climbs out of the folder`;
    const name = searchGlob(alt.split("/").pop());
    if (SECRET_NAMES.some((file) => name.test(file)) && !PLAIN_NAMES.some((file) => name.test(file))) return `the pattern ${text} picks out files that may hold a secret`;
  }
  return null;
}

/**
 * The product plan, as globs from the project root: the stories, the flows, the frames and their pictures, the
 * test-data specs, and research notes, from the config with the kit's defaults where it sets none.
 */
function planFiles(config, docs) {
  const design = config.design ?? {};
  return [
    ...(config.stories?.files ?? ["docs/app/user-stories.md", "docs/plugins/*/user-stories.md"]),
    "**/user-stories.md", "**/user-flows.md",
    ...docs(["test-data/**"]),
    `${design.frames ?? "docs/design/frames"}/**`,
    `${design.review ?? "docs/design/review"}/**`,
    "docs/research/**",
  ];
}

/** What each agent may read, as globs from the project root, and whether it may search a folder. */
export function policies(config) {
  const areas = (config.areas ?? []).filter((area) => area.docs);
  const docs = (names) => areas.flatMap((area) => names.map((name) => `${area.docs}/${name}`));
  const e2eReads = config.e2e?.reads ?? [];
  const testdataReads = config.testdata?.reads ?? [];
  return {
    "e2e-tester": {
      read: [...docs(["overview.md", "user-stories.md", "user-flows.md", "design/screens.md", "test-data/**"]), ...e2eReads, ".cache/e2e/**"],
      search: [...docs(["test-data"]), ".cache/e2e"],
      bash: "e2e",
      web: false,
    },
    "test-data-designer": {
      read: [".workflow/config.json", `${config.docs?.workflow ?? "docs/workflow"}/test-data-formats.md`, ...docs(["overview.md", "user-stories.md", "user-flows.md", "test-data/**"]), ...testdataReads],
      search: docs(["test-data"]),
      bash: false,
      web: "any",
    },
    "screen-reader": { read: [".cache/screens/**"], search: [], bash: false, web: false },
    // It judges the code against the rubric, never against the plan, so the plan's files are not among what it reads.
    "code-reviewer": { read: ["**"], notRead: planFiles(config, docs), search: ["**"], bash: false, web: config.review?.webDomains?.length ? config.review.webDomains : WEB_DOMAINS },
    // It reads outside text, the board's comments, so it holds no other tool (SEC-MODEL): one file, and nothing else.
    "feedback-reader": { read: [FEEDBACK_FILE], search: [], bash: false, web: false, tools: ["Read"] },
  };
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

/** Whether a Bash command is one the e2e tester may run, or why not. `search` is the folders it may search. */
export function e2eCommand(command, root, search = [".cache/e2e"]) {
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
 * A program's full path on Windows from PATH alone: only absolute folders,
 * never the current one, with each PATHEXT ending. Null when it is not there.
 * Windows looks for a bare name in the folder it runs it in first, the
 * project's. The kit's lib takes it from here, as this folder holds nothing of
 * the lib.
 */
export function onWindowsPath(name, env = process.env, exists = existsSync) {
  const folders = (env.PATH ?? env.Path ?? "").split(";").filter((folder) => /^[A-Za-z]:[\\/]/.test(folder));
  const endings = (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean);
  for (const folder of folders) for (const ending of endings) {
    const file = nodePath.win32.join(folder, `${name}${ending}`);
    if (exists(file)) return file;
  }
  return null;
}

/** git as a program: git on Linux and macOS; on Windows the git on PATH by its full path, and none stops rather than run the bare name. */
export function gitProgram({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (platform !== "win32") return "git";
  const git = onWindowsPath("git", env, exists);
  if (!git) throw new Error("no git found on PATH: install Git for Windows");
  return git;
}

/**
 * The files a search of `folder` would read that SECRET_GLOBS names: those git
 * lists there, tracked or not, less what it ignores, as ripgrep reads them.
 * A Grep `glob` narrows them; a `type` reads only that language's files.
 */
const gitFiles = (root) => (dir) => execFileSync(gitProgram(), ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", dir || "."], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
export function secretsUnder(root, folder, { glob: pattern, type } = {}, list = gitFiles(root)) {
  if (type) return [];
  return narrowed(list(folder).filter((path) => isSecret(path)), pattern);
}

/**
 * The files `found` a Grep `glob` leaves in: each name matched as ripgrep matches a glob with no slash. A glob that
 * starts with ! is one ripgrep reads as "leave these out", so it leaves in every file it does not name.
 */
function narrowed(found, pattern) {
  if (!pattern) return found;
  const text = String(pattern);
  const out = text.startsWith("!");
  const names = braces(out ? text.slice(1) : text).map((alt) => searchGlob(alt.split("/").pop()));
  const named = (path) => names.some((name) => name.test(path.split("/").pop()));
  return found.filter((path) => named(path) !== out);
}

// A Grep `type` reads one language's files; the plan is Markdown, HTML, and pictures, which these types read.
const PLAN_TYPES = { md: ["md", "markdown", "mdx"], markdown: ["md", "markdown", "mdx"], html: ["html", "htm"] };
/** The plan's files a search of `folder` would print lines from, as secretsUnder finds secret ones. */
export function planUnder(root, folder, { glob: pattern, type } = {}, notRead = [], list = gitFiles(root)) {
  const plan = list(folder).filter((path) => isPlan(notRead, path));
  if (type) return plan.filter((path) => (PLAN_TYPES[type] ?? [type]).includes(path.split(".").pop().toLowerCase()));
  return narrowed(plan, pattern);
}

/**
 * Where a path a tool names leads, or why it is refused: outside the
 * project, out of it through a link, or a file that may hold a secret. The
 * one check Read, Grep, and Glob share (TB-10). Gives { path } or { why }.
 */
function pathCheck(root, given) {
  if (inside(root, given) === null) return { why: `${given} is outside the project` };
  // Where the path leads, through any link, is what is read (SEC-082).
  const path = where(root, given);
  if (path === null) return { why: `${given} leads outside the project` };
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
    // One listing of the folder serves both checks.
    const files = gitFiles(root)(path);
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

/** Why a guarded agent's tool call is denied, or null: each tool's own check, chosen here. */
export function decide(input, root, config) {
  const name = agentName(input);
  if (!name || !GUARDED.includes(name)) return null;
  if (config.hooks?.blindness === false) return null;
  const policy = policies(config)[name];
  const tool = input.tool_name;
  const args = input.tool_input ?? {};
  const deny = (why) => `${name} is blind (W-08): ${why}.`;
  if (policy.tools && !policy.tools.includes(tool)) return deny(`it uses no tool but ${policy.tools.join(", ")}`);
  if (["Edit", "Write", "NotebookEdit", "MultiEdit"].includes(tool)) return deny("it never edits a file");
  if (tool === "Read") return readCall(args, root, policy, deny);
  if (tool === "Grep" || tool === "Glob") return searchCall(tool, args, root, policy, deny);
  if (tool === "Bash") {
    if (policy.bash !== "e2e") return deny("it runs no commands");
    const why = e2eCommand(args.command, root, policy.search);
    return why ? deny(why) : null;
  }
  if (tool === "WebFetch") return fetchCall(args, policy, deny);
  if (tool === "WebSearch") return searchWeb(args, policy, deny);
  return null;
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
      // A worktree's .git is a file: "gitdir: <repo>/.git/worktrees/<name>".
      const link = join(dir, ".git");
      const gitdir = existsSync(link) && statSync(link).isFile() ? /^gitdir:\s*(.+)$/m.exec(readFileSync(link, "utf8"))?.[1]?.trim() : null;
      if (gitdir && real(join(gitdir, "..", "..")) === real(repoGit)) return dir;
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
  // Most calls are the main session's or an unguarded agent's: decide them before anything can fail.
  if (!name || !GUARDED.includes(name)) return;
  const root = rootOf(input.cwd, process.env.CLAUDE_PROJECT_DIR);
  const file = join(root, ".workflow", "config.json");
  let config = {};
  try {
    config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  } catch (error) {
    throw new Error(`.workflow/config.json is not valid JSON (${error.message}); fix it, and the guard reads it again`);
  }
  const why = decide(input, root, config);
  if (why) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: why } }));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Exit 2 blocks the call on any Claude Code build, with or without onFailure: block.
  await main().catch((error) => {
    process.stderr.write(`The blind agents' guard failed, so the call is blocked: ${error.message}\n`);
    process.exit(2);
  });
}
