import assert from "node:assert/strict";
import { test } from "node:test";

import { detectLanguages } from "../lib/languages.mjs";

const TERRAFORM = ["**/*.tf", "**/*.tf.json", "**/*.tfvars", "**/*.tfvars.json", "**/*.tfbackend", "**/*.tftest.hcl", "**/.terraform.lock.hcl", "**/terragrunt.hcl"];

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
    ["nothing the kit has rules for", { "main.go": "", "README.md": "" }, {}],
  ];
  for (const [what, files, want] of rows) assert.deepEqual(detectLanguages(Object.keys(files), (p) => files[p]), want, what);
});
