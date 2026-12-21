// The files the review writes into a project: the review workflow, which `wf github sync` writes while review.gates.pr
// or review.prComment is on, and the threat model's and hot paths doc's starters, which `wf init` writes while the
// review is picked. wf github sync and wf init find this file through the registry's hook(); wf doctor asks it how the
// workflow stands. The workflow is in lib/workflow.mjs.

import { readFileSync } from "node:fs";

import { onWorkflowState } from "../git/lib/github-workflows.mjs";
import { REVIEW_FILE, commentOn, gateOn, reviewPin, reviewWorkflow } from "./lib/workflow.mjs";

/**
 * The review's GitHub files, as wf github sync's [path, on, text, options]: the review workflow, for its gate, its
 * comment, or both; sync turns it off while review is. With no commit to install, the workflow is `blocked`, and only
 * it waits.
 */
export const workflows = ({ root, config }) => [[REVIEW_FILE, gateOn(config) || commentOn(config), () => reviewWorkflow(root, config), { blocked: () => reviewPin(root, config).problem }]];

/** The checks the ruleset requires for the review: its `review` job, while review.gates.pr is on; never the comment. */
export const required = ({ config }) => (gateOn(config) ? ["review"] : []);

/** The review workflow's state, for wf doctor, as { level, note }. */
export function workflowState(root, config) {
  if (!gateOn(config) && !commentOn(config)) return { level: "skip", note: "review.gates.pr is off and review.prComment is false" };
  const { problem } = reviewPin(root, config);
  if (problem) return { level: "fail", note: problem };
  return onWorkflowState(root, REVIEW_FILE, () => reviewWorkflow(root, config));
}

/** The starters wf init fills the threat model and the hot paths doc with, by template name, from templates/. */
export const starterTemplates = () => Object.fromEntries(["threat-model", "hot-paths"].map((name) => [name, readFileSync(new URL(`./templates/${name}.md`, import.meta.url), "utf8")]));
