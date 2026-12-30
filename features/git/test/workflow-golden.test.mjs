import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { githubFiles } from "../lib/github.mjs";

// Each generated workflow, held to the bytes v2.16.4 wrote before the review's and the board's workflows moved into
// their features: a project that syncs after an upgrade sees no change. WF_GOLDEN=write writes the files anew, for a
// change meant to show in every project, and the diff of the fixtures shows what it is.
const GOLDEN = fileURLToPath(new URL("./fixtures/workflows/", import.meta.url));
const roots = [];
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

/** A project with `files` in it, and the kit at 2.14.0 pinned by its lockfile's commit. */
function project(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "wf-golden-"));
  roots.push(root);
  const all = {
    "package-lock.json": JSON.stringify({ packages: { "node_modules/freeorbit-workflow": { resolved: "git+ssh://git@github.com/freeorbit/freeorbit-workflow.git#8941425a4ee228c84f202e9111efedb8f71988b2" } } }),
    "node_modules/freeorbit-workflow/package.json": JSON.stringify({ version: "2.36.0" }),
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

const config = (more) => merge(DEFAULTS, { people: [{ name: "Ana", handle: "ana", roles: ["owner", "reviewer"] }], team: "team", ...more });
const GROUPS = {
  checkWorkflow: true,
  check: {
    command: "npx wf check",
    setup: ["pnpm install --frozen-lockfile"],
    groups: { web: { setup: ["npx playwright install chromium"], cache: ["cargo"] }, analysis: { apt: ["tesseract-ocr", "qpdf"], aptCache: true, timeout: 30 } },
  },
};
const STEPS = { steps: [{ name: "docs", command: "a" }, { name: "web", command: "b", group: "web", paths: ["web/**"] }, { name: "analysis", command: "c", group: "analysis" }] };

/** [fixture, the file it is, the project's files, its config]. */
const CASES = [
  ["review-gate", ".github/workflows/review.yml", {}, config({ review: { gates: { pr: "deep" } } })],
  ["review-comment", ".github/workflows/review.yml", {}, config({ review: { prComment: true } })],
  ["review-both", ".github/workflows/review.yml", {}, config({ review: { gates: { pr: "light" }, prComment: true } })],
  ["review-summary", ".github/workflows/review-summary.yml", {}, config({ review: { summaryPage: true }, design: { base: "trunk" } })],
  ["board-npm", ".github/workflows/board-sync.yml", {}, config({ board: { boardId: "42" } })],
  ["board-pulls", ".github/workflows/board-sync.yml", {}, config({ board: { boardId: "42", show: { pullRequests: true } } })],
  ["board-pnpm", ".github/workflows/board-sync.yml", { "pnpm-lock.yaml": "", "package.json": JSON.stringify({ packageManager: "pnpm@10.4.1+sha512.abc" }) }, config({ board: { boardId: "42" } })],
  ["board-own", ".github/workflows/board-sync.yml", {}, config({ board: { boardId: "42", branch: "trunk", environment: "client-board", tokenEnv: "BOARD_TOKEN" }, github: { check: { setup: ["corepack enable", "pnpm install --frozen-lockfile"] } } })],
  ["track", ".github/workflows/track.yml", {}, config({ github: { prTemplate: true, checkWorkflow: true, check: { command: "npx wf check" } } })],
  ["check-plain", ".github/workflows/check.yml", {}, config({ github: { checkWorkflow: true, check: { command: "npx wf check", setup: ["npm ci"] } } })],
  ["check-groups", ".github/workflows/check.yml", { "Cargo.toml": "" }, config({ github: GROUPS, check: STEPS, design: { base: "main" } })],
];

test("each generated workflow is byte for byte the one the kit wrote before its feature's hook held it", () => {
  for (const [name, path, files, settings] of CASES) {
    const [, enabled, text] = githubFiles(project(files), settings).find(([file]) => file === path);
    assert.equal(enabled, true, `${name}: ${path} is on`);
    const golden = join(GOLDEN, `${name}.yml`);
    if (process.env.WF_GOLDEN === "write") {
      mkdirSync(GOLDEN, { recursive: true });
      writeFileSync(golden, text());
    }
    assert.equal(text(), readFileSync(golden, "utf8"), `${name}: ${path} changed`);
  }
});
