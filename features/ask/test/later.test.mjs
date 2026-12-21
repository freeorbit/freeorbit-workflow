// Open questions asked again on this machine, with no team server: wf question ask builds a page of them, each as it
// was asked, with where they came from; wf ask record on it notes each answer under its row, once; and resolve keeps
// that answer in the resolved log.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { runAsk } from "../lib/command.mjs";
import { runAskAgain } from "../lib/command/record.mjs";
import { laterPageId } from "../lib/life/later.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { emptyOpen, emptyResolved, resolveQuestion } from "../../docs/lib/logs/questions.mjs";

process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-ask-later-state-"));

const why = (id) => ({ id, label: id.toUpperCase(), why: `${id}, as it says.` });

test("a question left for later is asked again here as it was asked, and its answer goes under its row once", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "wf-ask-later-"));
  mkdirSync(join(root, ".workflow"));
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, ".workflow/config.json"), "{}");
  writeFileSync(join(root, "package.json"), "{}");
  const openLog = join(root, DEFAULTS.logs.openQuestions);
  writeFileSync(openLog, emptyOpen({ decisions: "decisions", resolved: "questions-resolved.md" }));
  writeFileSync(join(root, DEFAULTS.logs.questionsResolved), emptyResolved({ decisions: "decisions", open: "open-questions.md" }));
  spawnSync("git", ["init", "-q", "-b", "work/route"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  t.after(() => process.chdir(cwd));
  const out = [];
  const log = (line) => out.push(line);
  const said = () => out.splice(0).join("\n");
  const page = {
    id: "route",
    title: "Route for the safe walk",
    intro: "Which way the walk goes.",
    questions: [
      { id: "path", text: "Which path?", type: "one", options: [why("park"), why("street")], recommended: "park", why: "Quieter." },
      { id: "length", text: "How long is the walk?", type: "text" },
    ],
  };
  writeFileSync(join(root, "p.json"), JSON.stringify(page));
  assert.equal(await runAsk(["page", "p.json"], log), 0);
  const spec = JSON.parse(readFileSync(join(root, ".cache/view/ask/route/spec.json"), "utf8"));
  writeFileSync(join(root, "back.json"), JSON.stringify({ id: "route", hash: spec.hash, answers: { path: { decide: "later", note: "After dark?" }, length: { text: "Two miles." } } }));
  assert.equal(await runAsk(["import", "back.json"], log), 0);
  assert.equal(await runAsk(["record", "route"], log), 0);
  assert.match(said(), /path: open question Q-001, for owner/);

  // Asked again here: one page, the question as it was asked, with where it came from.
  assert.equal(await runAskAgain(["Q-001"], log), 0);
  // Its own id, never the team server's page of the same questions.
  const id = laterPageId("route", ["Q-001"], "work/route#here");
  assert.match(said(), new RegExp(`Q-001: ${id}, http`));
  const again = JSON.parse(readFileSync(join(root, `.cache/view/ask/${id}/spec.json`), "utf8"));
  assert.equal(again.local, true, "kept on this machine");
  assert.deepEqual(again.questions[0].options.map((o) => o.why), ["park, as it says.", "street, as it says."]);
  assert.equal(again.questions[0].recommended, "park");
  assert.match(again.questions[0].detail, /Left for later: After dark\?/);
  assert.match(JSON.stringify(again.sections[0]), /Which way the walk goes\.[\s\S]*Two miles\./);
  assert.equal(again.later.questions["q-001"].qid, "Q-001");

  // Answered there and recorded: the answer goes under its row, once.
  writeFileSync(join(root, "back2.json"), JSON.stringify({ id, hash: again.hash, answers: { "q-001": { choice: "street", note: "lit at night" } } }));
  assert.equal(await runAsk(["import", "back2.json"], log), 0);
  said();
  assert.equal(await runAsk(["record", id], log), 0);
  assert.match(said(), /q-001: Q-001 answered: “street STREET \(note: lit at night\)”\. Make it a decision, then npx wf question resolve Q-001/);
  assert.match(readFileSync(openLog, "utf8"), new RegExp(`- Answer \\(on the ask page ${id}, \\d{4}-\\d{2}-\\d{2}\\): street STREET \\(note: lit at night\\)`));
  assert.equal(await runAsk(["record", id], log), 0);
  assert.match(said(), /q-001: Q-001 has this answer already/);
  assert.equal(readFileSync(openLog, "utf8").match(/Answer \(on the ask page/g).length, 1);
  // Reworded in the log since, it is asked again in the log's words, saying what it asked before.
  writeFileSync(openLog, readFileSync(openLog, "utf8").replace("| Q-001 | Which path? |", "| Q-001 | Which path after dark? |"));
  assert.equal(await runAskAgain(["Q-001"], log), 0);
  const reworded = JSON.parse(readFileSync(join(root, `.cache/view/ask/${id}/spec.json`), "utf8")).questions[0];
  assert.equal(reworded.text, "Which path after dark?");
  assert.match(reworded.detail, /^Reworded since it was asked; it asked: “Which path\?”\./);
  assert.equal(reworded.options.length, 2, "still as it was asked");
  // Resolved, its answer goes with it to the resolved log.
  resolveQuestion(root, DEFAULTS, "Q-001", "none: decided here", "2026-12-19");
  assert.match(readFileSync(join(root, DEFAULTS.logs.questionsResolved), "utf8"), new RegExp(`- \\*\\*Q-001\\.\\*\\* Answer \\(on the ask page ${id}, `));
  // A Q-ID that is not open is said.
  await assert.rejects(runAskAgain(["Q-009"], log), /Q-009 is not in/);
});
