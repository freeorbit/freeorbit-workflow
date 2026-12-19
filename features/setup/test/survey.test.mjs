import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { branchForms, refPatternOf, subjectLeads, survey, surveyLines } from "../lib/survey.mjs";

test("branch forms: a tracker's ref after the user, the kit's scope and slug, and the rest", () => {
  const forms = branchForms(["sumneet/2879091174-test-names", "tom/RUM-414-heading", "tom/rum-22-slack", "app/home-page", "dependabot/pip/dash-4.5", "main-copy"]);
  const byForm = Object.fromEntries(forms.map((form) => [form.form, form]));
  assert.equal(forms[0].form, "<user>/<ref>-<slug>");
  assert.equal(byForm["<user>/<ref>-<slug>"].count, 3);
  assert.equal(byForm["<scope>/<slug>"].count, 1);
  assert.equal(byForm.other.count, 2);
  const pattern = new RegExp(byForm["<user>/<ref>-<slug>"].pattern);
  for (const name of ["sumneet/2879091174-test-names", "tom/RUM-414-heading", "tom/rum-22-slack"]) assert.ok(pattern.test(name), name);
  assert.equal(pattern.exec("tom/RUM-414-heading").groups.ref, "RUM-414");
  assert.ok(!pattern.test("app/home-page"));
});

test("the kit's own branch names, with an ID at the start of the slug, are the kit's form, not a tracker's refs", () => {
  const forms = branchForms(["app/chunk-21-scan", "app/app-37-login", "review/sec-043-guard", "workflow/branch-rules"]);
  assert.deepEqual(forms.map((form) => [form.form, form.count]), [["<scope>/<slug>", 4]]);
  assert.equal(subjectLeads(["app: chunk-21 scans the inbox"]).counts.ref, 0);
});

test("a ref pattern covers every number length and key seen, and is empty for none", () => {
  assert.equal(refPatternOf(["2928247994", "293000000", "RUM-12", "rum-4"]), "\\d{9,10}|(?i:RUM)-\\d+");
  assert.equal(refPatternOf(["2928247994"]), "\\d{10}");
  assert.equal(refPatternOf([]), "");
});

test("subjects that lead with a ref, a scope, or neither are counted", () => {
  const leads = subjectLeads(["2928247994: a demo waits for approval (#853)", "RUM-496: shared skills", "docs: say what the code does", "feat(foresight): add hunt", "Merge pull request #8 from x", "Initial commit"]);
  assert.deepEqual(leads.counts, { scope: 2, ref: 2, other: 2 });
  assert.deepEqual(leads.refs, ["2928247994", "RUM-496"]);
});

test("the survey reads a clone: its branches, subjects, agent files, and hook runner, and recommends each", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-survey-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "T");
  writeFileSync(join(root, "AGENTS.md"), "# Our rules\n");
  // The kit's own CLAUDE.md has no wf:local part, only the line sync starts it with.
  writeFileSync(join(root, "CLAUDE.md"), "<!-- From the freeorbit-workflow kit's docs/root/CLAUDE.md. Change it in the kit, then run wf docs sync. -->\n@AGENTS.md\n");
  writeFileSync(join(root, ".pre-commit-config.yaml"), "repos: []\n");
  git("add", ".");
  for (const subject of ["2928247994: one", "2928247995: two", "docs: three"]) git("commit", "-q", "--allow-empty", "-m", subject);
  // The branches are read from the remote's refs, as a clone has them.
  for (const name of ["sumneet/2928247994-one", "tom/2928247995-two", "app/three"]) git("update-ref", `refs/remotes/origin/${name}`, "HEAD");
  const found = survey(root);
  assert.equal(found.base, "main");
  assert.equal(found.branches.looked, 3);
  assert.match(found.branches.recommended, /\(\?<ref>\\d\{10\}\)/);
  // Subjects that lead with a tracker's ref are counted, and the kit's own lead is still the one it sets.
  assert.equal(found.subjects.ref, 2);
  assert.equal(found.subjects.recommended, "{scope}: ");
  assert.equal(found.refs, undefined);
  assert.deepEqual(found.agentFiles.map((file) => [file.file, file.handWritten]), [["AGENTS.md", true], ["CLAUDE.md", false]]);
  assert.deepEqual(found.hooks, { runner: ".pre-commit-config.yaml", recommended: "pre-commit" });
  assert.ok(surveyLines(found).some((line) => line.startsWith("AGENTS.md: ") && line.includes("hand-written")));
});

test("a new clone with nothing to read recommends the kit's defaults", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-survey-"));
  mkdirSync(root, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: root });
  const found = survey(root);
  assert.equal(found.branches.recommended, "");
  assert.equal(found.subjects.recommended, "{scope}: ");
  assert.deepEqual(found.agentFiles, []);
  assert.equal(found.hooks.recommended, "");
});
