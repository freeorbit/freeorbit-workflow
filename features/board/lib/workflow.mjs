// The board-sync workflow, which `wf github sync` writes through the board's files.mjs, and the steps that install a
// project's packages in it.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseJson } from "../../config/lib/config.mjs";
import { ACTIONS, runs } from "../../git/lib/github-workflows.mjs";
import { MARK } from "../../git/lib/github-text.mjs";

/** The pnpm version package.json's packageManager names, such as "10.0.0", or null. */
function pnpmVersion(root) {
  try {
    const field = parseJson(readFileSync(join(root, "package.json"), "utf8")).packageManager;
    return String(field ?? "").match(/^pnpm@(\d+\.\d+\.\d+)(?:[+-]|$)/)?.[1] ?? null;
  } catch {
    return null;
  }
}

const NO_PNPM = 'package.json: a pnpm project needs packageManager, such as "pnpm@10.0.0", so the board-sync workflow installs that pnpm and no other';

/**
 * The steps that install a project's packages, from its lockfile, for a
 * workflow with no `github.check.setup`: `npm ci` needs a package-lock.json,
 * which a pnpm project such as Atlas NX has none of (2026-11-11). pnpm is the
 * version packageManager names, never the newest (SEC-080).
 */
export function installSteps(root) {
  const has = (file) => existsSync(join(root, file));
  if (has("pnpm-lock.yaml")) {
    const version = pnpmVersion(root);
    if (!version) throw new Error(NO_PNPM);
    return [`npm install --global pnpm@${version}`, "pnpm install --frozen-lockfile"];
  }
  if (has("yarn.lock")) return ["corepack enable", "yarn install --frozen-lockfile"];
  if (has("package-lock.json") || has("npm-shrinkwrap.json")) return ["npm ci"];
  return ["npm install"];
}

/** The board-sync workflow: `wf board sync` on each push to board.branch, with the token only from the board environment, only in its step. */
export function boardWorkflow(config, root) {
  const { branch, environment, tokenEnv } = config.board;
  const pulls = config.board.show.pullRequests;
  const setup = config.github.check.setup.length ? config.github.check.setup : installSteps(root);
  const missing = `Add ${tokenEnv} to the ${environment} environment (Settings → Environments), with its deployment branches limited to ${branch}`;
  return `# ${MARK}
# Shows the stories on the client's board after each merge. The token is in the
# ${environment} environment, which only ${branch} may use, so no other branch can read it.
name: Board sync
on:
  push:
    branches: [${JSON.stringify(branch)}]
  workflow_dispatch:
permissions:
  contents: read
${pulls ? "  # The pull requests merged before the Track: line, found by branch name.\n  pull-requests: read\n" : ""}concurrency:
  group: board-sync
  cancel-in-progress: false
jobs:
  sync:
    runs-on: ubuntu-24.04
    environment: ${environment}
    steps:
      - uses: ${ACTIONS.checkout}
        with:
          # The pull request links come from the done list's history.
          fetch-depth: 0
          # No later step pushes, so the token is not kept in .git/config for them.
          persist-credentials: false
      - uses: ${ACTIONS.setupNode}
        with:
          node-version: 24
${runs(setup)}      - name: Sync the stories to the board
        env:
          ${tokenEnv}: \${{ secrets.${tokenEnv} }}${pulls ? "\n          GH_TOKEN: \${{ github.token }}" : ""}
        run: |
          test -n "$${tokenEnv}" || { echo "::error::${missing}"; exit 1; }
          npx --no wf board sync
`;
}
