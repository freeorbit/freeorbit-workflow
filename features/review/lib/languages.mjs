// The languages a project's code is in, each with its own rubric: rules that
// sharpen the generic code, performance, and data standards for that language.
// `review.languages` maps each to the globs of its files; `wf docs sync` writes
// each one's rubric from the kit's docs/languages/, and a review's scan lists
// the files in scope each one covers, so a pass reads only the rubrics it needs.

import path from "node:path";

import { matcher, parseJson } from "../../../lib/config/config.mjs";
import { languageDoc } from "../../../lib/docs/docsync.mjs";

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

// The backend settings, tests, and lock file are Terraform's too, as TF-SECRET and TF-PIN read them; no other .hcl, such as Packer's.
const TERRAFORM = ["**/*.tf", "**/*.tf.json", "**/*.tfvars", "**/*.tfvars.json", "**/*.tfbackend", "**/*.tftest.hcl", "**/.terraform.lock.hcl", "**/terragrunt.hcl"];
const TYPESCRIPT = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"];

/** Whether a package.json names React; one that is not JSON names nothing. */
function usesReact(text) {
  try {
    const pkg = parseJson(text ?? "");
    return ["dependencies", "devDependencies", "peerDependencies"].some((key) => pkg?.[key] && "react" in pkg[key]);
  } catch {
    return false;
  }
}

/**
 * The review.languages a project's files suggest, from its manifests and file
 * names: `files` are its paths and `read` gives a file's text. Only languages
 * the kit has a rubric for.
 */
export function detectLanguages(files, read) {
  const named = (name) => files.filter((f) => path.basename(f) === name);
  const out = {};
  if (named("Cargo.toml").length) out.rust = ["**/*.rs"];
  const packages = named("package.json");
  if (packages.length) out.typescript = TYPESCRIPT;
  if (packages.some((f) => usesReact(read(f)))) out.react = ["**/*.tsx", "**/*.jsx"];
  if (files.some((f) => /\.bicep(param)?$/.test(f))) out.bicep = ["**/*.bicep", "**/*.bicepparam"];
  // By .tf and .tfvars, or their JSON forms, only: an .hcl file alone may be Packer's or Nomad's.
  if (files.some((f) => /\.tf(vars)?(\.json)?$/.test(f))) out.terraform = TERRAFORM;
  if (files.some((f) => /(^|\/)(pyproject\.toml|setup\.py|requirements[^/]*\.txt)$|\.pyi?$/.test(f))) out.python = ["**/*.py", "**/*.pyi"];
  return out;
}
