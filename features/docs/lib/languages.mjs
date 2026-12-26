// The languages a project's files show, from its manifests and file names, as globs for review.languages: what
// wf docs languages suggests. Only languages the kit has a rubric for.

import path from "node:path";

import { parseJson } from "../../config/lib/config.mjs";

// The backend settings, tests, and lock file are Terraform's too, as TF-SECRET and TF-PIN read them; no other .hcl, such as Packer's.
const TERRAFORM = ["**/*.tf", "**/*.tf.json", "**/*.tfvars", "**/*.tfvars.json", "**/*.tfbackend", "**/*.tftest.hcl", "**/.terraform.lock.hcl", "**/terragrunt.hcl"];
const TYPESCRIPT = ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"];
const SHELL = ["**/*.sh", "**/*.bash", "**/*.zsh", "**/*.bats"];
// The files a shell or a desktop session reads when it starts, by their own names or chezmoi's, such as
// private_dot_zshrc. One of chezmoi's templates, .tmpl, is not plain shell.
const SHELL_START = /^(\.|([a-z]+_)*dot_)(profile|bashrc|bash_(profile|login|logout|aliases)|zshrc|zshenv|zprofile|zlogin|zlogout|xinitrc|xprofile|xsession)$/;
const SHELL_LINE = /^#!\s*\S*\/(env\s+(-\S+\s+)*)?(sh|bash|dash|zsh|bats)(\s|$)/;
const SHELL_NAME = /\.(sh|bash|zsh|bats)$/;

/**
 * Globs for the shell files no extension shows: each of a shell's start files, and each script with no dot in its
 * name whose first line names a shell. A folder with nothing but shell in it is one glob, so a script added later is
 * covered too. The branch hooks the kit writes are left out.
 */
function plainShellGlobs(files, start) {
  const scripts = new Set(
    files.filter((f) => {
      if (path.basename(f).includes(".") || f.startsWith(".workflow/")) return false;
      try {
        return SHELL_LINE.test(start(f) ?? "");
      } catch {
        return false; // a link to a folder, which has no text
      }
    }),
  );
  const mixed = new Set(files.filter((f) => !scripts.has(f) && !SHELL_NAME.test(f)).map((f) => path.posix.dirname(f)));
  const globs = files.flatMap((f) => {
    if (SHELL_START.test(path.basename(f))) return [f];
    if (!scripts.has(f)) return [];
    const folder = path.posix.dirname(f);
    return [folder === "." || mixed.has(folder) ? f : `${folder}/*`];
  });
  return [...new Set(globs)];
}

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
 * names: `files` are its paths, `read` gives a file's text, and `start` its
 * first few hundred bytes. Only languages the kit has a rubric for.
 */
export function detectLanguages(files, read, start = read) {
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
  // A rockspec is Lua too.
  if (files.some((f) => /\.(lua|rockspec)$/.test(f))) out.lua = ["**/*.lua", "**/*.rockspec"];
  const plain = plainShellGlobs(files, start);
  if (plain.length || files.some((f) => SHELL_NAME.test(f))) out.shell = [...SHELL, ...plain];
  return out;
}
