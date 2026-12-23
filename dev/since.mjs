#!/usr/bin/env node
// Writes the version each setting arrived in, features/config/lib/since.json:
// `node dev/since.mjs` adds each setting it lacks, at package.json's version,
// and takes out each the kit no longer has. A kit test fails until it is run.
// The version is bumped first: one that has its tag was released without them.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { ARRIVED, leaves } from "../features/config/lib/fresh.mjs";
import { git } from "../shared/process.mjs";

const FILE = new URL("../features/config/lib/since.json", import.meta.url);

/** The record brought up to `paths`, the settings there are: each it lacks at `version`, each gone taken out. */
export function brought(arrived, paths, version) {
  const known = new Set(Object.values(arrived).flat());
  const next = Object.fromEntries(Object.entries(arrived).map(([each, had]) => [each, had.filter((path) => paths.includes(path))]));
  const added = paths.filter((path) => !known.has(path));
  if (added.length) next[version] = [...(next[version] ?? []), ...added];
  return Object.fromEntries(Object.entries(next).filter(([, had]) => had.length).map(([each, had]) => [each, had.sort()]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const added = leaves().filter((path) => !Object.values(ARRIVED).flat().includes(path));
  if (added.length && git(fileURLToPath(new URL("..", import.meta.url)), ["tag", "--list", `v${version}`], { quiet: true }).trim()) {
    console.error(`v${version} is released, and did not have ${added.join(", ")}: run npm run bump first, then this again.`);
    process.exit(1);
  }
  const next = brought(ARRIVED, leaves(), version);
  const text = `{\n${Object.entries(next).map(([each, had]) => `  ${JSON.stringify(each)}: ${JSON.stringify(had)}`).join(",\n")}\n}\n`;
  const changed = text !== readFileSync(FILE, "utf8");
  if (changed) writeFileSync(FILE, text);
  console.log(changed ? "features/config/lib/since.json: written" : "Every setting has its version.");
}
