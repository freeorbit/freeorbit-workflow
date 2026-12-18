// The kit's own facts that several tests share: the folders of code it ships, worked out once from package.json, so a
// folder added there, such as features/, is held by every test that lists the kit's code; and a scratch project to run
// wf in.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const KIT = fileURLToPath(new URL("../../", import.meta.url));

/** The folders package.json ships that hold code: each that git tracks a .mjs or .js file in. */
export function codeFolders() {
  const pkg = JSON.parse(readFileSync(new URL("package.json", `file://${KIT}`), "utf8"));
  const tracked = execFileSync("git", ["ls-files"], { cwd: KIT, encoding: "utf8" }).split("\n");
  return pkg.files.filter((entry) => tracked.some((file) => file.startsWith(`${entry}/`) && /\.m?js$/.test(file))).sort();
}

/** A scratch git project with the given config, and wf to run in it as a person would. */
export function scratchProject(config = { project: "P", areas: [{ id: "app", prefix: "APP", docs: "docs/app" }] }) {
  const root = mkdtempSync(join(tmpdir(), "wf-cli-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify(config));
  const wf = (...args) => spawnSync(process.execPath, [join(KIT, "bin/wf.mjs"), ...args], { cwd: root, encoding: "utf8" });
  return { root, wf };
}
