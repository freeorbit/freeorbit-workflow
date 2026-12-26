import assert from "node:assert/strict";
import { test } from "node:test";

import { detectLanguages } from "../lib/languages.mjs";

const TERRAFORM = ["**/*.tf", "**/*.tf.json", "**/*.tfvars", "**/*.tfvars.json", "**/*.tfbackend", "**/*.tftest.hcl", "**/.terraform.lock.hcl", "**/terragrunt.hcl"];
const SHELL = ["**/*.sh", "**/*.bash", "**/*.zsh", "**/*.bats"];

test("the languages a project's files show, as globs for review.languages", () => {
  const rows = [
    ["a Rust workspace", { "Cargo.toml": "", "crates/a/Cargo.toml": "", "crates/a/src/lib.rs": "" }, { rust: ["**/*.rs"] }],
    ["Node with no React", { "package.json": '{"dependencies":{"fastify":"5"}}', "src/a.ts": "" }, { typescript: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"] }],
    ["React in one package of several", { "package.json": "{}", "apps/web/package.json": '{"dependencies":{"react":"19"}}' }, { typescript: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"], react: ["**/*.tsx", "**/*.jsx"] }],
    ["Bicep templates", { "infra/main.bicep": "", "infra/dev.bicepparam": "" }, { bicep: ["**/*.bicep", "**/*.bicepparam"] }],
    ["Terraform, with its lock file and backend settings", { "infra/envs/dev/main.tf": "", "infra/envs/dev/dev.tfvars": "", "infra/envs/dev/.terraform.lock.hcl": "" }, { terraform: TERRAFORM }],
    ["Terraform in JSON", { "stack/main.tf.json": "" }, { terraform: TERRAFORM }],
    ["an .hcl file alone is not Terraform", { "packer/build.pkr.hcl": "" }, {}],
    ["a package.json that is not JSON is read as no React", { "package.json": "{nope" }, { typescript: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"] }],
    ["Python by its project file, before any code", { "pyproject.toml": "" }, { python: ["**/*.py", "**/*.pyi"] }],
    ["Python by an older project file", { "setup.py": "" }, { python: ["**/*.py", "**/*.pyi"] }],
    ["Python by its requirements, in a folder", { "services/jobs/requirements-dev.txt": "" }, { python: ["**/*.py", "**/*.pyi"] }],
    ["a lone script is Python too", { "tools/fix.py": "" }, { python: ["**/*.py", "**/*.pyi"] }],
    ["Lua, such as an editor's config", { "nvim/init.lua": "", "nvim/lazy-lock.json": "" }, { lua: ["**/*.lua", "**/*.rockspec"] }],
    ["Lua by its rockspec alone", { "kit-1.0-1.rockspec": "" }, { lua: ["**/*.lua", "**/*.rockspec"] }],
    ["shell scripts by extension", { "scripts/backup.sh": "#!/bin/sh\n" }, { shell: SHELL }],
    ["shell scripts with no extension, by their first line, in a folder with other files", { "bin/dots": "#!/bin/bash\n", "bin/env": "#!/usr/bin/env -S bash -e\n", "bin/tool": "#!/usr/bin/env node\n", "bin/fish": "#!/usr/bin/fish\n", "bin/odd": "#!/opt/bash/bin/python\n", LICENSE: "MIT" }, { shell: [...SHELL, "bin/dots", "bin/env"] }],
    ["a folder of nothing but shell is one glob, so a new script is covered", { "bin/dots": "#!/bin/bash\n", "bin/more": "#!/bin/sh", "bin/old.sh": "", "bin/sub/a.md": "" }, { shell: [...SHELL, "bin/*"] }],
    ["a script at the root is named by its path", { build: "#!/bin/sh\n" }, { shell: [...SHELL, "build"] }],
    ["the start files of a shell or a session, by name, chezmoi's too, and no other dotfile", { ".zshrc": "", ".xinitrc": "", "home/dot_bash_profile": "", "home/private_dot_zshenv": "", "home/dot_zshrc.tmpl": "", ".envrc": "#!/bin/sh\n" }, { shell: [...SHELL, ".zshrc", ".xinitrc", "home/dot_bash_profile", "home/private_dot_zshenv"] }],
    ["the branch hooks the kit writes are not the project's shell", { ".workflow/hooks/pre-commit": "#!/bin/sh\n" }, {}],
    ["nothing the kit has rules for", { "main.go": "", "README.md": "" }, {}],
  ];
  for (const [what, files, want] of rows) assert.deepEqual(detectLanguages(Object.keys(files), (p) => files[p]), want, what);
});

test("a path that cannot be read, such as a link to a folder, is no shell script", () => {
  const read = (p) => {
    if (p === "current") throw Object.assign(new Error("EISDIR: illegal operation on a directory, read"), { code: "EISDIR" });
    return "#!/bin/sh\n";
  };
  assert.deepEqual(detectLanguages(["current", "bin/run"], read), { shell: [...SHELL, "bin/*"] });
});
