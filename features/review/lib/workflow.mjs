// The review workflow, which `wf github sync` writes through the review's files.mjs while review.gates.pr or
// review.prComment is on: its two jobs, the gate's check and the review comment, and the kit it installs.

import { ACTIONS, kitPin } from "../../git/lib/github-workflows.mjs";
import { MARK, quoted } from "../../git/lib/github-text.mjs";

export const REVIEW_FILE = ".github/workflows/review.yml";

// The first kit with `wf review check`, and with `wf review comment`.
const REVIEW_SINCE = [2, 13, 0];
const COMMENT_SINCE = [2, 14, 0];

/** Whether a pull request's head must be reviewed, checked in CI: review.gates.pr on. */
export const gateOn = (config) => ["light", "deep"].includes(config.review?.gates?.pr);
/** Whether the review workflow posts the review comment on each pull request: review.prComment. */
export const commentOn = (config) => config.review?.prComment === true;

/** The kit the review workflow installs: one with `wf review comment` while the comment is on, else `wf review check`. */
export const reviewPin = (root, config) => kitPin(root, commentOn(config) ? { since: COMMENT_SINCE, name: "review", command: "wf review comment" } : { since: REVIEW_SINCE, name: "review", command: "wf review check" });

/**
 * The review workflow, on a pull request each time it opens, is edited, is pushed to, or
 * reopens, so a base changed by an edit is checked again. Its `review` job, while
 * review.gates.pr is on, runs `wf review check`, so a push after the review fails until a
 * run covers it. Its `comment` job, while review.prComment is, runs `wf review comment
 * --post`, the only job that may write pull requests, never required, and skipped for a
 * fork. Each checks out the pull request's own head, not GitHub's merge commit, with all
 * its history, and takes the base as the tip of the branch the pull request targets when
 * the job runs, never the event's base.sha, which GitHub does not move each time the base
 * branch moves. A step asks GitHub for that branch, so the `review` job may read pull
 * requests. No model runs, and only the kit is installed, at the lockfile's commit. A
 * bot's pull request skips both. No job is skipped for an edit that leaves the base alone: a skipped
 * required check counts as passed, and its run would cancel the one before it.
 */
export function reviewWorkflow(root, config) {
  const { spec, problem } = reviewPin(root, config);
  if (problem) throw new Error(problem);
  const kit = `      - uses: ${ACTIONS.setupNode}
        with:
          node-version: 24
      - name: Install the kit alone, at the lockfile's commit
        run: npm install --prefix "$RUNNER_TEMP/kit" --no-save --ignore-scripts --no-audit --no-fund ${quoted(spec)}
`;
  const head = (why) => `      - uses: ${ACTIONS.checkout}
        with:
          # The pull request's own head, with the history back to the run its ledger names and the base, ${why}.
          ref: \${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          # No later step pushes, so the token is not kept in .git/config for them.
          persist-credentials: false
`;
  // The base as the pull request has it when the job runs, asked of GitHub, not the event's, which a run queued
  // behind a later change of base would carry; then that branch's tip, which checkout fetched with every branch.
  // Its own step, so of the steps written here only its gh gets the token; a failed call or an unknown branch fails the job.
  const base = `      - name: The base branch's tip
        id: base
        env:
          PR: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: |
          BASE_REF=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$PR" --jq .base.ref)
          BASE=$(git rev-parse --verify "refs/remotes/origin/$BASE_REF^{commit}")
          echo "sha=$BASE" >> "$GITHUB_OUTPUT"
`;
  const check = `  review:
    if: github.event.pull_request.user.type != 'Bot'
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: read
    steps:
${head("files and all,\n          # since the check merges the head with the base, and each merge after the run with its parents, as git would")}${base}${kit}      - name: A review covers the head
        # The gate's settings are the base's config, so a pull request that changes its own config does not change its check.
        env:
          BASE: \${{ steps.base.outputs.sha }}
        run: node "$RUNNER_TEMP/kit/node_modules/freeorbit-workflow/bin/wf.mjs" review check --base "$BASE"
`;
  // Its own job, not required: a fork's pull request has a read-only token, so it is skipped, and a failed post fails no check.
  const comment = `  comment:
    if: github.event.pull_request.user.type != 'Bot' && github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: write
    steps:
${head("whose ledger the comment compares")}${base}${kit}      - name: The review comment, posted or edited
        env:
          BASE: \${{ steps.base.outputs.sha }}
          PR: \${{ github.event.pull_request.number }}
          GH_TOKEN: \${{ github.token }}
        run: node "$RUNNER_TEMP/kit/node_modules/freeorbit-workflow/bin/wf.mjs" review comment --base "$BASE" --post --pr "$PR"
`;
  return `# ${MARK}
# ${[gateOn(config) && "Each pull request's head is covered by a code review of review.gates.pr's depth, read from the committed ledger and the base's config.", commentOn(config) && "Each pull request has one comment with what the review found and what was done, from the ledger, edited on each push."].filter(Boolean).join("\n# ")}
name: Review
on:
  pull_request:
    types: [opened, edited, synchronize, reopened]
permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.event.pull_request.number }}
  cancel-in-progress: true
jobs:
${gateOn(config) ? check : ""}${commentOn(config) ? comment : ""}`;
}
