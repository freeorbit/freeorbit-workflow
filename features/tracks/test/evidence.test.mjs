import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { withBypass, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { runEvidence } from "../lib/evidence.mjs";
import { DONE, NOTES, ORDER, RUNS, done, order, plan, repo, row } from "./fixture.mjs";

const PROOF = "docs/log/proof/CH-02.md";
const proof = (...rows) => withPart("", "CH-02", `Stories: GM-01.\n\n### Story GM-01\n\n| Line | How it was proven | By |\n| --- | --- | --- |\n${rows.map(([line, how, by]) => `| GM-01.${line} | ${how} | ${by} |`).join("\n")}`);
/** The test file with only the first line in it, and with none, for a chunk closed with the others shown by no test. */
const CITED = { "tests/sign-in.sh": "# GM-01.1\n" };
const UNCITED = { "tests/sign-in.sh": "true\n" };
const PROVEN = proof([1, "test", '"a code" in t.py:2'], [2, "walked", "Sam"], [3, "later", "CH-03"]);

/** The chunk's page made: the exit code, what was printed, and the page. With no environment, so CI's own repository is not the project's. */
function made(project, chunk = "CH-02", options = {}) {
  const lines = [];
  const code = runEvidence(project.project(), ["--chunk", chunk], { log: (line) => lines.push(line), today: "2026-12-31", env: {}, ...options });
  return { code, lines, page: code ? "" : project.read(`.cache/evidence/${chunk}.md`) };
}
const said = ({ lines }, part) => lines.find((line) => line.startsWith(`${part}: `))?.slice(part.length + 2);
const missing = ({ lines }) => lines.filter((line) => line.startsWith("- "));
const closed = { [ORDER]: order(row("CH-03", { stories: "None" })), [DONE]: done(row("CH-02", { status: "Done", client: "You can sign in." })) };

test("a chunk that is whole says each part in plain words, and that nothing is missing", () => {
  const run = made(repo({ files: { ...closed, [PROOF]: PROVEN, ...CITED, "docs/ch-02-x.md": `${plan("Move", "Done")}${RUNS}| 2026-12-30 | test | The move | It took 4 minutes | nothing |\n` } }));
  assert.equal(run.code, 0);
  assert.deepEqual(run.lines, [
    "CH-02: Sign in",
    "You can sign in.",
    "Done.",
    "Checks: 2 of 3 promises checked: 1 by a test and 1 by a person. 1 left to a later chunk.",
    "Runs of the real thing: Tried for real once, on a test system. The last was on 2026-12-30, and went as written.",
    "Plan: Move, 1 of 1 step done.",
    "Pull requests: This branch, uplink/ch-02-sign-in, is not merged yet.",
    "Questions: None is open.",
    "Nothing is missing that the repository can show.",
    "The page: .cache/evidence/CH-02.md",
  ]);
  assert.match(run.page, /^# Evidence for CH-02: Sign in\n\n> You can sign in\.\n\nDone\. Built on 2026-12-31 from uplink\/ch-02-sign-in at [0-9a-f]+/);
  assert.match(run.page, /## At a glance\n\n- \*\*Checks\.\*\* 2 of 3[^]*\*\*Off in this project\.\*\* testdata, review, screens\.\n\n## Still missing\n\nNothing is missing that the repository can show\.\n\n## For the team/);
  assert.match(run.page, /\| 2026-12-30 \| test \| The move \| It took 4 minutes \| nothing \| \[docs\/ch-02-x\.md\]\(\.\.\/\.\.\/docs\/ch-02-x\.md\) \|/);
});

test("what is missing comes from each part, by name, and a bypass shows with test data off", () => {
  const walks = new Map([["GM-01.2", { chunk: "CH-02", verdict: "object", who: "Sam, owner", date: "2026-12-30", note: "It signed me out" }]]);
  const text = withBypass(withWalks(proof([1, "not proven", "nothing cites it"], [2, "test", "t.py"], [3, "walk", "on the sign-off page"]), "CH-02", walks), "CH-02", { who: "sam", date: "2026-12-30", reason: "Only CI has the device" });
  const run = made(repo({ files: { ...closed, [PROOF]: text, ...UNCITED, "docs/ch-02-x.md": `${plan("Move", "Now", "Later: after 1.1")}${RUNS}| 2026-12-30 | test | The move | | nothing |\n`, "docs/runbooks/ch-02-go.md": "# Go\n", "docs/log/open-questions.md": "# Open\n\n## CH-02: Sign in\n\n| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |\n| Q-012 | How long is a code good for? | owner | dev | GM-01 | 2026-12-01 |\n" } }));
  assert.match(said(run, "Checks"), /^0 of 3 promises checked\. The full check was bypassed by sam on 2026-12-30: Only CI has the device$/);
  assert.deepEqual(missing(run), [
    "- Settle GM-01.2, which someone objected to on CH-02's sign-off page, then have it signed off again there, or on a later day",
    "- Ask the owner to try GM-01.3 by hand and sign off",
    "- Prove GM-01.1, which nothing shows yet: a test that names it, a walk by hand, or a row that leaves it to a later open chunk",
    "- Put right the run at docs/ch-02-x.md:16: it says nothing under What happened",
    "- Write up what happened when docs/runbooks/ch-02-go.md was followed, under ## Runs, or write \"Not followed\" there",
    "- Put right the Status of W-GM-01 in the plan: the chunk is done, and they say otherwise",
    "- Q-012 waits on owner: How long is a code good for?",
  ]);
});

test("several plans and runbooks each show their own state, and a shared one's open steps and other chunks' runs are not this chunk's", () => {
  const run = made(repo({ files: {
    ...closed,
    "docs/ch-02-a.md": plan("A", "Done", "Done"),
    "docs/ch-02-03-b.md": plan("B", "Done", "Now"),
    "docs/runbooks/ch-02-go.md": `# Go\n${RUNS}| 2026-12-29 | live | The switch | Up in a minute | nothing |\n`,
    "docs/runbooks/restore.md": `# Restore\n${RUNS}| 2026-12-28 | drill | CH-02: a restore | 14 minutes | nothing |\n| 2026-12-30 | drill | CH-03: a restore | 9 minutes | nothing |\n| 2026-12-27 | drill | A practice | 20 minutes | nothing |\n`,
    [NOTES]: "# uplink\n\n### CH-02\n\n- Runbook: docs/runbooks/restore.md\n",
  } }));
  assert.equal(said(run, "Plan"), "2 plans: B, 1 of 2 steps done; A, 2 of 2 steps done.");
  assert.equal(said(run, "Runs of the real thing"), "Tried for real once, on the live system. Practised 2 times. The last was on 2026-12-29, and went as written.");
  assert.doesNotMatch(run.page, /9 minutes/);
  assert.match(run.page, /\| \[docs\/runbooks\/restore\.md\]\([^)]*\) \| 2 \|\n\| \[docs\/runbooks\/ch-02-go\.md\]\([^)]*\) \| 1 \|/);
  assert.deepEqual(missing(run), []);
});

test("a run elsewhere counts when it names the chunk, or a story no other chunk builds", () => {
  const restore = `# Restore\n${RUNS}| 2026-12-28 | drill | For GM-01 | 14 minutes | nothing |\n| 2026-12-29 | drill | For CH-02 | 13 minutes | nothing |\n`;
  const alone = made(repo({ files: { ...closed, "docs/restore.md": restore } }));
  assert.equal(said(alone, "Runs of the real thing"), "Practised 2 times. The last was on 2026-12-29, and went as written.");
  const shared = made(repo({ files: { [ORDER]: order(row("CH-02"), row("CH-03")), "docs/restore.md": restore } }));
  assert.equal(said(shared, "Runs of the real thing"), "Practised once. The last was on 2026-12-29, and went as written.");
});

test("the pull requests come from their Track: lines, with the questions they settled, and this branch says it is not merged", () => {
  const project = repo();
  project.git("switch", "-q", "main");
  const body = "Track: chunk CH-02, CH-03\n\n## Questions asked in this chunk\n\n| Question | Answer | Decision |\n| --- | --- | --- |\n| Q-009 Which code? | Eight digits | D-GM-001 |\n| Q-010 How long? | Open: waits on owner. | none yet |";
  project.commit("uplink: the form (#7)", body);
  project.git("remote", "add", "origin", "https://github.com/acme/field-app.git");
  project.git("switch", "-q", "uplink/ch-02-sign-in");
  project.git("rebase", "-q", "main");
  project.git("update-ref", "refs/remotes/origin/uplink/ch-02-more", "HEAD");
  const run = made(project);
  assert.match(said(run, "Pull requests"), /^1 pull request merged, the last on \d{4}-\d\d-\d\d\. This branch, uplink\/ch-02-sign-in, is not merged yet\.$/);
  assert.match(run.page, /\| \[#7\]\(https:\/\/github\.com\/acme\/field-app\/pull\/7\) \|/);
  assert.match(made(project, "CH-02", { env: { GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "acme/in-ci" } }).page, /\(https:\/\/github\.com\/acme\/in-ci\/pull\/7\)/, "in CI, the repository it says it is in");
  assert.match(run.page, /Other branches named after it, as this clone last saw them: uplink\/ch-02-more\./);
  assert.equal(said(run, "Questions"), "1 asked and answered.");
  assert.match(run.page, /\| Q-009 Which code\? \| Eight digits \| D-GM-001 \|/);
});

const LEDGER = (findings) => `# Review\n\nBranch: uplink/form\n\nLast reviewed: abc1234 on 2026-12-30\nLast run: light on 2026-12-30\n\n${findings.map(([id, status]) => `### ${id}\n\n**A fault**\n\n| Field | Value |\n| --- | --- |\n| Status | ${status} |\n| Severity | high |\n| Where | \`a.js:1\` |\n`).join("\n")}`;
const reviewOn = { features: { board: "off", testdata: "off", review: "on", screens: "off" } };

test("a merged review is found by the commit that added its file, after the ledger folds it, with each finding as it stands now", () => {
  const project = repo({ config: reviewOn });
  project.git("switch", "-q", "main");
  const folder = "docs/log/review/reviews";
  project.write({ [`${folder}/2026-12-30-uplink--form.md`]: LEDGER([["SEC-001", "proposed"], ["SEC-002", "proposed"], ["SEC-003", "proposed"], ["SEC-004", "proposed"]]) });
  project.commit("uplink: the form (#7)", "Track: chunk CH-02");
  project.write({ [`${folder}/2026-12-30-uplink--other.md`]: LEDGER([["SEC-009", "proposed"]]) });
  project.commit("uplink: another (#8)", "Track: chunk CH-03");
  project.git("rm", "-q", "-r", folder);
  project.write({ [`${folder}/2026-W53.md`]: LEDGER([["SEC-001", "proposed"], ["SEC-002", "deferred"], ["SEC-003", "verified"], ["SEC-009", "proposed"]]).replace("uplink/form", "several, folded by week") });
  project.commit("review: fold (#9)", "Track: quick");
  const run = made(project);
  assert.equal(said(run, "Code review"), "Reviewed on 1 branch: 4 findings, 2 settled, 1 still open, 1 put off.");
  assert.deepEqual(missing(run), ["- Settle 1 open finding: SEC-001"]);
  // The review's part is a summary by default: the run, a count by severity, and only what is still to settle.
  assert.match(run.page, /### Code review\n\n- [^\n]*uplink--form\.md: light on 2026-12-30\n\n\| Severity \| Found \| Settled \| Still open \| Put off \|\n[^\n]*\n\| High \| 4 \| 2 \| 1 \| 1 \|\n\nStill to settle:\n\n[^]*\| SEC-001 \| high \| A fault \| waits for the reviewer's word \|\n\nTo list every finding here: `npx wf config set tracks\.evidence\.full '\["checks",[^']*,"feedback","review"\]' --write`\./);
  assert.doesNotMatch(run.page, /SEC-00[2-9]/);
  project.write({ ".workflow/config.json": JSON.stringify({ ...JSON.parse(project.read(".workflow/config.json")), tracks: { ...JSON.parse(project.read(".workflow/config.json")).tracks, evidence: { full: ["review"] } } }) });
  const full = made(project);
  assert.match(full.page, /\| SEC-004 \| high \| A fault \| settled, and pruned from the ledger \|/);
  assert.match(full.page, /\| SEC-002 \| high \| A fault \| put off \|/);
  assert.doesNotMatch(full.page, /SEC-009|\| Put off \||To list every finding/);
  assert.deepEqual(full.lines, run.lines, "what is printed, and what is missing, do not change with it");
});

test("a part left out still says what is nobody's to do: a bypass, what is not known, a pull request with no review, and what was put off", () => {
  const without = (...parts) => ({ tracks: { sentences: "off", evidence: { leaveOut: parts } } });
  const left = ({ lines }) => lines.find((line) => line.startsWith("Left out by"));
  const bypassed = made(repo({ files: { ...closed, [PROOF]: withBypass(PROVEN, "CH-02", { who: "sam", date: "2026-12-30", reason: "Only CI has the device" }), ...CITED }, config: without("checks") }));
  assert.match(left(bypassed), /^Left out by tracks\.evidence\.leaveOut: Checks\. What is still missing from it is listed all the same\. Checks: The full check was bypassed by sam on 2026-12-30: Only CI has the device$/);
  assert.match(bypassed.page, /- \*\*Left out by [^\n]*bypassed by sam/);
  const old = repo({ files: closed, config: without("checks") });
  old.git("switch", "-q", "main");
  assert.match(left(made(old)), /Checks: Not known: how its lines were checked was not written down/);

  const reviewed = repo({ files: closed, config: { ...reviewOn, ...without("review", "questions") } });
  reviewed.git("switch", "-q", "main");
  reviewed.write({ "docs/log/review/reviews/2026-12-30-uplink--form.md": LEDGER([["SEC-001", "deferred"]]) });
  reviewed.commit("uplink: the form (#7)", "Track: chunk CH-02");
  reviewed.commit("uplink: more (#8)", "Track: chunk CH-02");
  assert.match(left(made(reviewed)), /: Code review, Questions\. [^:]* Code review: 1 finding put off\. 1 pull request of it has no review recorded\.$/);
});

test("the count by severity puts the worst first, takes High and high as one, and lists nothing to settle when all is put off or settled", () => {
  const project = repo({ config: reviewOn });
  const text = LEDGER([["SEC-001", "deferred"], ["SEC-002", "verified"], ["SEC-003", "deferred"], ["SEC-004", "deferred"]]).replace("| Severity | high |", "| Severity | Low |").replace("| Severity | high |", "| Severity | High |");
  project.write({ "docs/log/review/reviews/2026-12-31-uplink--ch-02-sign-in.md": text });
  const { page } = made(project);
  assert.match(page, /\| High \| 3 \| 1 \| 0 \| 2 \|\n\| Low \| 1 \| 0 \| 0 \| 1 \|\n\nTo list every finding/);
  assert.doesNotMatch(page, /Still to settle|SEC-00/);
});

test("a part cut short keeps its sentence, one left out is named, and what either misses is still listed", () => {
  const files = { ...closed, [PROOF]: proof([1, "not proven", "nothing cites it"], [2, "walked", "Sam"], [3, "walked", "Sam"]), ...UNCITED, "docs/ch-02-x.md": `${plan("Move", "Now")}${RUNS}| 2026-12-30 | test | The move | It worked | nothing |\n` };
  const every = made(repo({ files }));
  const some = made(repo({ files, config: { tracks: { sentences: "off", evidence: { full: ["runs", "plan"], leaveOut: ["plan", "questions"] } } } }));
  assert.deepEqual(missing(some), missing(every));
  assert.ok(missing(some).some((line) => /GM-01\.1/.test(line)) && missing(some).some((line) => /in the plan/.test(line)), "a gap in each of them");
  assert.equal(said(some, "Checks"), said(every, "Checks"));
  assert.deepEqual([said(some, "Plan"), said(some, "Questions")], [undefined, undefined]);
  assert.ok(some.lines.includes("Left out by tracks.evidence.leaveOut: Plan, Questions. What is still missing from them is listed all the same."));
  assert.match(some.page, /- \*\*Left out by `tracks\.evidence\.leaveOut`\.\*\* Plan, Questions\./);
  assert.deepEqual([...some.page.matchAll(/^### (.*)$/gm)].map(([, title]) => title), ["Runs of the real thing"], "left out wins over in full, and a part cut short has no section");
  const none = made(repo({ files, config: { tracks: { sentences: "off", evidence: { full: [] } } } }));
  assert.doesNotMatch(none.page, /For the team/);
  assert.throws(() => repo({ config: { tracks: { evidence: { leaveOut: ["reviews"] } } } }).project(), /tracks\.evidence\.leaveOut is a list of any of checks, runs, review/);
});

test("this branch's own review counts before it is merged, and none is only said where one could be known", () => {
  const own = repo({ config: reviewOn });
  assert.deepEqual([said(made(own), "Code review"), missing(made(own))], ["None on this branch yet.", ["- Review its code: no review is recorded for it"]]);
  own.write({ "docs/log/review/reviews/2026-12-31-uplink--ch-02-sign-in.md": LEDGER([]) });
  assert.equal(said(made(own), "Code review"), "Reviewed on 1 branch: 0 findings.");

  const old = repo({ files: closed, config: reviewOn });
  old.git("switch", "-q", "main");
  assert.deepEqual([said(made(old), "Code review"), missing(made(old)).filter((line) => /[Rr]eview/.test(line))], ["Not known: no merged pull request says it built it.", []]);
  old.commit("uplink: a fix (#9)", "Track: chunk CH-02 (follow-up)");
  assert.equal(said(made(old), "Code review"), "Not known: no merged pull request says it built it.", "a follow-up alone says nothing of the build's review");
  old.commit("uplink: more (#10)", "Track: chunk CH-02");
  assert.equal(said(made(old), "Code review"), "None is recorded in its pull requests.");
  old.write({ "docs/log/review/findings.md": "# Findings\n" });
  old.commit("uplink: reviewed (#11)", "Track: chunk CH-02");
  assert.equal(said(made(old), "Code review"), "Reviewed in the shared ledger, where a finding does not say its chunk.");
});

test("the screens, the test data, and the client's feedback give their parts while they are on", () => {
  const project = repo({
    files: {
      ...closed,
      "docs/uplink/screens.md": "# Screens\n\n| Frame | Stories | Reach |\n| --- | --- | --- |\n| `sign-in` | GM-01 | `start` |\n| `code` | GM-01 | none, CH-02: later |\n| `next` | GM-01 | none, CH-03: later |\n",
      "docs/uplink/test-data/README.md": "# Test data\n",
      "docs/log/feedback.md": "# Client feedback\n\n## GM-01\n\n| Source | Said | From | Type | What they ask | Outcome | Led to |\n| --- | --- | --- | --- | --- | --- | --- |\n| monday 1234567.1 | 2026-12-22T10:05:12Z | client (acme, monday) | change | Show the minutes left | new | |\n| monday 1234567.2 | 2026-12-22T10:05:12Z | client (acme, monday) | change | Bigger text | done | CH-02 |\n",
    },
    config: { features: { board: "on", testdata: "on", review: "off", screens: "on" }, screens: { scope: "tools/scope.mjs" }, design: { screens: "screens.md" }, testdata: { chunkScope: "all" } },
  });
  const run = made(project);
  assert.equal(said(run, "Screens"), "1 of 3 designed screens is opened by a check.");
  assert.equal(said(run, "Client feedback"), "2 points on its stories: 1 new, 1 done.");
  assert.deepEqual(missing(run), ["- Write down how its lines were checked: npx wf proof --chunk CH-02", "- Have a check open code, as npx wf screens --gate CH-02 says", "- Decide on 1 point of feedback on GM-01, in docs/log/feedback.md"]);

  project.write({ [PROOF]: PROVEN });
  assert.match(missing(made(project))[0], /^- Prove GM-01\.1, GM-01\.2, which nothing in the code shows any more: npx wf testdata trace --chunk CH-02$/, "a test taken out since");
});

test("a chunk in lanes gets a page for each and one over them, and a word or a chunk it does not know writes nothing", () => {
  const project = repo({ files: { [ORDER]: order(row("CH-02-fe"), row("CH-02-be")) } });
  const run = made(project);
  assert.match(run.page, /^# Evidence for CH-02\n\nBuilt in 2 lanes, each with a page of its own\.[^]*## \[CH-02-fe: Sign in\]\(CH-02-fe\.md\)[^]*## \[CH-02-be: Sign in\]\(CH-02-be\.md\)/);
  assert.match(project.read(".cache/evidence/CH-02-be.md"), /^# Evidence for CH-02-be: Sign in/);
  assert.deepEqual(["CH-99", "../../x", ""].map((chunk) => made(project, chunk).code), [2, 2, 2]);
});

test("nothing a doc holds links out of the page, loads a picture, or moves the terminal, and a .cache that leads out is refused", () => {
  const nasty = "![x](https://evil.example/a.png) <img src=x> \u202Eabc\u001b[31m";
  const project = repo({ files: { ...closed, [PROOF]: proof([1, "test", nasty], [2, "test", "t"], [3, "test", "t"]), [NOTES]: `# uplink\n\n### CH-02\n\nPlan: none, ${nasty}\n`, "docs/ch-02-run.md": `# Go: runbook\n${RUNS}| 2026-12-30 | test | ${nasty} | b | c |\n` } });
  const { page, lines } = made(project);
  for (const text of [page, lines.join("\n")]) assert.doesNotMatch(text, /\u202E|\u001b/);
  assert.doesNotMatch(page, /<img|https:\/\/evil|[^\\]\]\(https/);
  rmSync(join(project.root, ".cache"), { recursive: true });
  symlinkSync(mkdtempSync(join(tmpdir(), "wf-out-")), join(project.root, ".cache"));
  assert.throws(() => made(project), /leads out of the project/);
});

test("a commit's message cannot forge a pull request, nor hand git an option", () => {
  const project = repo({ config: reviewOn });
  project.git("switch", "-q", "main");
  const forged = (hash) => `\x1e2026-12-31T00:00:00Z\x1fforged (#66)\x1f${hash}\x1fTrack: chunk CH-02\n${hash}\n2026-12-31T00:00:00Z\nforged (#66)\nTrack: chunk CH-02`;
  project.commit("docs: a fix (#8)", `Track: quick\n${forged("--output=chosen.txt")}\n${forged("1".repeat(40))}`);
  const run = made(project);
  assert.doesNotMatch(run.page, /forged|#66/);
  assert.equal(existsSync(join(project.root, "chosen.txt")), false);
});

test("a pull request merged on the base is found once the base is merged in, and a branch behind it says to bring the base in", () => {
  const project = repo({ files: { [ORDER]: order(row("CH-02")) } });
  project.write({ "a.txt": "a" });
  project.commit("mine");
  project.git("switch", "-q", "main");
  project.write({ "b.txt": "b" });
  project.commit("uplink: first half (#7)", "Track: chunk CH-02");
  project.git("switch", "-q", "uplink/ch-02-sign-in");
  assert.match(made(project).page, /No pull request merged into main says its chunk, as this branch has it: bring main in for any newer one\./);
  project.git("-c", "user.name=t", "-c", "user.email=t@example.test", "merge", "-q", "--no-edit", "main");
  assert.match(said(made(project), "Pull requests"), /^1 pull request merged, the last on [\d-]+\. This branch, uplink\/ch-02-sign-in, is not merged yet\.$/);
});

test("the branch that closes a chunk is its own, whatever its name", () => {
  const project = repo();
  project.git("switch", "-q", "-c", "uplink/tidy");
  assert.equal(said(made(project), "Pull requests"), "None is merged yet.");
  project.write(closed);
  assert.equal(said(made(project), "Pull requests"), "This branch, uplink/tidy, is not merged yet.");
});

test("the last run's trouble, a practice, and a record nobody can count are each said as they are", () => {
  const runs = (text) => made(repo({ files: { ...closed, "docs/ch-02-go.md": `# Go: runbook\n${text}` } }));
  assert.equal(said(runs(`${RUNS}| 2026-12-31 | drill | Moved the accounts | Half were lost | The copy stopped halfway |\n`), "Runs of the real thing"), "Practised once. What differed in the last, on 2026-12-31: The copy stopped halfway.");
  assert.equal(said(runs("\n## Results\n\nIt was fine on 3 Dec.\n"), "Runs of the real thing"), "1 older record is in a shape of its own, not read here.");
  const unused = runs("\n## Runs\n\nNot followed: the move was dropped.\n");
  assert.deepEqual([said(unused, "Runs of the real thing"), missing(unused)], ["1 runbook, and no run written up.", []]);
  const live = made(repo({ files: { ...closed, [PROOF]: `${PROVEN}\n## Live checks\n\n| Line | What happened | Where | Date | Source | Stamp |\n| --- | --- | --- | --- | --- | --- |\n| GM-01.1 | We signed in. | live | 2026-12-30 | docs/x.md | |\n| GM-01.1 | to do |\n` } }));
  assert.equal(said(live, "Runs of the real thing"), "Tried for real once, on the live system. 1 live check of its promises is written up.");
});

test("a run is this chunk's unless what was tried names only another, by a bare ID too", () => {
  const passing = made(repo({ files: { ...closed, "docs/ch-02-go.md": `# Go: runbook\n${RUNS}| 2026-12-30 | live | The cut-over | Up in 4 minutes | Waited for the CH-03 migration |\n` } }));
  assert.match(said(passing, "Runs of the real thing"), /^Tried for real once, on the live system\./);
  assert.deepEqual(missing(passing), []);
  const bare = repo({ files: { [ORDER]: order(row("37d"), row("38a")), "docs/restore.md": `# Restore: runbook\n${RUNS}| 2026-12-29 | drill | 37d: a restore | a | nothing |\n| 2026-12-30 | drill | 38a: a restore | b | nothing |\n`, [NOTES]: "# uplink\n\n### 37d\n\nRunbook: docs/restore.md\n\n### 38a\n\nRunbook: docs/restore.md\n" } });
  for (const [chunk, day] of [["37d", "2026-12-29"], ["38a", "2026-12-30"]]) assert.equal(said(made(bare, chunk), "Runs of the real thing"), `Practised once. The last was on ${day}, and went as written.`);
});

test("a lane that is done is asked for nothing another lane still has to do, and has its chunk's open questions", () => {
  const files = { "docs/ch-02-move.md": plan("Move", "Done", "Now"), "docs/runbooks/ch-02-go.md": "# Go\n", "docs/log/open-questions.md": "# Open\n\n## CH-02: Sign in\n\n| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |\n| Q-012 | How long? | owner | dev | GM-01 | 2026-12-01 |\n" };
  const half = made(repo({ files: { ...files, [ORDER]: order(row("CH-02-be")), [DONE]: done(row("CH-02-fe", { status: "Done" })) } }), "CH-02-fe");
  assert.deepEqual(missing(half), ["- Q-012 waits on owner: How long?"]);
  const both = made(repo({ files: { ...files, [ORDER]: order(), [DONE]: done(row("CH-02-fe", { status: "Done" }), row("CH-02-be", { status: "Done" })) } }), "CH-02-fe");
  assert.equal(missing(both).length, 3);
});

test("a chunk in Waiting says what its row and its plan leave to do", () => {
  const run = made(repo({ files: { [ORDER]: order(row("CH-02", { status: "Waiting", detail: "Try the cut-over with Ana<br>• Plan: docs/a.md" })), "docs/a.md": plan("A", "Waiting on Sam: asked", "Later: after 1.1") } }));
  assert.deepEqual(missing(run), ["- Its row says: Try the cut-over with Ana", "- Finish what is left in the plan: W-GM-01"]);
});

test("the plan's part follows the setting: a gap under mandatory, and left out under off when there is none", () => {
  const under = (mode, files = {}) => made(repo({ files, config: { tracks: { plan: mode, sentences: "off" } } }));
  assert.deepEqual(missing(under("mandatory")), ["- Write its plan, or why it needs none: npx wf plan CH-02 says where"]);
  assert.equal(said(under("off"), "Plan"), undefined);
  assert.equal(said(under("off", { "docs/ch-02-a.md": plan("A", "Done") }), "Plan"), "A, 1 of 1 step done.");
});

test("a line someone objected to is missing before the rest of the proof is written, and a disputed or overdue one after", () => {
  const walks = new Map([["GM-01.2", { chunk: "CH-02", verdict: "object", who: "Sam", date: "2026-12-30", note: "Wrong price" }]]);
  assert.deepEqual(missing(made(repo({ files: { [PROOF]: withWalks("", "CH-02", walks) } }))), ["- Settle GM-01.2, which someone objected to on CH-02's sign-off page, then have it signed off again there, or on a later day"]);
  const run = made(repo({ files: { [ORDER]: order(), [DONE]: done(row("CH-02", { status: "Done" }), row("CH-03", { status: "Done" })), [PROOF]: proof([1, "disputed", "G-GM-01"], [2, "later", "CH-03"], [3, "not checked", "low risk"]), ...UNCITED } }));
  assert.deepEqual(missing(run), ["- Settle GM-01.1, whose words are in dispute", "- Say how GM-01.2 was checked: it was left to a chunk that is not open now"]);
  assert.equal(said(run, "Checks"), "0 of 3 promises checked. 1 of low risk, which nothing checked.");
});

test("a review put off, a pull request with none, and a build only its follow-ups are known of are each said beside a review that ran", () => {
  const project = repo({ files: closed, config: reviewOn });
  project.git("switch", "-q", "main");
  const folder = "docs/log/review/reviews";
  const deferred = "# Review\n\nBranch: b\n\nDeferred: 1 time, last at abc1234 on 2026-12-30.\n";
  project.write({ [`${folder}/2026-12-29-b.md`]: deferred });
  project.commit("uplink: b (#8)", "Track: chunk CH-02 (follow-up)");
  assert.deepEqual([said(made(project), "Code review"), missing(made(project)).filter((line) => /review/.test(line))], ["Put off 1 time, and not reviewed yet. Only its follow-ups are known, not its build.", ["- Review its code: every review of it was put off"]]);
  project.write({ [`${folder}/2026-12-28-a.md`]: LEDGER([]).replaceAll("2026-12-30", "2026-12-28"), [`${folder}/2026-W53.md`]: LEDGER([["SEC-050", "proposed"]]).replaceAll("2026-12-30", "2026-12-20") });
  project.commit("uplink: a (#7)", "Track: chunk CH-02");
  project.commit("uplink: docs (#9)", "Track: chunk CH-02");
  assert.equal(said(made(project), "Code review"), "Reviewed on 1 branch: 0 findings. 1 pull request of it has no review recorded. One was put off on 2026-12-30, and none has run since.");
  assert.ok(missing(made(project)).includes("- Run the code review put off on 2026-12-30"));
  project.write({ [`${folder}/2026-12-31-c.md`]: LEDGER([]).replaceAll("2026-12-30", "2026-12-31") });
  assert.doesNotMatch(said(made(project), "Code review"), /put off/, "a later run on any branch covers it");
});

test("with no spec test data has nothing to say and the code is read; with one, it says which of the client's sentences are still to write; an open chunk's screens are asked for nothing", () => {
  const on = (files, more = {}) => made(repo({ files: { "docs/uplink/screens.md": "# Screens\n\n| Frame | Stories | Reach |\n| --- | --- | --- |\n| `code` | GM-01 | none, CH-02: later |\n", "docs/design/built/uplink/code.png": "x", ...files }, config: { features: { board: "on", testdata: "on", review: "off", screens: "on" }, screens: { scope: "x.mjs" }, design: { screens: "screens.md", built: "docs/design/built" }, ...more } }));
  const bare = on({});
  assert.equal(said(bare, "Checks"), "3 of 3 promises checked: 3 by a test.");
  assert.deepEqual(missing(bare), []);
  assert.match(bare.page, /\| code \| GM-01 \| waits on CH-02 \| \[docs\/design\/built\/uplink\/code\.png\]/);
  const traced = on({ "docs/uplink/test-data/README.md": "# Test data\n", "tests/test_a.py": "# GM-01.1\ndef test_a():\n    assert True\n" }, { board: { boardId: "42", proof: "steps" } });
  assert.deepEqual(missing(traced), ["- Write or put right the client's sentences: npx wf proof sentences --chunk CH-02"]);
});

/** A done chunk's page with a runbook's rows. */
const ran = (...rows) => made(repo({ files: { ...closed, "docs/ch-02-go.md": `# Go: runbook\n${RUNS}${rows.map((cells) => `| ${cells.join(" | ")} |\n`).join("")}` } }));

test("a half-written run counts as none, the last run is the latest by its day, and only a cell that says nothing else went as written", () => {
  const half = ran(["2026-12-30", "live", "The switch", "Up", "nothing"], ["2026-12-28", "live", "A try", "Up", "nothing"], ["2026-12-31", "live", "The move", "", "nothing"]);
  assert.equal(said(half, "Runs of the real thing"), "Tried for real 2 times, on the live system. The last was on 2026-12-30, and went as written.");
  assert.match(half.page, /ch-02-go\.md\) \| 2 \|/);
  for (const [differed, words] of [["None", "The last was on 2026-12-30, and went as written."], ["No difference.", "The last was on 2026-12-30, and went as written."], ["Nothing worked, rolled back", "What differed in the last, on 2026-12-30: Nothing worked, rolled back."]]) assert.equal(said(ran(["2026-12-30", "live", "It", "Up", differed]), "Runs of the real thing"), `Tried for real once, on the live system. ${words}`);
  assert.equal(said(ran(["2026-12-30", "live", "a", "b", "nothing"], ["2026-12-30", "test", "a", "b", "nothing"]), "Runs of the real thing").split(".")[0], "Tried for real 2 times: 1 on the live system, 1 on a test system");
});

test("a bare ID is read anywhere in what was tried when it holds a letter, and only at its start when it is digits alone", () => {
  const files = { [ORDER]: order(row("37d"), row("38a"), row("12")), "docs/runbooks/restore.md": `# Restore\n${RUNS}| 2026-12-28 | live | 38a cut-over | a | nothing |\n| 2026-12-29 | live | Restore for 38a | a | nothing |\n| 2026-12-30 | drill | 12: a restore of 12 files | a | nothing |\n` };
  const named = `# uplink\n${["37d", "38a", "12"].map((id) => `\n### ${id}\n\nRunbook: docs/runbooks/restore.md\n`).join("")}`;
  const runs = (chunk, notes) => said(made(repo({ files: { ...files, [NOTES]: notes } }), chunk), "Runs of the real thing");
  assert.equal(runs("37d", named), "1 runbook, and no run written up.");
  assert.match(runs("38a", named), /^Tried for real 2 times/);
  assert.match(runs("12", named), /^Practised once/);
  assert.match(runs("38a", "# uplink\n"), /^Tried for real 2 times/, "from a runbook its note does not name");
  assert.equal(runs("12", "# uplink\n"), "No try of the real thing is written up.", "a number in an unrelated doc may be a step's");
});

test("a walk signed off counts as checked, a rule's test as a test, and a line or a story taken out as no promise", () => {
  const walks = new Map([["GM-01.3", { chunk: "CH-02", verdict: "done", who: "Sam, owner", date: "2026-12-30", note: "" }]]);
  const run = made(repo({ files: { ...closed, [PROOF]: withWalks(proof([1, "test", "t"], [2, "test of R-GM-001", "t"], [3, "walk", "on the sign-off page"]), "CH-02", walks) } }));
  assert.equal(said(run, "Checks"), "3 of 3 promises checked: 2 by a test and 1 by a person.");
  assert.deepEqual(missing(run), []);
  const cut = made(repo({ files: { ...closed, [DONE]: done(row("CH-02", { status: "Done", stories: "GM-01, GM-02" })), "docs/uplink/user-stories.md": "### GM-01. Sign in\n\nAs a user, I want it.\n\nAcceptance:\n\n- A code works once\n- Kept on restart\n- Removed: looks right\n\n### GM-02. Old\n\nRemoved 2026-12-01.\n\nAcceptance:\n\n- It did this\n", [PROOF]: proof([1, "test", "t"], [2, "test", "t"]) } }));
  assert.equal(said(cut, "Checks"), "2 of 2 promises checked: 2 by a test.");
});

test("the client's feedback is the chunk's stories' alone, asks only for what is not decided, and is made plain", () => {
  const board = (feedback) => made(repo({ files: { ...closed, ...(feedback ? { "docs/log/feedback.md": feedback } : {}) }, config: { features: { board: "on", testdata: "off", review: "off", screens: "off" } } }));
  const HEAD = "\n| Source | Said | From | Type | What they ask | Outcome | Led to |\n| --- | --- | --- | --- | --- | --- | --- |\n";
  const point = (at, text, outcome) => `| monday 1234567.${at} | 2026-12-22T10:05:12Z | client (acme, monday) | change | ${text} | ${outcome} | |\n`;
  const run = board(`# Client feedback\n\n## GM-01\n${HEAD}${["planned", "declined", "asked", "later", "noted", "same", "done"].map((outcome, i) => point(i + 1, "![x](https://evil.example/a.png) <img src=x>", outcome)).join("")}\n## GM-02\n${HEAD}${point(9, "Another chunk's", "new")}`);
  assert.equal(said(run, "Client feedback"), "7 points on its stories: 1 asked, 1 planned, 1 done, 1 declined, 1 later, 1 noted, 1 same.");
  assert.deepEqual(missing(run).filter((line) => /feedback/.test(line)), []);
  assert.doesNotMatch(run.page, /Another chunk's|<img|https:\/\/evil/);
  assert.match(run.page, /\| GM-01 \| [^|]+ \| change \| noted \|/);
  assert.equal(said(board(`# Client feedback\n\n## GM-02\n${HEAD}${point(9, "Another", "new")}`), "Client feedback"), "None is logged on its stories.");
  assert.equal(said(board(""), "Client feedback"), undefined);
});

test("only designed screens of the chunk's stories count, and one with no Reach or none possible says so", () => {
  const run = made(repo({ files: { ...closed, "docs/uplink/screens.md": "# Screens\n\n| Frame | Stories | Reach |\n| --- | --- | --- |\n| `a` | GM-01 | `start` |\n| `b` | GM-02 | `start` |\n| `c` | GM-01 | cannot: a system prompt |\n| `d` | GM-01 | |\n\n| Screen | Stories | Reach |\n| --- | --- | --- |\n| `e` | GM-01 | `start` |\n" }, config: { features: { board: "off", testdata: "off", review: "off", screens: "on" }, screens: { scope: "x.mjs" }, design: { screens: "screens.md" } } }));
  assert.equal(said(run, "Screens"), "1 of 3 designed screens is opened by a check.");
  assert.match(run.page, /\| c \| GM-01 \| cannot be opened by a check: a system prompt \|/);
  assert.match(run.page, /\| d \| GM-01 \| no Reach \|/);
});

test("a review is found through a merge commit, and a second branch with none is not covered by the first's", () => {
  const project = repo({ files: closed, config: reviewOn });
  project.git("switch", "-q", "main");
  project.git("switch", "-q", "-c", "uplink/form");
  project.write({ "docs/log/review/reviews/2026-12-30-uplink--form.md": LEDGER([]) });
  project.commit("review");
  project.git("switch", "-q", "main");
  project.git("-c", "user.name=t", "-c", "user.email=t@example.test", "merge", "-q", "--no-ff", "-m", "Merge pull request #7 from acme/uplink/form", "-m", "Track: chunk CH-02", "uplink/form");
  assert.equal(said(made(project), "Code review"), "Reviewed on 1 branch: 0 findings.");
  assert.match(made(project).page, /\| #7 \|/);
  project.git("switch", "-q", "-c", "uplink/ch-02-second");
  assert.deepEqual(missing(made(project)), [], "with no work of its own yet, it owes none");
  project.write({ "a.js": "1\n" });
  project.commit("more");
  assert.equal(said(made(project), "Code review"), "Reviewed on 1 branch: 0 findings. None on this branch yet.");
  assert.deepEqual(missing(made(project)), ["- Review this branch's code: no review is recorded for it"]);
});

test("an open chunk says it is not done wherever its evidence is, so nothing missing never reads as whole", () => {
  const { lines, page } = made(repo({ files: { "docs/ch-02-a.md": plan("A", "Next") } }));
  assert.ok(lines.includes("Not done yet: In progress."));
  assert.equal(lines.at(-2), "Nothing is missing so far that the repository can show.");
  assert.match(page, /Not done yet: In progress\. Built on/);
  assert.match(made(repo({ files: { [ORDER]: order(row("CH-02-fe")) } })).page, /\(CH-02-fe\.md\)\n\nNot done yet: In progress\./);
});

test("a base's name or a remote's address in the config or the clone makes no picture and no odd link", () => {
  const project = repo({ config: { design: { base: "![x](https://evil.example/p.png)" } } });
  assert.doesNotMatch(made(project).page, /[^\\]\]\(https:|:\/\/evil/);
  const odd = repo();
  odd.git("switch", "-q", "main");
  odd.commit("uplink: a (#3)", "Track: chunk CH-02");
  odd.git("remote", "add", "origin", "https://github.com/o/r)![p](https://evil.example/p.png");
  assert.match(made(odd).page, /\| #3 \|/);
  assert.doesNotMatch(made(odd).page, /evil/);
});

test("a plan agreed in decisions shows each with its day, alone or beside a plan doc", () => {
  const log = "# uplink decisions\n\n| ID | Date | Decision | Why | Status |\n| --- | --- | --- | --- | --- |\n| D-GM-102 | 2026-12-30 | Keep a \\| b | It is safe | active |\n| D-GM-101 | 2026-12-29 | Move at night | Nobody is up | active |\n";
  const files = { ...closed, [PROOF]: PROVEN, ...CITED, "docs/log/decisions/uplink.md": log, [NOTES]: "# uplink\n\n### CH-02\n\nPlan: D-GM-101 to D-GM-102\n" };
  const alone = made(repo({ files }));
  assert.deepEqual([said(alone, "Plan"), missing(alone)], ["Agreed in 2 decisions.", []]);
  assert.match(alone.page, /\| Decision \| Date \| What was agreed \|\n\|[- |]+\|\n\| D-GM-101 \| 2026-12-29 \| Move at night \|\n\| D-GM-102 \| 2026-12-30 \| Keep a \\\| b \|/);
  const gone = made(repo({ files: { ...files, [NOTES]: "# uplink\n\n### CH-02\n\nPlan: D-GM-101, D-GM-999\n" } }));
  assert.deepEqual(missing(gone), [`- ${NOTES} names D-GM-999 in its plan, which is not in the decisions log`]);
  assert.equal(said(made(repo({ files: { ...files, [NOTES]: "# uplink\n\n### CH-02\n\nPlan: none, the owner skipped it\n" } })), "Plan"), "None: the owner skipped it");
  const both = made(repo({ files: { ...files, "docs/ch-02-x.md": plan("Move", "Done") } }));
  assert.equal(said(both, "Plan"), "Move, 1 of 1 step done. Agreed in 2 decisions.");
  assert.match(both.page, /D-GM-101[^]*W-GM-01/);
});
