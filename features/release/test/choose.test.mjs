import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { normalize } from "../../../lib/ask/spec.mjs";
import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { releaseAdvice, releaseSpec, unreleasedNotes } from "../choose.mjs";

test("a release recommends the open line's next pre-release, else a patch line, and knows when notes are written", () => {
  assert.equal(releaseAdvice([{ kind: "pre-release", version: "0.2.0-rc.2", why: "the next of the open line, after v0.2.0-rc.1" }]).run, "pre-release-1");
  assert.equal(releaseAdvice([{ kind: "patch" }, { kind: "minor" }]).run, "patch");
  assert.equal(unreleasedNotes("# Changelog\n\n## Unreleased\n\n- Fixed the sign-in.\n\n## 0.1.0\n\n- First.\n"), true);
  assert.equal(unreleasedNotes("# Changelog\n\n## Unreleased\n\n## 0.1.0\n\n- First.\n"), false);
});

test("wf choose release writes a launch spec from the tags that builds as it is", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-choose-release-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.email", "t@example.test");
  git("config", "user.name", "t");
  writeFileSync(join(root, "a.txt"), "a\n");
  git("add", ".");
  git("commit", "-qm", "one");
  git("tag", "v0.1.0-rc.1");
  const spec = releaseSpec(root, merge(DEFAULTS, {}));
  assert.deepEqual(normalize(spec).problems, []);
  assert.equal(spec.runs[0].command, "npx wf release check 0.1.0-rc.2");
});
