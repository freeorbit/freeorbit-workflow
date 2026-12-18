// The languages a project's code is in, each with its own rubric: rules that
// sharpen the generic code, performance, and data standards for that language.
// `review.languages` maps each to the globs of its files; `wf docs sync` writes
// each one's rubric from the kit's sync/languages/, and a review's scan lists
// the files in scope each one covers, so a pass reads only the rubrics it needs.

import { matcher } from "../../config/lib/config.mjs";
import { languageDoc } from "../../docs/lib/sync/sync.mjs";

const LISTED = ".cache/review-scan/languages.txt";

/**
 * The languages a review covers, each { name, files }: on a diff run those
 * whose globs match a file in scope, with those files; on a full run every
 * one, with files null, since the scope is the whole project.
 */
export function languagesIn(languages, { mode, scope }) {
  return Object.entries(languages)
    .map(([name, globs]) => ({ name, files: mode === "full" ? null : scope.filter(matcher(globs)) }))
    .filter((language) => language.files === null || language.files.length);
}

/** The text of languages.txt: each language's rubric, then the files in scope it covers. */
export function languagesText(config, found) {
  return found
    .map(({ name, files }) => {
      const head = `${name}: ${languageDoc(config, name)}`;
      return files ? `${head}\n${files.map((f) => `  ${f}\n`).join("")}` : `${head}, for every file in ${config.review.languages[name].join(", ")}\n`;
    })
    .join("");
}

/** The scan's line naming the language rubrics the passes read, or why there are none. */
export function languageLine(config, found) {
  if (!Object.keys(config.review.languages).length) return "Language rubrics: none; review.languages is not set.";
  if (!found.length) return "Language rubrics: none; no file in scope is in review.languages.";
  return `Language rubrics: ${found.map(({ name }) => languageDoc(config, name)).join(", ")}; the files each covers are in ${LISTED}.`;
}
