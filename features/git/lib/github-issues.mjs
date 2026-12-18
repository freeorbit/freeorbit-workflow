// The issue side of `wf github`: the story and bug forms and the issue
// chooser's config.yml, which `wf github sync` writes while
// github.issueTemplates is on, and the labels `wf github labels` compares
// and, with --write, makes through gh.

import { parseJson } from "../../../lib/config/config.mjs";
import { spawnProgram } from "../../../shared/shell.mjs";
import { MARK, quoted } from "./github-text.mjs";

/** The labels the issue forms put on a new issue, which `wf github labels` makes. */
export const FORM_LABELS = [
  { name: "bug", color: "d73a4a", description: "Something works differently from its story" },
  { name: "story", color: "a2eeef", description: "Something a user should be able to do" },
];

/** A form's dropdown of the project's areas, with Not sure last; none when the project has no areas. */
function areaField(config) {
  const areas = config.areas ?? [];
  if (!areas.length) return "";
  const options = [...areas.map((area) => `${area.id} (${area.prefix})`), "Not sure"];
  return `  - type: dropdown
    id: area
    attributes:
      label: Area
      options:
${options.map((option) => `        - ${quoted(option)}\n`).join("")}    validations:
      required: true
`;
}

/** The story form, in the story shape writing-docs.md gives. */
export function storyForm(config) {
  return `# ${MARK}
name: Story
description: Something a user should be able to do.
labels: ["story"]
body:
  - type: textarea
    id: story
    attributes:
      label: The story
      description: The role, the want, and the reason, in that order.
      placeholder: "As a <who>, I want <what>, so that <why>."
    validations:
      required: true
${areaField(config)}  - type: textarea
    id: acceptance
    attributes:
      label: Acceptance
      description: One line a person can check on screen for each thing the story needs. Given, when, then, or a plain checklist.
      placeholder: "- Given <a start>, when <an action>, then <what is shown>."
    validations:
      required: true
`;
}

/** The bug form: the story it breaks, where, the steps, and what happened against what the story says. */
export function bugForm(config) {
  const prefix = config.areas?.[0]?.prefix ?? "APP";
  const warning = config.github.public
    ? "An issue is public: never paste a password, a token, or real personal data here. A security problem goes through Report a security problem, on the new issue page, instead."
    : "Never paste a password, a token, or real personal data here.";
  return `# ${MARK}
name: Bug
description: Something that works differently from its story.
labels: ["bug"]
body:
  - type: markdown
    attributes:
      value: ${quoted(warning)}
  - type: input
    id: story
    attributes:
      label: Story
      description: ${quoted(`The ID of the story it breaks, such as ${prefix}-01, if one covers it.`)}
  - type: input
    id: version
    attributes:
      label: Version
      description: The version or commit it happened on.
${areaField(config)}  - type: textarea
    id: steps
    attributes:
      label: Steps
      description: From a fresh start, the steps that lead to the problem.
      placeholder: "1. "
    validations:
      required: true
  - type: textarea
    id: actual
    attributes:
      label: What happened
    validations:
      required: true
  - type: textarea
    id: expected
    attributes:
      label: What the story says should happen
    validations:
      required: true
`;
}

/**
 * The issue chooser's settings: blank issues as github.blankIssues says, and
 * links to Discussions while github.discussions is on, and to a private
 * security report for a public repository, where GitHub offers one.
 */
export function issueConfig(config) {
  const { blankIssues, discussions, public: open, repo } = config.github;
  const links = [
    discussions && { name: "Ask a question", url: `https://github.com/${repo}/discussions`, about: "Questions and ideas go to Discussions." },
    open && { name: "Report a security problem", url: `https://github.com/${repo}/security/advisories/new`, about: "Report it privately, never in a public issue." },
  ].filter(Boolean);
  const list = links.map((link) => `  - name: ${quoted(link.name)}\n    url: ${quoted(link.url)}\n    about: ${quoted(link.about)}\n`).join("");
  return `# ${MARK}
blank_issues_enabled: ${blankIssues === true}
${links.length ? `contact_links:\n${list}` : ""}`;
}

/** What blocks the issue forms' settings: links with no repository to point at. */
export function issueSettingsProblems(config) {
  const { issueTemplates, discussions, public: open, repo } = config.github;
  if (!issueTemplates || repo || !(discussions || open)) return [];
  return [`github.repo is empty: the issue forms' links to ${[discussions && "Discussions", open && "private security reports"].filter(Boolean).join(" and ")} need the repository, such as "owner/name"`];
}

/** The labels the project wants: the issue forms' while they are on, then github.labels, which wins on a name, as GitHub's names ignore case. */
export function wantedLabels(config) {
  const byName = new Map();
  for (const label of [...(config.github.issueTemplates ? FORM_LABELS : []), ...config.github.labels]) byName.set(label.name.toLowerCase(), { ...label, color: label.color.toLowerCase() });
  return [...byName.values()];
}

/** gh run in the project, so it finds the repository from the clone's remote, with its output kept; a call that hangs on the network stops after 30 seconds. */
export const ghIn = (root) => (args) => spawnProgram("gh", args, { cwd: root, encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GH_PROMPT_DISABLED: "1" } });

/** gh's own words for a failed run, or that it timed out or is not installed. */
const ghError = (run) => (run.error?.code === "ETIMEDOUT" ? "gh timed out after 30 seconds" : run.error ? "gh is not installed or could not start" : String(run.stderr ?? "").trim() || `gh exited with ${run.status}`);

/**
 * Compare, or with `write` bring in step, the repository's labels: each
 * wanted label exists with its colour, and its description when it has one.
 * A label the project does not name is left as it is, since others may use
 * it. `gh` is a function of gh's arguments, so a test can stand in for it.
 */
export function syncLabels(config, gh, { write = false } = {}) {
  const wanted = wantedLabels(config);
  if (!wanted.length) return { problems: [], changed: 0, wanted: 0 };
  // github.repo, when set, names the repository, so a fork's clone or GH_REPO never points gh at another.
  const repo = config.github.repo ? ["--repo", config.github.repo] : [];
  const list = gh(["label", "list", ...repo, "--limit", "1000", "--json", "name,color,description"]);
  if (list.error || list.status !== 0) return { problems: [`gh label list failed: ${ghError(list)}`], changed: 0, wanted: wanted.length };
  let labels;
  try {
    labels = parseJson(list.stdout);
  } catch {
    return { problems: ["gh label list did not answer with JSON"], changed: 0, wanted: wanted.length };
  }
  const have = new Map(labels.map((label) => [label.name.toLowerCase(), label]));
  const problems = [];
  let changed = 0;
  for (const label of wanted) {
    const current = have.get(label.name.toLowerCase());
    const same = current && current.name === label.name && current.color.toLowerCase() === label.color && (label.description === undefined || (current.description ?? "") === label.description);
    if (same) continue;
    if (!write) {
      problems.push(`label ${label.name}: ${current ? "its name, colour, or description differs" : "missing"}, run wf github labels --write`);
      continue;
    }
    const details = ["--color", label.color, ...(label.description === undefined ? [] : ["--description", label.description])];
    // Edit by the name GitHub holds, which may differ in case, so the label keeps its issues.
    const run = gh(current ? ["label", "edit", current.name, ...repo, "--name", label.name, ...details] : ["label", "create", label.name, ...repo, ...details]);
    if (run.error || run.status !== 0) problems.push(`label ${label.name}: ${ghError(run)}`);
    else changed += 1;
  }
  return { problems, changed, wanted: wanted.length };
}
