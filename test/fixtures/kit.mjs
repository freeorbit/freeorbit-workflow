// The kit's own facts that several tests share: the folders of code it ships, worked out once from package.json, so a
// folder added there, such as features/, is held by every test that lists the kit's code.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const KIT = fileURLToPath(new URL("../../", import.meta.url));

/** The folders package.json ships that hold code: each that git tracks a .mjs or .js file in. */
export function codeFolders() {
  const pkg = JSON.parse(readFileSync(new URL("package.json", `file://${KIT}`), "utf8"));
  const tracked = execFileSync("git", ["ls-files"], { cwd: KIT, encoding: "utf8" }).split("\n");
  return pkg.files.filter((entry) => tracked.some((file) => file.startsWith(`${entry}/`) && /\.m?js$/.test(file))).sort();
}
