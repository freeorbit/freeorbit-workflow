import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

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
  const has = (path) => existsSync(new URL(`../${path}`, import.meta.url));
  // Every part is in features/ now. Claude Code copies the whole repository, so plugins/ must track nothing, and no part keeps a manifest of its own.
  const tracked = execFileSync("git", ["ls-files", "plugins"], { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8" });
  assert.equal(tracked, "", "plugins/ tracks no file");
  const features = readdirSync(new URL("../features/", import.meta.url)).sort();
  assert.deepEqual(features.filter((id) => has(`features/${id}/.claude-plugin`)), [], "no folder keeps a manifest of its own");
  // A new skill folder or agent the manifest leaves out would never load in Claude Code.
  assert.deepEqual(own.skills, features.filter((id) => has(`features/${id}/skills`)).map((id) => `./features/${id}/skills`));
  const agents = features.flatMap((id) => (has(`features/${id}/agents`) ? readdirSync(new URL(`../features/${id}/agents/`, import.meta.url)).filter((file) => file.endsWith(".md")).sort().map((file) => `./features/${id}/agents/${file}`) : []));
  assert.deepEqual(own.agents, agents);
  assert.ok(has(own.hooks.slice(2)), "the guard's hooks file is where the manifest says");
  assert.match(readFileSync(new URL(`../${own.hooks.slice(2)}`, import.meta.url), "utf8"), /\$\{CLAUDE_PLUGIN_ROOT\}\/features\/guard\/guard\.mjs/);
});

test("what the root plugin puts on every machine stays small: bin/ holds only wf.mjs, and the package nothing to install or run", () => {
  // Claude Code copies the whole repository as the plugin, puts bin/ first on its Bash PATH, and installs a package's
  // dependencies into the copy, so a second file in bin/ or a dependency would reach every project unseen.
  assert.deepEqual(readdirSync(new URL("../bin/", import.meta.url)), ["wf.mjs"]);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies", "bundleDependencies"]) assert.equal(pkg[key], undefined, key);
  for (const script of ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack"]) assert.equal(pkg.scripts?.[script], undefined, script);
});

