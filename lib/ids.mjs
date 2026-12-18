// Every ID the workflow makes, in one place: its kind, its pattern, an
// example, what it names, and where it is defined, and the patterns that find
// one inside text. doc:check, the story checks, the trace,
// `wf testdata rename-ids`, and `wf id` build theirs from here, and
// docs/workflow/ids.md describes it, so they cannot drift apart.
//
// An ID is unique across the whole app. A kind with an area in it carries
// the area's prefix, such as GM: R-GM-119 is the Gmail area's rule 119.

import { refPattern } from "../features/git/lib/refs.mjs";

/** The area prefixes a project has, such as ["APP", "GM", "DR"]. */
export const prefixesOf = (config) => config.areas.map((area) => area.prefix).filter(Boolean);

/** Text with every regex metacharacter escaped. */
export const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The files an ID may be written in: docs, code, config, and data. */
export const TEXT = /\.(md|rs|ts|tsx|js|mjs|cjs|py|toml|json|ya?ml|html|css|txt)$/;

/** The letter each kind with an area in it starts with: R-GM-119, DS-GM-27. */
export const LETTER = { rule: "R", check: "C", gap: "G", dataset: "DS" };

// Nothing before or after but a space or punctuation: R-GM-1 never inside R-GM-12, nor R-12 inside R-GM-12.
const BEFORE = "(?<![A-Za-z0-9_-])";
const AFTER = "(?![A-Za-z0-9_-])";

/**
 * A story ID inside text, with its prefix and number as groups 1 and 2. A
 * story is its area's prefix and two digits, GM-07; GM-49 inside C-GM-49 is
 * part of another ID. With no prefixes it matches nothing.
 */
export const storyPattern = (prefixes, flags = "g") =>
  new RegExp(prefixes.length ? `(?<![A-Za-z0-9_]-)\\b(${prefixes.map(escapeRe).join("|")})-(\\d{2,})\\b` : "(?!)", flags);

/** A plan's key as board.workItems.plans names it, lowercase, and as it stands in a phase's ID, uppercase. */
export const PLAN_KEY = /^[a-z][a-z0-9]{0,11}$/;
const PLAN_KEY_ID = "[A-Z][A-Z0-9]{0,11}";

/**
 * A work item's ID for an area prefix pattern, as a regex source: W-GM-07 for
 * a plan step and W-GM-P2 for a phase. `keyed`, the prefixes of the areas that
 * list their plans by key, adds W-GM-AWS-P2, a phase of the plan listed as aws
 * (docs/design/board-sync.md#ids); an area listed by one path takes no such
 * ID, so text a guest types in that shape is no key there.
 */
export const workIdSource = (p, keyed = "") => `W-(?:(?:${p})-(?:\\d{2,}|P\\d+)${keyed ? `|(?:${keyed})-${PLAN_KEY_ID}-P\\d+` : ""})`;

/** The prefixes of the areas whose board.workItems.plans lists several plans, by key: the areas whose phases' IDs hold a key. */
export const keyedPrefixes = (config) =>
  Object.entries(config?.board?.workItems?.plans ?? {})
    .filter(([, value]) => value && typeof value === "object" && !Array.isArray(value))
    .map(([areaId]) => (config.areas ?? []).find((area) => area.id === areaId)?.prefix)
    .filter(Boolean);

/** A plan step's ID pattern for one area: W-GM-07. */
export const stepIdPattern = (prefix) => new RegExp(`^W-${escapeRe(prefix)}-\\d{2,}$`);

/** A phase's ID from its area prefix, its plan's key when the area lists its plans by key, and its heading's number: W-GM-P2, W-GM-AWS-P2. */
export const phaseId = (prefix, number, key = null) => `W-${prefix}-${key ? `${key.toUpperCase()}-` : ""}P${number}`;

const PHASE_ID = new RegExp(`^W-([A-Z][A-Z0-9]*)-(?:(${PLAN_KEY_ID})-)?P(\\d+)$`);

/** A phase ID taken apart, { prefix, key, number }, with key null for an area's one plan, or null for anything else. */
export const phaseOf = (id) => {
  const match = PHASE_ID.exec(String(id ?? ""));
  return match ? { prefix: match[1], key: match[2]?.toLowerCase() ?? null, number: Number(match[3]) } : null;
};

/** An acceptance line's ID inside text: GM-07.3, the third line of story GM-07. */
export const ACCEPTANCE_IN_TEXT = /(?<![A-Za-z0-9_]-)\b[A-Z]+-\d{2,}\.\d{1,2}\b/g;

/** A rule ID inside text, area-qualified or old: R-GM-119, R-12. */
export const RULE_IN_TEXT = /\bR-(?:[A-Z]+-)?\d+\b/g;

/** An old, unqualified test-data ID inside text: R-12, C-41, G-03, D27. */
export const OLD_IN_TEXT = new RegExp(`${BEFORE}(?:[RCG]-\\d+|D\\d+)${AFTER}`, "g");

/** A check or rule ID inside text, area-qualified or old: C-GM-41, R-12. */
export const CHECK_OR_RULE_IN_TEXT = /\b[CR]-(?:[A-Z]+-)?\d+\b/g;

/** A decision ID of one area inside text: D-GM-101. */
export const decisionPattern = (prefix) => new RegExp(`\\bD-${escapeRe(prefix)}-\\d{3,}\\b`);

/**
 * Each kind of ID: `kind`, `re` (the whole ID), `example`, `means`, and
 * `where` it is defined. The area kinds take the project's prefixes, and a
 * project with none has no area kinds. The order matters: a finding's shape
 * is the loosest.
 */
