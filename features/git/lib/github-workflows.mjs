// What the generated workflows share, git's and each feature's: the pinned actions, the checkout and run steps, the
// kit a workflow installs at the lockfile's commit, and how a generated file stands against the config. A feature's workflow is in its features/<id>/files.mjs, which wf github sync reads through hook().

import { existsSync } from "node:fs";
import { join } from "node:path";

import { parseJson, readText } from "../../config/lib/config.mjs";
import { MARK, quoted } from "./github-text.mjs";

/** Whether a file's text is one wf github sync wrote. */
const isGenerated = (text) => text.includes(MARK);

/**
 * The actions the generated workflows use, pinned by commit with the version
 * as a comment, as the kit's own check.yml is (SEC-080): a tag can be moved to
 * other code, a commit cannot. Bump both together, from the action's release.
 */
export const ACTIONS = {
  checkout: "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
  setupNode: "actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0",
  cache: "actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0",
  rustCache: "Swatinem/rust-cache@d1527c8f67ef9af357290475d4af4b0fab8f12e0 # v2.9.3",
};

const DEPTH = {
  // The one-job workflow reads the history to the merge-base, as it always has.
  all: "          # A check step with paths runs only when the branch changes them, found from its merge-base with the base.\n          fetch-depth: 0\n",
  // A group's job reads the pull request's merge commit and the base it merges into, as the changes job does.
  pr: "          # A check step with paths runs only when the pull request changes them, found from its merge commit and its base.\n          fetch-depth: 2\n",
  // wf doc:check reads the done list at the base, so the job that runs it has that commit too.
  docs: "          # wf doc:check finds the chunks the pull request finishes from its merge commit and its base.\n          fetch-depth: 2\n",
};

/** The checkout step, with `depth` all, pr, docs, or none: how much history a check step with paths, or wf doc:check, reads. */
export const checkout = (depth) => `      - uses: ${ACTIONS.checkout}
        with:
${DEPTH[depth] ?? ""}          # No later step pushes, so the token is not kept in .git/config for them.
          persist-credentials: false
`;

/** Shell steps, each a run line; `quote` writes each as a quoted scalar. */
export const runs = (steps, quote = false) => steps.map((step) => `      - run: ${quote ? quoted(step) : step}\n`).join("");

const LOCKS = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"];
// The kit's commit as a lockfile records it: npm's "github.com/<owner>/freeorbit-workflow.git#<sha>", pnpm's and yarn's
// "codeload.github.com/<owner>/freeorbit-workflow/tar.gz/<sha>". The owner and commit go into a shell step, so both are plain.
const LOCKED = /(?:github\.com[/:]|codeload\.github\.com\/)([A-Za-z0-9_.-]+)\/freeorbit-workflow(?:\.git)?(?:#|\/tar\.gz\/)([0-9a-f]{40})\b/;

const older = (version, than) => {
  const parts = String(version).split(/[.+-]/).slice(0, 3).map(Number);
  const at = parts.findIndex((part, i) => part !== than[i]);
  return at !== -1 && parts[at] < than[at];
};

/**
 * The kit a workflow installs, as { spec } or { problem }: the commit the lockfile
 * holds, never a tag, which can be moved; and a kit that has the workflow's
 * `command`, from version `since` on. `name` is the workflow's, for the problem.
 */
export function kitPin(root, { since, name, command }) {
  const lock = LOCKS.map((file) => join(root, file)).find((file) => existsSync(file));
  const match = lock ? readText(lock).match(LOCKED) : null;
  if (!match) return { problem: `the ${name} workflow installs the kit at the commit the lockfile holds, and no lockfile names one: pin freeorbit-workflow to a tag of its repository in package.json, and run the package install` };
  let version;
  try {
    version = parseJson(readText(join(root, "node_modules", "freeorbit-workflow", "package.json"))).version;
  } catch {
    version = null;
  }
  if (!version || older(version, since)) return { problem: `the ${name} workflow runs ${command}, which the kit installed here ${version ? `(${version}) does not have` : "cannot show, as none is installed"}; install v${since.join(".")} or later first` };
  return { spec: `github:${match[1]}/freeorbit-workflow#${match[2]}` };
}

/**
 * How a generated file stands against the config: null when in step, else its problem and whether sync writes or
 * removes it. `off` says why a file that is off is, when it is its feature and not its github switch.
 */
export function fileState(path, current, enabled, want, { replacedBy, keepOwn, off } = {}) {
  if (replacedBy) return current !== null && isGenerated(current) ? { problem: `${path}: replaced by ${replacedBy}, run wf github sync to remove it`, remove: true } : null;
  const generated = current !== null && isGenerated(current);
  if (enabled) {
    if (current === want()) return null;
    if (current !== null && !generated) return keepOwn ? null : { problem: `${path}: hand-written; delete it or turn its github switch off` };
    return { problem: `${path}: ${current === null ? "missing" : "out of date"}, run wf github sync`, write: true };
  }
  // A hand-written file with its switch off is the project's own.
  return generated ? { problem: `${path}: ${off ?? "its github switch is off"}, run wf github sync to remove it`, remove: true } : null;
}

/** A workflow that is on, for wf doctor, as { level, note }: ok while the file is what `want` writes, else fail with why. */
export function onWorkflowState(root, path, want) {
  const file = join(root, path);
  const state = fileState(path, existsSync(file) ? readText(file) : null, true, want);
  return state ? { level: "fail", note: state.problem } : { level: "ok" };
}
