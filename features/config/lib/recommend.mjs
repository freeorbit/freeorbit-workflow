// What the settings page recommends in this project, by a few plain rules over
// its config and its files, read here and nowhere else: each a value, why, and
// where that was seen. A setting with nothing to go on gets none, and none asks
// for a lighter check than the project has (docs/features/settings-page.md).

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { hookRunner } from "../../setup/lib/survey.mjs";
import { git } from "../../../shared/process.mjs";
import { projectReader } from "./config.mjs";

/** The packages that are a database's driver, by the engine whose review rules they call for. */
const DRIVERS = {
  postgres: ["pg", "postgres", "psycopg", "psycopg2", "psycopg2-binary", "asyncpg", "tokio-postgres"],
  mysql: ["mysql", "mysql2", "pymysql", "mysqlclient"],
  mongodb: ["mongodb", "mongoose", "pymongo", "motor"],
  sqlite: ["better-sqlite3", "sqlite3", "rusqlite", "aiosqlite"],
};
const NAME = /^\s*["']?([A-Za-z0-9][A-Za-z0-9._-]*)/;

/** The packages package.json depends on, never a word of its scripts or keywords. */
const npmPackages = (read) => {
  const pkg = json(read, "package.json");
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies });
};
/** The packages a requirements file names, a line each, with no comment. */
const pipPackages = (text) => text.split("\n").flatMap((line) => NAME.exec(line.replace(/#.*/, ""))?.[1] ?? []);
/**
 * The packages a TOML manifest depends on: the keys of a table of dependencies, with the package one renames; the table
 * of a single one, such as [dependencies.pg]; and the entries of a list of them, such as project.dependencies. A list of
 * a package's own features is no list of packages.
 */
function tomlPackages(text) {
  const out = [];
  const entries = (part) => { for (const found of part.matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)[^"']*["']/g)) out.push(found[1]); };
  /** How many brackets a line leaves open, those in its words aside. */
  const opened = (part) => { const bare = part.replace(/"[^"]*"|'[^']*'/g, ""); return (bare.match(/[[{]/g) ?? []).length - (bare.match(/[\]}]/g) ?? []).length; };
  let table = "";
  let depth = 0;
  let listing = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/(^|\s)#.*/, "");
    if (depth > 0) {
      if (listing) entries(line);
      depth += opened(line);
      continue;
    }
    const head = /^\s*\[+(.+?)\]+\s*$/.exec(line);
    if (head) {
      table = head[1];
      const one = /dependencies\.["']?([\w-]+)["']?$/.exec(table);
      if (one) out.push(one[1]);
      continue;
    }
    const [, key, value] = /^\s*["']?([\w.-]+)["']?\s*=\s*(.*)$/.exec(line) ?? [];
    if (!key) continue;
    const packages = table.endsWith("dependencies");
    listing = value.startsWith("[") && (packages || table === "dependency-groups" || key.endsWith("dependencies"));
    if (listing) entries(value);
    else if (packages) out.push(key.split(".")[0]);
    const renamed = /(?:^|[{,\s])package\s*=\s*["']([\w-]+)["']/.exec(key === "package" ? `package = ${value}` : value);
    if (renamed && (packages || /dependencies\./.test(table))) out.push(renamed[1]);
    depth = opened(value);
  }
  return out;
}

/** Each engine a manifest names a driver of, with the first that does, as [engine, file]. */
function engines(read) {
  const packages = [["package.json", npmPackages(read)], ["requirements.txt", pipPackages(read("requirements.txt"))], ...["pyproject.toml", "Cargo.toml", "src-tauri/Cargo.toml"].map((file) => [file, tomlPackages(read(file))])];
  return Object.entries(DRIVERS).flatMap(([engine, drivers]) => {
    const found = packages.find(([, names]) => names.some((name) => drivers.includes(name.toLowerCase())));
    return found ? [[engine, found[0]]] : [];
  });
}

/** A file's JSON, {} for one that is missing or is not. */
function json(read, file) {
  try {
    return JSON.parse(read(file)) ?? {};
  } catch {
    return {};
  }
}

/** The address a web app's own development server answers at, when its files show the server and name no port; with what showed it. */
function webAddress(root, read) {
  const pkg = json(read, "package.json");
  const deps = new Set(npmPackages(read));
  const dev = String(pkg.scripts?.dev ?? "");
  if (/port|-p\b|https/i.test(dev)) return null;
  if (deps.has("next") && /\bnext\b/.test(dev)) return { value: "http://localhost:3000", why: "The Next.js development server answers here unless it is given another port.", from: "Its dev script names none" };
  const vite = filesIn(root).find((file) => /^vite\.config\.[cm]?[jt]s$/.test(file));
  if (vite && /\bvite\b/.test(dev) && !/\bport\b/.test(read(vite))) return { value: "http://localhost:5173", why: "Vite's development server answers here unless it is given another port.", from: `${vite} names none` };
  return null;
}

/** The names in a folder, none for one that is not there or is no folder. */
function filesIn(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

/** What is recommended in the project at `root`, by setting: { value, why, from }. */
export function recommendations(root, config) {
  const read = projectReader(root);
  const has = (path) => existsSync(join(root, path));
  const tracked = (glob) => git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "--", glob], { quiet: true }).split("\n").filter(Boolean);
  /** Whether the project has a file of its own by one of these names, in any case, in .github, the root, or docs. */
  const own = (...names) => ["", ".github", "docs"].some((dir) => filesIn(join(root, dir)).some((file) => names.includes(file.toLowerCase())));
  const people = (Array.isArray(config.people) ? config.people : []).filter((person) => person && typeof person === "object");
  const out = {};
  const several = config.team === "team";
  const say = (path, value, why, from = "") => { out[path] = { value, why, from }; };

  if (several && ["off", "light"].includes(config.review.gates.pr)) say("review.gates.pr", "light", "Small changes outside a chunk get no review otherwise, and several people make them here. It costs a model run for each.");
  if (several) say("review.prComment", true, "Someone other than the author reads the pull request, and would have to open the review's files to see what it found.");
  const missing = engines(read).filter(([engine]) => !config.review.dataEngines.includes(engine));
  if (missing.length) say("review.dataEngines", [...config.review.dataEngines, ...missing.map(([engine]) => engine)], "Its driver is a dependency, and without this, reviews use only the rules that fit any database.", `Seen in ${[...new Set(missing.map(([, file]) => file))].join(" and ")}`);

  const packages = npmPackages(read);
  const web = packages.find((name) => ["next", "vite", "react-dom", "vue", "svelte", "@angular/core", "astro"].includes(name));
  // A desktop app, set up here already or anywhere in the project, is not a website, whatever its pages are made with.
  const desktop = config.app.binary || config.app.bundleId || config.app.build || packages.some((name) => name === "electron" || name.startsWith("@tauri-apps/")) || tracked("*tauri.conf.json").length;
  if (web && !desktop) say("app.kind", "web", "An agent cannot start a website while this is the desktop setting.", `package.json names ${web}, and there is no Tauri app`);
  const address = config.app.web?.url ? null : webAddress(root, read);
  if (address) say("app.web.url", address.value, address.why, address.from);
  if (config.app.doc && Array.isArray(config.e2e.reads) && !config.e2e.reads.length) say("e2e.reads", [config.app.doc], "It holds the commands and stand-ins the tester needs, and the tester reads only the docs it is allowed.", "It is your app-testing doc");

  if (Array.isArray(config.ai?.tools) && config.ai.tools.includes("opencode") && config.ai.tools.length > 1 && !has(".opencode") && !has("opencode.json")) say("ai.tools", config.ai.tools.filter((tool) => tool !== "opencode"), "Nothing here shows that anyone uses OpenCode, and this would add its files to the repository.", "There is no .opencode folder or opencode.json");
  const runner = config.hooks.chain ? null : hookRunner(root, git(root, ["config", "core.hooksPath"], { quiet: true }).trim());
  if (runner?.chain) say("hooks.chain", runner.chain, "Your project uses these hooks already, and they stop running unless they are named here.", `Found ${runner.found}`);

  const { github } = config;
  if (github.public && (github.checkWorkflow || !has(".github/workflows/check.yml"))) say("github.checkWorkflow", true, "GitHub's standard runners are free for a public repository, so checking each pull request costs nothing.");
  if (several && (github.prTemplate || !own("pull_request_template.md", "pull_request_template"))) say("github.prTemplate", true, "It lists the answers a merge is waiting for, so teammates see them in the pull request.");
  const reviewers = people.filter((person) => person.handle && [person.roles].flat().includes("reviewer"));
  if (reviewers.length > 1 && (github.codeowners || !own("codeowners")) && (github.public || github.plan !== "free")) say("github.codeowners", true, "GitHub can ask the right reviewer without anyone remembering to.", `${reviewers.length} reviewers have a GitHub name`);
  if (has(".github/workflows") && (github.dependabot || !own("dependabot.yml", "dependabot.yaml", "renovate.json", "renovate.json5", ".renovaterc", ".renovaterc.json"))) say("github.dependabot", true, "The kit wants each GitHub Action pinned to a commit, so without this yours stay old until someone updates them.", "There are workflows in .github");
  return out;
}
