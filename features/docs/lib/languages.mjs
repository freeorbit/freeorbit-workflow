// The languages a project's files show, from its manifests and file names, as globs for review.languages: what
// wf docs languages suggests. Only languages the kit has a rubric for.

import path from "node:path";

import { parseJson } from "../../config/lib/config.mjs";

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
