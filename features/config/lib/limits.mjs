// What each setting's value must be, for the settings page to say as it is
// typed: the numbers' least and most, the texts' shapes, the lists that may be
// empty or hold only words there are, and the ones that are a size or a command.
// The config's own checks (config.mjs, refs.mjs) still have the last word.

import { KIT_DOCS, PAGE_PARTS } from "./lists.mjs";

const many = (paths, rule) => Object.fromEntries(paths.split(" ").map((path) => [path, rule]));

const NUMBERS = {
  ...many("docs.blockWords docs.cellWords docs.bulletWords branches.slugMax efficiency.checkEvery growth.largeDoc growth.largePrompt testdata.limits.lines testdata.limits.questions testdata.limits.propose e2e.journeysPerAgent", { min: 1 }),
  ...many("ask.keep testdata.limits.small testdata.limits.folder testdata.limits.fixtures.story testdata.limits.fixtures.line testdata.limits.fixtures.area testdata.limits.fixtures.rule disk.minimumGb disk.incrementalBelowGb design.check.narrowBelow app.runtimeMaxSec board.frameMaxBytes", { min: 0 }),
  ...many("design.samePicture.frames.hardMax design.samePicture.frames.softMax design.samePicture.built.hardMax design.samePicture.built.softMax", { min: 0, max: 1_000_000 }),
  ...many("app.inspectorPort app.web.debugPort", { min: 1024, max: 65_503 }),
  ...many("screens.runs.review.jobs screens.runs.build.jobs", { min: 1, max: 16 }),
  "github.check.timeout": { min: 1, max: 360 }, "screens.sample": { min: 1, max: 200 }, "disk.stale.days": { min: 1 },
  "testdata.limits.areaKB": { min: 1, whole: false }, "testdata.limits.highShare": { min: 0, max: 1, whole: false },
};
const UNITS = { "ask.keep": "days", "efficiency.checkEvery": "chunks", "disk.minimumGb": "GB", "disk.incrementalBelowGb": "GB", "disk.stale.days": "days", "app.runtimeMaxSec": "seconds", "github.check.timeout": "minutes", "testdata.limits.areaKB": "KB", "growth.largeDoc": "bytes", "growth.largePrompt": "bytes", "board.frameMaxBytes": "bytes" };

/** The shape of a text, by its name in the page's rules (SHAPES in features/ask/lib/browser/state.js). */
const SHAPES = {
  ...many("teamServer.tokenEnv board.tokenEnv app.instanceEnv app.sizeEnv", "variable"),
  "teamServer.url": "server", "teamServer.project": "slug49", "app.web.url": "address", "github.repo": "repository", "board.boardId": "digits", "app.name": "word",
  "app.memoryMax": "memory", "logs.ledgerKeepFor": "age", "commits.subject": "subject", "branches.pattern": "pattern",
};
/** The shape of each entry of a list. */
const EACH = { "branches.protected": "pattern", "board.readFrom": "email", "lanes.names": "letters", roles: "role" };

/** The lists the kit does not work without an entry in. */
const NEVER_EMPTY = new Set(["ai.tools", "roles", "buildOrder.groups", "buildOrder.stepWords", "lanes.names", "design.check.sizes", "app.vite.command", "app.try.command", "stories.files"]);
/** The texts that may be empty though their default is not, where empty means none and not the default. */
const EMPTY_TEXT = new Set(["release.tagPrefix", "design.check.skip", "testdata.dir", "testdata.processDoc", "review.rubric", "review.performanceRubric", "review.dataRubric", "review.web"]);
/** The settings a person may have their own of, which one set here is over. */
export const PERSONAL_WORDS = { "ask.open": "Opens as each person chose", "ask.notify": "As each person chose", "ask.remind": "" };

/** What the page holds a setting to, beside its kind, each only when it has one. `list` says it is a list, and `config` is the whole. */
export function limitsOf(path, { list = false, config = {} } = {}) {
  const out = {};
  if (NUMBERS[path]) Object.assign(out, { min: NUMBERS[path].min, whole: NUMBERS[path].whole !== false, ...(NUMBERS[path].max != null ? { max: NUMBERS[path].max } : {}) });
  if (UNITS[path]) out.unit = UNITS[path];
  if (SHAPES[path]) out.shape = SHAPES[path];
  if (EACH[path]) out.each = EACH[path];
  if (list ? !NEVER_EMPTY.has(path) : EMPTY_TEXT.has(path)) out.none = true;
  if (list && NEVER_EMPTY.has(path)) out.must = true;
  if (["design.size", "app.web.size"].includes(path)) out.kind = "size";
  if (["app.vite.command", "app.try.command"].includes(path)) out.kind = "command";
  const words = { "docs.synced": KIT_DOCS, "ask.off": PAGE_PARTS, "logs.looseQuestions": [config.logs?.openQuestions, config.logs?.questionsResolved].filter(Boolean).map((id) => ({ id, label: id })), "docs.longDecisions": [...(config.areas ?? []).filter((area) => area?.prefix), ...(config.decisionTopics ?? [])].map((each) => each?.id).filter(Boolean).map((id) => ({ id, label: id })) }[path];
  if (words) Object.assign(out, { kind: "many", options: words });
  if (path === "docs.synced") out.nullable = { unset: "All of them, and new ones as they come", set: "Only these" };
  if (path === "board.provider") out.fixed = "monday.com is the only board service so far, so there is nothing to choose.";
  if (path === "hooks.chain") out.picks = [".husky", "lefthook", "pre-commit"];
  return out;
}
