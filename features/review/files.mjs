// The files the review writes into a project: the review workflow, which `wf github sync` writes while review.gates.pr
// or review.prComment is on, the review summary's, while review.summaryPage is, and the threat model's and hot paths doc's starters, which `wf init` writes while the
// review is picked. wf github sync and wf init find this file through the registry's hook(); wf doctor asks it how the
// workflow stands. The workflow is in lib/workflow.mjs.

import { readFileSync } from "node:fs";

import { onWorkflowState } from "../git/lib/github-workflows.mjs";
import { REVIEW_FILE, SUMMARY_WORKFLOW, commentOn, gateOn, reviewPin, reviewWorkflow, summaryOn, summaryPin, summaryWorkflow } from "./lib/workflow.mjs";

/**
 * The review's GitHub files, as wf github sync's [path, on, text, options]: the review workflow, for its gate, its
 * comment, or both, and the summary's; sync turns them off while review is. With no commit to install, a workflow is
 * `blocked`, and only it waits.
 */
export const workflows = ({ root, config }) => [
  [REVIEW_FILE, gateOn(config) || commentOn(config), () => reviewWorkflow(root, config), { blocked: () => reviewPin(root, config).problem }],
  [SUMMARY_WORKFLOW, summaryOn(config), () => summaryWorkflow(root, config), { blocked: () => summaryPin(root).problem }],
];

/** The checks the ruleset requires for the review: its `review` job, while review.gates.pr is on; never the comment. */
export const required = ({ config }) => (gateOn(config) ? ["review"] : []);

/** The state of the review's workflows that are on, for wf doctor, as { level, note }: the first that is not in step, else ok. */
export function workflowState(root, config) {
  const on = [
    ...(gateOn(config) || commentOn(config) ? [[REVIEW_FILE, reviewPin(root, config), () => reviewWorkflow(root, config)]] : []),
    ...(summaryOn(config) ? [[SUMMARY_WORKFLOW, summaryPin(root), () => summaryWorkflow(root, config)]] : []),
  ];
  if (!on.length) return { level: "skip", note: "review.gates.pr is off, and review.prComment and review.summaryPage are false" };
  const states = on.map(([file, { problem }, want]) => (problem ? { level: "fail", note: problem } : onWorkflowState(root, file, want)));
  return states.find((state) => state.level !== "ok") ?? states[0];
}

/** The starters wf init fills the threat model and the hot paths doc with, by template name, from templates/. */
export const starterTemplates = () => Object.fromEntries(["threat-model", "hot-paths"].map((name) => [name, readFileSync(new URL(`./templates/${name}.md`, import.meta.url), "utf8")]));
