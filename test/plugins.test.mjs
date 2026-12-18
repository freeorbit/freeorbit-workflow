import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../lib/config/config.mjs";
import { DEFAULTS } from "../lib/config/defaults.mjs";
import { doctorSteps } from "../lib/setup/doctor.mjs";
import { codeFolders } from "./fixtures/kit.mjs";
import { enabledKitPlugins, entriesOf, installedPlugins, pluginReport } from "../lib/setup/plugins.mjs";

const fixtures = fileURLToPath(new URL("./fixtures/claude/", import.meta.url));
const on = (...names) => ({ enabledPlugins: Object.fromEntries([...names.map((n) => [`${n}@freeorbit-workflow`, true]), ["other@elsewhere", true]]) });

test("each plugin's installs are read from an array or a single entry, a missing scope being the user's", () => {
  assert.deepEqual(entriesOf([{ scope: "project", version: "1" }]), [{ scope: "project", version: "1" }]);
  assert.deepEqual(entriesOf({ version: "1" }), [{ version: "1", scope: "user" }]);
  assert.deepEqual(entriesOf(undefined), []);
  assert.deepEqual(enabledKitPlugins({ enabledPlugins: { "core@freeorbit-workflow": true, "e2e@freeorbit-workflow": false, "x@y": true } }), ["core"]);
});

test("a plugin that is missing, or at another version than the pin, is named with the command that fixes it", () => {
  const report = installedPlugins("/projects/atlas", "v0.46.0", on("core", "review", "design", "e2e", "release"), join(fixtures, "v2"));
  assert.deepEqual(report.problems, [
    'first, the marketplace: claude plugin marketplace add "freeorbit/freeorbit-workflow#v0.46.0" --scope project',
    "core@freeorbit-workflow is 0.27.0 (project scope), the pin is v0.46.0: claude plugin update core@freeorbit-workflow --scope project",
    "design@freeorbit-workflow is 0.41.0 (local scope), the pin is v0.46.0: claude plugin update design@freeorbit-workflow --scope local",
    "e2e@freeorbit-workflow is turned on but not installed: claude plugin install e2e@freeorbit-workflow --scope project",
    "release@freeorbit-workflow is turned on but not installed: claude plugin install release@freeorbit-workflow --scope project",
  ]);
  assert.match(report.notes[0], /marketplace Claude Code knows is at v0\.41\.0, the pin is v0\.46\.0/);
});

test("the older file shape, one entry per plugin, counts as installed for the user", () => {
  const report = installedPlugins("/projects/atlas", "v0.46.0", on("core", "release"), join(fixtures, "v1"));
  assert.deepEqual(report, { problems: [], notes: [] });
});

test("with nothing to read, the check is skipped with the reason", () => {
  const empty = mkdtempSync(join(tmpdir(), "wf-claude-"));
  assert.match(installedPlugins("/p", "v0.46.0", on("core"), empty).skip, /no plugins\/installed_plugins.json/);
  assert.match(pluginReport({ root: "/p", tag: "v1.0.0", settings: null, installed: {} }).skip, /no kit plugin is turned on/);
  assert.match(pluginReport({ root: "/p", tag: null, settings: on("core"), installed: {} }).skip, /pins no tag/);
});

test("the doctor fails on wrong installs and lists each fix under its line, and skips without Claude Code", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-doctor-plugins-"));
  const { writeFileSync, mkdirSync } = await import("node:fs");
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ devDependencies: { "freeorbit-workflow": "git+https://github.com/freeorbit/freeorbit-workflow.git#v0.46.0" } }));
  writeFileSync(join(root, ".claude/settings.json"), JSON.stringify(on("e2e")));
  const project = { root, config: merge(DEFAULTS, {}), tracked: [], files: () => "" };
  const step = (dir, config = project.config) => doctorSteps(root, { ...project, config }, { claudeDir: dir }).find(([label]) => label.startsWith("Claude Code has"))[1]();
  const failed = step(join(fixtures, "v2"));
  assert.equal(failed.status, "FAIL");
  assert.equal(failed.note, "1 to install or update");
  assert.ok(failed.lines.some((line) => line.includes("claude plugin install e2e@freeorbit-workflow --scope project")));
  assert.equal(step(mkdtempSync(join(tmpdir(), "wf-none-"))).status, "SKIP");
  assert.equal(step(join(fixtures, "v2"), merge(DEFAULTS, { ai: { tools: ["opencode"] } })).note, "ai.tools has no claude");
});

