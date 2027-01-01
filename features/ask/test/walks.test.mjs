import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { readWalks } from "../../docs/lib/logs/proof.mjs";
import { recordAnswers } from "../lib/life/answers.mjs";

const config = merge(DEFAULTS, { team: "small", people: [{ name: "Sam", handle: "sam", roles: ["owner", "reviewer"] }, { name: "Bo", handle: "bo", roles: ["developer:frontend"] }] });
const check = (id) => ({ id, text: `Walk ${id}`, type: "one", options: [{ id: "done", label: "Done" }, { id: "object", label: "Object" }] });
const page = (more = {}) => ({ id: "ch-37d-signoff", title: "Sign-off", template: "signoff", chunk: "37d-fe", questions: [check("GM-06.3"), check("GM-06.4"), check("check-3")], ...more });

test("a chunk's sign-off page keeps each walk of an acceptance line in its proof file: who, when, the verdict, and the note", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-walks-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Bo"], { cwd: root });
  const record = { submitted: "2026-12-20T09:30:00Z", by: { "GM-06.3": "Sam" }, answers: { "GM-06.3": { choice: "done", note: "tried with a work and a personal address" }, "GM-06.4": { choice: "object", note: "the error is unclear" }, "check-3": { choice: "done" } } };
  const lines = recordAnswers(root, config, page(), record, "2026-12-21");
  assert.deepEqual(lines, ["GM-06.3, GM-06.4: the walks kept in docs/log/proof/37d-fe.md"], "a check that names no line is no walk; a lane's walks go in its own file");
  const walks = readWalks(readFileSync(join(root, "docs/log/proof/37d-fe.md"), "utf8"));
  assert.deepEqual(walks.get("GM-06.3"), { chunk: "37d-fe", verdict: "done", who: "Sam, owner", date: "2026-12-21", note: "tried with a work and a personal address" }, "the team server's answerer, on the day it was recorded");
  assert.deepEqual(walks.get("GM-06.4"), { chunk: "37d-fe", verdict: "object", who: "unknown", date: "2026-12-21", note: "the error is unclear" }, "a team page with no answerer names nobody, not git's user");
  // A local page, with no answerers: git's user, found in people.
  const local = { submitted: "2026-12-20T09:30:00Z", answers: { "GM-06.3": { choice: "done" } } };
  recordAnswers(root, config, page(), local, "2026-12-22");
  assert.equal(readWalks(readFileSync(join(root, "docs/log/proof/37d-fe.md"), "utf8")).get("GM-06.3").who, "Bo, developer");
});

test("a page that is no chunk's sign-off keeps no walk", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-walks-"));
  const record = { submitted: "2026-12-20T09:30:00Z", answers: { "GM-06.3": { choice: "done" } } };
  assert.deepEqual(recordAnswers(root, config, page({ chunk: "" }), record, "2026-12-21"), []);
  assert.deepEqual(recordAnswers(root, config, page({ template: "decision" }), record, "2026-12-21"), []);
  const escaped = recordAnswers(root, config, page({ chunk: "../../../CLAUDE" }), record, "2026-12-21");
  assert.match(escaped[0], /the walks: not recorded: "\.\.\/\.\.\/\.\.\/CLAUDE" is not a chunk's id/, "a page's chunk names no path outside the folder");
  assert.ok(!existsSync(join(root, "docs/log/proof")));
});

test("a walk is not kept through a link that leads out of the project", { skip: process.platform === "win32" && "Windows lets only some users make a link" }, () => {
  const [root, away] = [mkdtempSync(join(tmpdir(), "wf-walks-")), mkdtempSync(join(tmpdir(), "wf-away-"))];
  writeFileSync(join(away, "mine.txt"), "my own settings\n");
  mkdirSync(join(root, "docs/log/proof"), { recursive: true });
  symlinkSync(join(away, "mine.txt"), join(root, "docs/log/proof/37d-fe.md"));
  const [said] = recordAnswers(root, config, page(), { submitted: "2026-12-20T09:30:00Z", answers: { "GM-06.3": { choice: "done" } } }, "2026-12-21");
  assert.match(said, /^the walks: not recorded: docs\/log\/proof\/37d-fe\.md leads out of the project/);
  assert.equal(readFileSync(join(away, "mine.txt"), "utf8"), "my own settings\n");
});