export function idKinds(config) {
  const prefixes = prefixesOf(config);
  const ref = refPattern(config);
  const p = prefixes.map(escapeRe).join("|");
  const area = prefixes.length
    ? [
        { kind: "rule", re: new RegExp(`^R-(?:${p})-\\d+$`), example: "R-GM-119", means: "A rule the test data and the app follow", where: "A test-data rules table" },
        { kind: "check", re: new RegExp(`^C-(?:${p})-\\d+$`), example: "C-GM-41", means: "A check row from before v0.69.0, kept while a test cites it", where: "A test-data checks table" },
        { kind: "gap", re: new RegExp(`^G-(?:${p})-\\d+$`), example: "G-GM-03", means: "A question the stories leave open, or a contradiction, for the story's owner", where: "A test-data gaps table" },
        { kind: "dataset", re: new RegExp(`^DS-(?:${p})-\\d+$`), example: "DS-GM-27", means: "A named, seeded set of test data", where: "A `### DS-GM-27. Name` heading in the test-data spec" },
        { kind: "acceptance", re: new RegExp(`^(?:${p})-\\d{2,}\\.\\d{1,2}$`), example: "GM-07.3", means: "One acceptance line of a story, by its place: what a test or a walk proves", where: "The story's Acceptance list, counted from 1" },
        { kind: "story", re: new RegExp(`^(?:${p})-\\d{2,}$`), example: "GM-07", means: "One thing a user wants, with its acceptance lines", where: "A `### GM-07. Title` heading in the area's stories" },
        { kind: "work", re: new RegExp(`^${workIdSource(p, keyedPrefixes(config).map(escapeRe).join("|"))}$`), example: "W-GM-07", means: "A work item: a step of the area's plan that is not a story, or with P a phase of it, W-GM-AWS-P2 in the plan listed as aws", where: "A step row's ID cell in the area's plan doc; a phase's is its `## Phase N.` heading" },
      ]
    : [];
  return [
    ...area,
    { kind: "decision", re: /^D-[A-Z]+-\d{3,}$/, example: "D-GM-101", means: "A decision, by area or topic", where: "A decisions file's table" },
    { kind: "question", re: /^Q-\d{3,}$/, example: "Q-113", means: "An open question, or one settled", where: "The open questions log, or the resolved one" },
    // Letters and digits that alternate, with no repetition inside a repetition, so a long crafted ID cannot make the match run for hours.
    { kind: "chunk", re: /^CH-\d+(?:[a-z]+\d+)*[a-z]*(?:-[a-z]+)?$/i, example: "CH-12", means: "One chunk of the build, or a lane of one, CH-12-fe", where: "The build order" },
    // A tracker's ref, for a project whose chunks carry one; before the finding, whose shape a ref such as RUM-699 has.
    ...(ref ? [{ kind: "ref", re: ref, example: "2929080561", means: "A tracker's ref, which a chunk carries in its Ref cell", where: "A chunk's row in the build order or the done list" }] : []),
    { kind: "finding", re: /^[A-Z][A-Z0-9]*-\d+$/, example: "SEC-083", means: "A code review or E2E finding", where: "The review ledger, or its closed file" },
  ];
}

/** Old IDs, from before areas qualified them: R-12, C-41, G-03, D27. */
export const OLD = { rule: /^R-\d+$/, check: /^C-\d+$/, gap: /^G-\d+$/, dataset: /^D\d+$/ };

/**
 * An area kind's ID taken apart: `{ prefix, number }` for R-GM-12, `{ prefix:
 * null, number }` for an old R-12 (D27 for a dataset), or null for neither.
 */
export function splitId(kind, id) {
  const letter = LETTER[kind];
  if (!letter) return null;
  const qualified = new RegExp(`^${letter}-([A-Z]+)-(\\d+)$`).exec(id);
  if (qualified) return { prefix: qualified[1], number: qualified[2] };
  const old = (kind === "dataset" ? /^D(\d+)$/ : new RegExp(`^${letter}-(\\d+)$`)).exec(id);
  return old ? { prefix: null, number: old[1] } : null;
}

/** What kind of ID this is, or "name" for a fixture, state, or input, or null. */
export function kindOf(id, config) {
  return kindIn(idKinds(config))(id);
}

/** kindOf with the kinds built once, for a caller that asks about many IDs. */
export function kindIn(kinds) {
  return (id) => kindFrom(String(id ?? "").trim(), kinds);
}

function kindFrom(s, kinds) {
  // An old R-12 has a finding's shape, so it is told apart before the finding.
  for (const each of kinds.slice(0, -1)) if (each.re.test(s)) return each.kind;
  for (const [kind, re] of Object.entries(OLD)) if (re.test(s)) return `old ${kind}`;
  if (kinds.at(-1).re.test(s)) return kinds.at(-1).kind;
  return /^[a-z0-9][a-z0-9_-]*$/.test(s) ? "name" : null;
}

/** An area-qualified ID from an old one, keeping its number as written: ("R-12", "GM") gives R-GM-12, and D27 gives DS-GM-27. */
export function qualify(old, prefix) {
  const kind = Object.keys(OLD).find((each) => OLD[each].test(old));
  return kind ? `${LETTER[kind]}-${prefix}-${splitId(kind, old).number}` : null;
}

/** A pattern that finds an ID inside text, whole. */
export const within = (id) => new RegExp(`${BEFORE}${escapeRe(id)}${AFTER}`);
