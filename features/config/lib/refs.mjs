// A project's own names: its branch pattern, and how a commit subject starts.
// Both are optional, and empty keeps the kit's <scope>/<slug> branches and
// "<scope>: " subjects (docs/adoption/existing-repos.md).

import { relativeInside } from "../../../shared/files.mjs";

/** The named groups a branch pattern may use. */
export const BRANCH_GROUPS = ["scope", "user", "ref", "slug"];

const whole = (source) => new RegExp(`^(?:${source})$`);

/** The project's branch pattern as a regular expression, or null when it keeps <scope>/<slug>. Throws on a bad pattern. */
export function branchPattern(config) {
  const source = config.branches?.pattern ?? "";
  if (!source) return null;
  try {
    return whole(source);
  } catch (error) {
    throw new Error(`branches.pattern is not a valid pattern (${error.message})`, { cause: error });
  }
}

/** A branch's parts, { scope, user, ref, slug }, by the project's pattern or <scope>/<slug>; null when it matches neither. */
export function branchParts(branch, config) {
  const pattern = branchPattern(config);
  if (pattern) {
    const match = pattern.exec(branch);
    return match ? { ...match.groups } : null;
  }
  const [scope, slug, ...rest] = String(branch).split("/");
  return rest.length || slug === undefined ? null : { scope, slug };
}

/** The problems with these settings, for valueProblems. */
export function refProblems(config) {
  const problems = [];
  const text = (path, value) => {
    if (typeof value === "string") return true;
    problems.push(`${path} is text, not ${JSON.stringify(value)}`);
    return false;
  };
  const branches = config.branches?.pattern;
  if (text("branches.pattern", branches) && branches) {
    try {
      const groups = [...branches.matchAll(/\(\?<([A-Za-z_][A-Za-z0-9_]*)>/g)].map((m) => m[1]);
      branchPattern(config);
      const unknown = groups.filter((name) => !BRANCH_GROUPS.includes(name));
      if (unknown.length) problems.push(`branches.pattern names ${unknown.join(", ")}; its groups are ${BRANCH_GROUPS.join(", ")}`);
      if (!groups.some((name) => ["slug", "ref"].includes(name))) problems.push("branches.pattern needs a slug or a ref group, such as (?<slug>[a-z0-9-]+), so a branch says what it is for");
    } catch (error) {
      problems.push(error.message);
    }
  }
  const subject = config.commits?.subject;
  if (text("commits.subject", subject)) {
    const leads = subject.match(/\{scope\}/g) ?? [];
    if (leads.length !== 1) problems.push(`commits.subject names {scope} once, such as "{scope}: ", not ${JSON.stringify(subject)}`);
  }
  const chain = config.hooks?.chain;
  if (text("hooks.chain", chain) && chain && !["pre-commit", "lefthook"].includes(chain)) {
    if (!relativeInside(chain)) problems.push(`hooks.chain is "pre-commit", "lefthook", or a folder inside the project, not ${JSON.stringify(chain)}`);
  }
  return problems;
}
