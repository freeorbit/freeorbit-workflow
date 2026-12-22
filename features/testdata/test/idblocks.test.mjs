// The IDs wf testdata budget reserves for the designer, on a real origin.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { idBlocks } from "../lib/idblocks.mjs";

const config = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }] });
const NEXT = { R: "R-GM-13", G: "G-GM-01", DS: "DS-GM-04" };

test("a run of each is reserved, what is left is given again, and another checkout gets the next", () => {
  const top = mkdtempSync(join(tmpdir(), "wf-idblocks-"));
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git(top, "init", "-q", "--bare", "origin.git");
  for (const name of ["one", "two"]) git(top, "clone", "-q", "origin.git", name);
  const [one, two] = [join(top, "one"), join(top, "two")];
  const spec = (rules) => {
    mkdirSync(join(one, "docs/uplink/test-data"), { recursive: true });
    writeFileSync(join(one, "docs/uplink/test-data/rules.md"), rules.map((n) => `| R-GM-${n} | A rule |\n`).join(""));
  };
  const first = { R: "R-GM-13 to R-GM-32", G: "G-GM-01 to G-GM-10", DS: "DS-GM-04 to DS-GM-13" };
  assert.deepEqual(idBlocks(one, config, "GM", NEXT), { block: first, next: {} });
  assert.deepEqual(idBlocks(one, config, "GM", NEXT), { block: first, next: {} }, "a second look takes no more");
  assert.deepEqual(idBlocks(two, config, "GM", NEXT).block.R, "R-GM-33 to R-GM-52");
  spec([13, 14, 15]);
  assert.equal(idBlocks(one, config, "GM", { ...NEXT, R: "R-GM-16" }).block.R, "R-GM-16 to R-GM-32", "what the run has left");
  spec([13, 14, 15, 27]);
  assert.deepEqual(idBlocks(one, config, "GM", { ...NEXT, R: "R-GM-28" }).block, { ...first, R: "R-GM-53 to R-GM-72" }, "too few left, so a new run, past the other checkout's");
  git(one, "remote", "set-url", "origin", join(top, "gone.git"));
  spec([13, 14, 15, 27, 70]);
  const { block, next } = idBlocks(one, config, "GM", { ...NEXT, R: "R-GM-71" });
  assert.deepEqual([block, next], [{ G: first.G, DS: first.DS }, { R: "R-GM-73" }], "out of reach, a kind with a good run keeps it");
});

test("with no origin the designer is given the next one of each, and nothing is kept", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-idblocks-none-"));
  assert.deepEqual(idBlocks(root, config, "GM", NEXT), { block: {}, next: NEXT });
  assert.ok(!existsSync(join(root, ".cache")));
});
