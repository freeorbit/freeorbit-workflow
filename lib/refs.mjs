// A project's own names: its branch pattern, and the ref an outside tracker
// gives each piece of work. Both are optional, and empty keeps the kit's
// <scope>/<slug> branches and chunks with no ref (docs/design/existing-repos.md).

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
    throw new Error(`branches.pattern is not a valid pattern (${error.message})`);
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

/** The tracker's ref pattern, matched whole, or null when chunks carry no ref. Throws on a bad pattern. */
export function refPattern(config) {
  const source = config.buildOrder?.ref ?? "";
  if (!source) return null;
  try {
    return whole(source);
  } catch (error) {
    throw new Error(`buildOrder.ref is not a valid pattern (${error.message})`);
  }
}

/** True when `text` is a ref by the project's pattern. */
export function isRef(text, config) {
  const pattern = refPattern(config);
  return Boolean(pattern && pattern.test(String(text ?? "").trim()));
}

/**
 * The ref a pull request's title starts with, then the branch's, as an outside
 * tracker's tools read it: the title's first word before a colon, then the
 * branch's ref group, then any part of the branch that is a ref. Null for none.
 */
export function refOf({ title = "", branch = "" }, config) {
  const pattern = refPattern(config);
  if (!pattern) return null;
  const lead = /^\s*([^\s:]+):/.exec(title)?.[1];
  if (lead && pattern.test(lead)) return lead;
  const named = branchParts(branch, config)?.ref;
  if (named && pattern.test(named)) return named;
  // A branch such as tom/RUM-699-slug has no group to read, so each part split by / and - is tried, then each pair.
  const words = String(branch).split(/[/]/).flatMap((part) => part.split("-"));
  for (let at = 0; at < words.length; at++) {
    if (pattern.test(words[at])) return words[at];
    if (at + 1 < words.length && pattern.test(`${words[at]}-${words[at + 1]}`)) return `${words[at]}-${words[at + 1]}`;
  }
  return null;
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
  const ref = config.buildOrder?.ref;
  if (text("buildOrder.ref", ref) && ref) {
    try {
      const pattern = refPattern(config);
      if (pattern.test("")) problems.push("buildOrder.ref matches an empty cell; make it match a ref only");
      else if (pattern.test("CH-1") || pattern.test("CH-01")) problems.push("buildOrder.ref matches a chunk's ID, such as CH-01; make it match the tracker's refs only");
      else {
        // A story's ID is the kit's, so a ref pattern that takes one would make wf id call a story a ref.
        const story = (config.areas ?? []).map((area) => area.prefix && `${area.prefix}-01`).find((id) => id && pattern.test(id));
        if (story) problems.push(`buildOrder.ref matches a story's ID, such as ${story}; make it match the tracker's refs only`);
      }
    } catch (error) {
      problems.push(error.message);
    }
  }
  const subject = config.commits?.subject;
  if (text("commits.subject", subject)) {
    const leads = subject.match(/\{(scope|ref)\}/g) ?? [];
    if (leads.length !== 1) problems.push(`commits.subject names one of {scope} or {ref}, such as "{scope}: ", not ${JSON.stringify(subject)}`);
    else if (leads[0] === "{ref}" && !ref) problems.push("commits.subject leads with {ref}, but buildOrder.ref is empty, so no chunk has a ref to lead with");
  }
  const chain = config.hooks?.chain;
  if (text("hooks.chain", chain) && chain && !["pre-commit", "lefthook"].includes(chain)) {
    if (chain.startsWith("/") || /^[A-Za-z]:/.test(chain) || chain.split(/[\\/]/).includes("..")) problems.push(`hooks.chain is "pre-commit", "lefthook", or a folder inside the project, not ${JSON.stringify(chain)}`);
  }
  return problems;
}
