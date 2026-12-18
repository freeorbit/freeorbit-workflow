import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { loadConfig, merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { KIT_DOCS, shipped } from "../../../lib/docs/docsync.mjs";
import { detectLanguages, languageLine, languagesIn } from "../lib/languages.mjs";
import { scan } from "../lib/review.mjs";

const LANGUAGES = {
  rust: ["**/*.rs"],
  typescript: ["**/*.ts", "**/*.tsx"],
  react: ["web/**/*.tsx"],
};
const TERRAFORM = ["**/*.tf", "**/*.tf.json", "**/*.tfvars", "**/*.tfvars.json", "**/*.tfbackend", "**/*.tftest.hcl", "**/.terraform.lock.hcl", "**/terragrunt.hcl"];

test("the languages in a review's scope, each with its files; a file can be in two, as React is in TypeScript", () => {
  const rows = [
    ["a diff run, by the files it touches", { mode: "diff", scope: ["crates/a.rs", "web/b.tsx", "README.md"] }, [
      { name: "rust", files: ["crates/a.rs"] },
      { name: "typescript", files: ["web/b.tsx"] },
      { name: "react", files: ["web/b.tsx"] },
    ]],
    ["a diff run leaves out a language it does not touch", { mode: "diff", scope: ["tools/x.ts"] }, [{ name: "typescript", files: ["tools/x.ts"] }]],
    ["a full run takes every language", { mode: "full", scope: [] }, [{ name: "rust", files: null }, { name: "typescript", files: null }, { name: "react", files: null }]],
  ];
  for (const [what, run, want] of rows) assert.deepEqual(languagesIn(LANGUAGES, run), want, what);
  assert.deepEqual(languagesIn({}, { mode: "full", scope: [] }), [], "no languages set");
});

test("the scan's line names each language rubric to read, or why there is none", () => {
  const config = merge(DEFAULTS, { review: { languages: LANGUAGES } });
  assert.equal(languageLine(merge(DEFAULTS, {}), []), "Language rubrics: none; review.languages is not set.");
  assert.equal(languageLine(config, []), "Language rubrics: none; no file in scope is in review.languages.");
  assert.equal(
    languageLine(config, [{ name: "rust", files: ["a.rs"] }, { name: "react", files: ["b.tsx"] }]),
    "Language rubrics: docs/workflow/languages/rust.md, docs/workflow/languages/react.md; the files each covers are in .cache/review-scan/languages.txt.",
  );
});

test("a scan writes which files each language rubric covers", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-lang-"));
  const sh = (...args) => execFileSync("git", args, { cwd: root });
  sh("init", "-q");
  sh("config", "user.email", "t@example.test");
  sh("config", "user.name", "t");
  writeFileSync(join(root, "a.txt"), "a\n");
  sh("add", ".");
  sh("commit", "-qm", "base");
  writeFileSync(join(root, "lib.rs"), "fn a() {}\n");
  writeFileSync(join(root, "notes.txt"), "n\n");
  const config = merge(DEFAULTS, { review: { languages: LANGUAGES } });
  const diff = await scan(root, config, { mode: "diff", since: "HEAD" });
  const file = join(root, ".cache/review-scan/languages.txt");
  assert.deepEqual(diff.languages, [{ name: "rust", files: ["lib.rs"] }]);
  assert.equal(readFileSync(file, "utf8"), "rust: docs/workflow/languages/rust.md\n  lib.rs\n");
  const full = await scan(root, config, { mode: "full" });
  assert.equal(full.languages.length, 3);
  assert.match(readFileSync(file, "utf8"), /^rust: docs\/workflow\/languages\/rust\.md, for every file in \*\*\/\*\.rs\n/);
  await scan(root, merge(DEFAULTS, {}), { mode: "full" });
  assert.equal(existsSync(file), false, "no languages, no file");
});

test("Terraform's globs take its code, values, backend settings, and lock file in any folder, and nothing else", () => {
  const scope = ["main.tf", "infra/envs/dev/network.tf", "infra/envs/dev/dev.tfvars", "infra/envs/dev/dev.s3.tfbackend", "infra/envs/dev/.terraform.lock.hcl", "stack/main.tf.json", "infra/tests/network.tftest.hcl", "live/terragrunt.hcl", "infra/README.md", "packer/build.pkr.hcl", "infra/terraform.tfstate", "apps/api/main.py"];
  const want = scope.slice(0, 8);
  assert.deepEqual(languagesIn({ terraform: TERRAFORM }, { mode: "diff", scope }), [{ name: "terraform", files: want }]);
});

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

test("review.languages takes a list of globs for each language, and review.dataEngines a list of names", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-lang-config-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const write = (languages) => {
    execFileSync("mkdir", ["-p", join(root, ".workflow")]);
    writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ review: { languages } }));
  };
  write({ rust: ["**/*.rs"] });
  assert.deepEqual(loadConfig(root).review.languages, { rust: ["**/*.rs"] });
  write({ rust: "**/*.rs" });
  assert.throws(() => loadConfig(root), /review\.languages\.rust is a list of globs/);
  write({ rust: [] });
  assert.throws(() => loadConfig(root), /review\.languages\.rust is a list of globs/);
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ review: { dataEngines: "postgres" } }));
  assert.throws(() => loadConfig(root), /review\.dataEngines is a list of names, such as \["postgres"\], not "postgres"/);
});

// Each rule a language rubric adds sharpens a rule of the generic ones, which it names; it never stands alone.
test("each language rubric has its three passes' sections, a project part, and rules that each name the generic rule they sharpen", () => {
  const kit = new URL("../../../docs/", import.meta.url);
  const generic = ["code-standards", "performance-standards", "data-standards"].map((name) => readFileSync(new URL(`workflow/${name}.md`, kit), "utf8")).join("\n");
  const known = new Set([...generic.matchAll(/\*\*([A-Z]+-[A-Z]+)\.\*\*/g)].map((match) => match[1]));
  const names = shipped(KIT_DOCS, "languages");
  assert.deepEqual(names, ["bicep", "python", "react", "rust", "terraform", "typescript"]);
  const prefixes = new Set();
  for (const name of names) {
    const text = readFileSync(new URL(`languages/${name}.md`, kit), "utf8");
    const headings = [...text.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
    assert.deepEqual(headings, ["Structure", "Security", "Performance", "This project's", "Sources"], name);
    assert.match(text, new RegExp(`^<!-- wf:local ${name} -->$`, "m"), `${name}: the project's part`);
    const rules = [...text.matchAll(/^- \*\*([A-Z]+)-([A-Z]+)\.\*\* (.*)$/gm)];
    assert.ok(rules.length >= 5, `${name} has its rules`);
    const prefix = new Set(rules.map((rule) => rule[1]));
    assert.equal(prefix.size, 1, `${name}: one prefix`);
    assert.ok(!prefixes.has([...prefix][0]), `${name}: a prefix of its own`);
    prefixes.add([...prefix][0]);
    for (const [, , id, body] of rules) {
      const sharpens = body.match(/Sharpens ([A-Z]+-[A-Z]+)\./)?.[1];
      assert.ok(sharpens && known.has(sharpens), `${name} ${id}: names a generic rule it sharpens, not ${sharpens}`);
    }
    for (const line of text.split("\n")) assert.ok(line.split(/\s+/).length <= 60, `${name}: ${line.slice(0, 40)}`);
  }
});