test("the marketplace lists the one wf plugin at the package's version, and its manifest names every skill folder, agent, and the guard", () => {
  const at = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
  const { version } = at("package.json");
  const lock = at("package-lock.json");
  assert.equal(lock.version, version, "the lockfile is released with the package");
  assert.equal(lock.packages[""].version, version, "the lockfile's root package too");
  const [entry, ...more] = at(".claude-plugin/marketplace.json").plugins;
  assert.deepEqual(more, [], "one plugin");
  const own = at(".claude-plugin/plugin.json");
  assert.equal(entry.name, "wf");
  assert.equal(entry.source, "./", "the repository root is the plugin");
  assert.equal(own.name, entry.name, "the entry and the manifest share the name, as Claude Code needs");
  assert.equal(entry.version, version);
  assert.equal(own.version, version);
  assert.equal(entry.description, own.description);
  const plugins = readdirSync(new URL("../plugins/", import.meta.url));
  const has = (path) => existsSync(new URL(`../${path}`, import.meta.url));
  assert.deepEqual(plugins.filter((name) => has(`plugins/${name}/.claude-plugin`)), [], "no folder keeps a manifest of its own");
  // A new skill folder or agent the manifest leaves out would never load in Claude Code.
  const features = readdirSync(new URL("../features/", import.meta.url));
  const skillFolders = [...plugins.filter((name) => has(`plugins/${name}/skills`)).sort().map((name) => `./plugins/${name}/skills`), ...features.filter((id) => has(`features/${id}/skills`)).sort().map((id) => `./features/${id}/skills`)];
  assert.deepEqual(own.skills, skillFolders);
  const agentsIn = (top, names) => names.sort().flatMap((name) => (has(`${top}/${name}/agents`) ? readdirSync(new URL(`../${top}/${name}/agents/`, import.meta.url)).filter((file) => file.endsWith(".md")).sort().map((file) => `./${top}/${name}/agents/${file}`) : []));
  const agents = [...agentsIn("plugins", plugins), ...agentsIn("features", features)];
  assert.deepEqual(own.agents, agents);
  assert.ok(has(own.hooks.slice(2)), "the guard's hooks file is where the manifest says");
  assert.match(readFileSync(new URL(`../${own.hooks.slice(2)}`, import.meta.url), "utf8"), /\$\{CLAUDE_PLUGIN_ROOT\}\/plugins\/core\/hooks\/guard\.mjs/);
});

test("what the root plugin puts on every machine stays small: bin/ holds only wf.mjs, and the package nothing to install or run", () => {
  // Claude Code copies the whole repository as the plugin, puts bin/ first on its Bash PATH, and installs a package's
  // dependencies into the copy, so a second file in bin/ or a dependency would reach every project unseen.
  assert.deepEqual(readdirSync(new URL("../bin/", import.meta.url)), ["wf.mjs"]);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies", "bundleDependencies"]) assert.equal(pkg[key], undefined, key);
  for (const script of ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack"]) assert.equal(pkg.scripts?.[script], undefined, script);
});

test("the team server's image copies every folder of code the package ships", () => {
  // A folder of code left out of the image is an import that fails when the server starts.
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const docker = readFileSync(new URL("../templates/team-server/Dockerfile", import.meta.url), "utf8");
  // Worked out from what the package ships, so a new folder of code fails here until the image copies it.
  const code = codeFolders();
  assert.ok(code.includes("lib") && code.includes("shared"), code.join(", "));
  for (const folder of code) assert.match(docker, new RegExp(`^COPY ${folder} \\./${folder}$`, "m"), `${folder} is shipped but not copied into the image`);
});
