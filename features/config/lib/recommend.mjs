// What the settings page recommends in this project, by a few plain rules over
// its config and its files, read here and nowhere else: each a value, why, and
// where that was seen. A setting with nothing to go on gets none, and none asks
// for a lighter check than the project has (docs/features/settings-page.md).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { hookRunner } from "../../setup/lib/survey.mjs";
import { git } from "../../../shared/process.mjs";
import { projectReader } from "./config.mjs";
import { featuresOn } from "./switches.mjs";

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
  const entries = (part) => { for (const found of part.matchAll(/["']([^"']*)["']/g)) out.push(...NAME.exec(found[1])?.slice(1) ?? []); };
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
    const head = line.trim();
    if (/^\[+[^[\]]/.test(head) && head.endsWith("]")) {
      table = head.replaceAll(/^\[+/g, "").split("]")[0];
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

/** What the project does not have yet: `settings`, what to say of each that does nothing without it, and `cargo`, whether there is no Cargo.toml at its root. */
export function lacksIn(root) {
  const locked = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"].some((file) => existsSync(join(root, file)) && readFileSync(join(root, file), "utf8").includes("/freeorbit-workflow"));
  const words = "It is not on GitHub until the kit is in this project's lockfile, which it is not yet. Install the project's packages, then ask the agent to add it.";
  return { settings: locked ? {} : Object.fromEntries(["review.gates.pr", "review.prComment", "review.summaryPage"].map((path) => [path, words])), cargo: !existsSync(join(root, "Cargo.toml")) };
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

  // The project's own scripts that check it, which none of its checks runs yet.
  const steps = Array.isArray(config.check?.steps) ? config.check.steps : [];
  const { scripts = {} } = json(read, "package.json");
  const script = [["pnpm-lock.yaml", "pnpm"], ["yarn.lock", "yarn"], ["bun.lock", "bun run"], ["bun.lockb", "bun run"]].find(([file]) => has(file))?.[1] ?? "npm run";
  const checks = ["test", "lint", "typecheck"].filter((name) => typeof scripts?.[name] === "string" && !/no test specified/.test(scripts[name]) && !steps.some((step) => step?.name === name || new RegExp(`\\b${name}\\b`).test(step?.command ?? "")));
  if (checks.length && steps.every((step) => /\bdoc:check\b/.test(step?.command ?? ""))) say("check.steps", [...steps, ...checks.map((name) => ({ name, command: `${script} ${name}` }))], `package.json has ${checks.length === 1 ? "a script" : "scripts"} for ${checks.join(" and ")}, and no check runs ${checks.length === 1 ? "it" : "them"}, so work that breaks ${checks.length === 1 ? "it" : "them"} can be called finished.`);
  if (Array.isArray(config.scopes) && !config.scopes.includes("release") && featuresOn(config, root).has("release")) say("scopes", [...config.scopes, "release"], "Releases is on, and its branch starts with release, which git refuses while the word is not here.");
  if (several && ["off", "light"].includes(config.review.gates.pr)) say("review.gates.pr", "light", "Without it, small changes made outside planned work get no review, and several people work here. Each review uses your AI plan.");
  if (several) say("review.prComment", true, "Teammates then see what the review found without opening its files.");
  const missing = engines(read).filter(([engine]) => !config.review.dataEngines.includes(engine));
  if (missing.length) say("review.dataEngines", [...config.review.dataEngines, ...missing.map(([engine]) => engine)], "Your project uses it, and reviews then also look for the mistakes special to it.", `Seen in ${[...new Set(missing.map(([, file]) => file))].join(" and ")}`);

  const packages = npmPackages(read);
  const web = packages.find((name) => ["next", "vite", "react-dom", "vue", "svelte", "@angular/core", "astro"].includes(name));
  // A desktop app, set up here already or anywhere in the project, is not a website, whatever its pages are made with.
  const desktop = config.app.binary || config.app.bundleId || config.app.build || packages.some((name) => name === "electron" || name.startsWith("@tauri-apps/")) || tracked("*tauri.conf.json").length;
  if (web && !desktop) say("app.kind", "web", "This is a website, and an agent cannot start it while a desktop app is picked here.", `package.json has ${web}, and no desktop app was found`);
  const address = config.app.web?.url ? null : webAddress(root, read);
  if (address) say("app.web.url", address.value, address.why, address.from);
  if (config.app.doc && Array.isArray(config.e2e.reads) && !config.e2e.reads.length) say("e2e.reads", [config.app.doc], "Besides your stories and test data, the testing agent reads only the docs listed here. This one says how to run your app.", "It is your app-testing doc");

  if (Array.isArray(config.ai?.tools) && config.ai.tools.includes("opencode") && config.ai.tools.length > 1 && !has(".opencode") && !has("opencode.json")) say("ai.tools", config.ai.tools.filter((tool) => tool !== "opencode"), "OpenCode is another AI coding tool. Nothing here shows that anyone uses it, and leaving it out keeps its files away.", "No OpenCode files were found here");
  const runner = config.hooks.chain ? null : hookRunner(root, git(root, ["config", "core.hooksPath"], { quiet: true }).trim());
  if (runner?.chain) say("hooks.chain", runner.chain, "Your project uses these git hooks today. The kit's hooks replace them unless they are named here.", `Found ${runner.found}`);

  const { github } = config;
  if (github.public && (github.checkWorkflow || !has(".github/workflows/check.yml"))) say("github.checkWorkflow", true, "Each pull request is then checked by itself, and for a public repository GitHub does it free.");
  if (several && (github.prTemplate || !own("pull_request_template.md", "pull_request_template"))) say("github.prTemplate", true, "Each pull request then lists the questions that must be answered before it is merged, for the team to see.");
  const reviewers = people.filter((person) => person.handle && [person.roles].flat().includes("reviewer"));
  if (reviewers.length > 1 && (github.codeowners || !own("codeowners")) && (github.public || github.plan !== "free")) say("github.codeowners", true, "GitHub then asks the right person to review, so nobody has to remember to.", `${reviewers.length} reviewers have a GitHub name`);
  if (has(".github/workflows") && (github.dependabot || !own("dependabot.yml", "dependabot.yaml", "renovate.json", "renovate.json5", ".renovaterc", ".renovaterc.json"))) say("github.dependabot", true, "The kit keeps each GitHub Action at one exact version. GitHub then opens a pull request when a newer one is out.", "There are workflows in .github");
  return out;
}
