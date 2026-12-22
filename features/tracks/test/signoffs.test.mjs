// Sign-offs: the questions a branch still waits on, by who holds each role, and an admin's bypass line in the pull
// request's body, which gh confirms.

import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { branchScope, bypassLine, bypassLines, openNeeds, PR_BODY, signoffs } from "../lib/signoffs.mjs";

const PEOPLE = [
  { name: "Ana", handle: "ana", roles: ["owner", "reviewer"] },
  { name: "Bo", handle: "bo", roles: ["designer", "developer:frontend"] },
];
const config = (github = {}, more = {}) => merge(DEFAULTS, { people: PEOPLE, team: "team", github, ...more });

const QHEAD = "| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |";
const QLOG = `## CH-01: Sign-in\n\n${QHEAD}\n| Q-001 | Is the empty state a frame? | designer | developer | none | 2026-11-10 |\n| Q-002 | Which store? | owner | developer | none | 2026-11-10 |\n`;
const BYPASS = "- [x] bypassed by @bo on 2026-11-10: the client signed off by phone (Q-001, Q-002)";

/** A fake gh: who is signed in, and who is an admin; `null` is no gh at all. */
function fakeGh({ login = "bo", admins = ["bo"] } = {}, calls = []) {
  return (args) => {
    calls.push(args.join(" "));
    if (login === null) return { error: new Error("spawn gh ENOENT"), status: null, stdout: "" };
    if (args[1] === "user") return { status: 0, stdout: `${login}\n` };
    const handle = args[1].match(/collaborators\/([^/]+)\/permission/)?.[1];
    return { status: 0, stdout: admins.includes(handle) ? "admin\n" : "write\n" };
  };
}

test("signoffs list the open needs lines with who holds each role, and solo has none", () => {
  const text = "- [ ] needs designer: Is the empty state a frame?\n- [x] needs owner: Ship it?\n- [ ] needs developer:backend: Which store?\nnot a needs line";
  assert.deepEqual(openNeeds(text, "q.md").map((need) => need.role), ["designer", "developer:backend"]);
  const { lines, code } = signoffs(config(), [["q.md", text]]);
  assert.equal(code, 1);
  assert.match(lines[0], /needs designer \(Bo\): Is the empty state a frame\?/);
  assert.match(lines[1], /needs developer:backend \(nobody holds it\)/);
  assert.equal(signoffs(config({}, { team: "solo" }), [["q.md", text]]).code, 0);
  assert.deepEqual(signoffs(config(), [["q.md", "- [x] needs owner: done"]]), { lines: ["No open sign-offs."], code: 0 });
});

test("signoffs count each question row under a chunk's heading, and none under Not tied to a chunk yet", () => {
  const head = "| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |";
  const text = `## CH-01: Sign-in\n\n${head}\n| Q-001 | Is the empty state a frame? | designer | developer | none | 2026-11-10 |\n\n## Not tied to a chunk yet\n\n${head}\n| Q-002 | Invite users? | owner | client (monday) | none | 2026-11-10 |\n`;
  assert.deepEqual(openNeeds(text, "q.md").map((need) => `${need.role} ${need.question}`), ["designer Q-001 Is the empty state a frame? (CH-01: Sign-in)"]);
  const { lines, code } = signoffs(config(), [["q.md", text]]);
  assert.equal(code, 1);
  assert.match(lines[0], /needs designer \(Bo\): Q-001/);
});

test("a bypass line covers the chunk questions it names while gh confirms its admin", () => {
  assert.deepEqual(bypassLines(`text\n${BYPASS}`).map((line) => `${line.handle} ${line.ids.join(",")}`), ["bo Q-001,Q-002"]);
  const calls = [];
  const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, BYPASS]], { gh: fakeGh({}, calls) });
  assert.equal(code, 0, lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("BYPASSED by @bo")).length, 2);
  assert.ok(calls.some((call) => call.includes("collaborators/bo/permission")), "the admin is checked on each read");
});

test("a bypass line does not count with no gh, for a non-admin, or for someone not in people", () => {
  for (const [gh, why] of [
    [fakeGh({ login: null }), /no gh, no sign-in, or not an admin/],
    [fakeGh({ admins: [] }), /not an admin/],
  ]) {
    const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, BYPASS]], { gh });
    assert.equal(code, 1);
    assert.ok(lines.some((line) => why.test(line)), lines.join("\n"));
  }
  const stranger = BYPASS.replace("@bo", "@mallory");
  const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, stranger]], { gh: fakeGh({ admins: ["mallory"] }) });
  assert.equal(code, 1);
  assert.ok(lines.some((line) => /@mallory is not one of the project's people/.test(line)));
});

test("a stale bypass leaves a question it does not name open, and one in the log itself never counts", () => {
  const stale = "- [x] bypassed by @bo on 2026-11-09: earlier sign-off (Q-001, Q-007)";
  const { lines, code } = signoffs(config(), [["q.md", QLOG], [PR_BODY, stale]], { gh: fakeGh() });
  assert.equal(code, 1);
  assert.ok(lines.some((line) => /needs owner .*Q-002 Which store\?/.test(line)), "Q-002 still blocks");
  assert.ok(lines.some((line) => /names Q-007, which does not hold this branch's merge/.test(line)));
  assert.equal(signoffs(config(), [["q.md", `${QLOG}\n${BYPASS}\n`]], { gh: fakeGh() }).code, 1, "only the pull request's body holds a bypass");
});

test("--bypass writes a line for the signed-in admin, and refuses anyone else", () => {
  const texts = [["q.md", QLOG], [PR_BODY, "Track: chunk"]];
  assert.equal(bypassLine(config(), texts, "the client signed off by phone", "2026-11-10", fakeGh()), BYPASS);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ login: null })), /not installed or not signed in, or did not answer/);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ admins: [] })), /not an admin/);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ login: "mallory", admins: ["mallory"] })), /@mallory is not one of/);
  assert.throws(() => bypassLine(config(), texts, " ", "2026-11-10", fakeGh()), /needs a reason/);
  assert.throws(() => bypassLine(config(), texts, "a (bracketed) reason", "2026-11-10", fakeGh()), /no brackets or line breaks/);
  assert.throws(() => bypassLine(config(), texts, Array(31).fill("word").join(" "), "2026-11-10", fakeGh()), /keep it to 30/);
  assert.throws(() => bypassLine(config(), [[PR_BODY, "- [ ] needs owner: ship?"]], "why", "2026-11-10", fakeGh()), /no open chunk question/);
});

test("with the branch's chunk known, only its questions hold the merge, and another chunk's are said", () => {
  const two = `${QLOG}\n## CH-02: Settings\n\n${QHEAD}\n| Q-003 | Dark mode? | owner | developer | none | 2026-11-10 |\n\n## CH-01-fe: Sign-in screens\n\n${QHEAD}\n| Q-004 | Which icon? | designer | developer | none | 2026-11-10 |\n`;
  assert.deepEqual(openNeeds(two, "q.md", { chunk: "CH-01" }).map((need) => need.id), ["Q-001", "Q-002", "Q-004"], "a lane's question waits on its chunk");
  assert.deepEqual(openNeeds(two, "q.md", { chunk: "CH-01-fe" }).map((need) => need.id), ["Q-001", "Q-002", "Q-004"], "and the chunk's on its lane");
  const blocked = signoffs(config(), [["q.md", two]], { scope: { chunk: "CH-02" } });
  assert.equal(blocked.code, 1);
  assert.match(blocked.lines.join("\n"), /needs owner \(Ana\): Q-003 Dark mode\?/);
  assert.match(blocked.lines.join("\n"), /q\.md: waits on CH-01, not this branch: Q-001 \(designer\), Q-002 \(owner\)/, "another chunk's, on one line");
  assert.match(blocked.lines.at(-1), /^1 open/);
  const free = signoffs(config(), [["q.md", QLOG]], { scope: { chunk: "CH-02" } });
  assert.equal(free.code, 0, free.lines.join("\n"));
  assert.match(free.lines.join("\n"), /waits on CH-01, not this branch/);
  assert.equal(free.lines.at(-1), "No open sign-offs.");
  // With neither the chunk nor the questions the branch raised known, every chunk's question holds it, and the reason is said.
  const all = signoffs(config(), [["q.md", two]], { scope: { why: "no main branch here" } });
  assert.equal(all.code, 1);
  assert.equal(all.lines[0], "Every chunk's questions count: no main branch here.");
  assert.match(all.lines.at(-1), /^4 open/);
});

test("the questions a branch raised hold its merge, whatever their chunk; others' questions hold another chunk's", () => {
  const two = `${QLOG}\n## CH-55: Settings and account\n\n${QHEAD}\n| Q-128 | What does Change password say? | designer | developer | none | 2026-12-17 |\n| Q-130 | Which avatar size? | designer | developer | none | 2026-12-19 |\n`;
  // A branch with no chunk, such as a kit upgrade, that raised Q-130: only it holds the merge.
  const upgrade = signoffs(config(), [["q.md", two]], { scope: { chunk: null, added: new Set(["Q-130"]) } });
  assert.equal(upgrade.code, 1);
  assert.deepEqual(upgrade.lines.filter((line) => line.includes("needs")).map((line) => line.match(/Q-\d+/)[0]), ["Q-130"]);
  assert.match(upgrade.lines.join("\n"), /waits on CH-55, not this branch: Q-128 \(designer\)/);
  // One that raised none merges, the others said.
  const none = signoffs(config(), [["q.md", two]], { scope: { added: new Set() } });
  assert.equal(none.code, 0, none.lines.join("\n"));
  assert.match(none.lines.join("\n"), /waits on CH-01, not this branch[\s\S]*waits on CH-55, not this branch/);
  // CH-55's own branch: its chunk's questions and those it raised.
  assert.deepEqual(openNeeds(two, "q.md", { chunk: "CH-55", added: new Set(["Q-001"]) }).map((need) => need.id), ["Q-001", "Q-128", "Q-130"]);
});

test("a bypass names only the questions that hold this branch's merge", () => {
  const two = `${QLOG}\n## CH-02: Settings\n\n${QHEAD}\n| Q-003 | Dark mode? | owner | developer | none | 2026-11-10 |\n`;
  const line = bypassLine(config(), [["q.md", two]], "signed off by phone", "2026-11-10", fakeGh(), { chunk: "CH-02" });
  assert.equal(line, "- [x] bypassed by @bo on 2026-11-10: signed off by phone (Q-003)");
});

test("which questions hold a branch: --chunk, which the build order must list, and the rows it raised since it parted from the base branch", () => {
  const order = "| Chunk | Title | Who | Status |\n| --- | --- | --- | --- |\n| CH-05 | Sign-in | developer | Not started |\n| CH-07 | Settings | developer | Not started |\n";
  const now = `${QLOG}| Q-009 | New? | owner | developer | none | 2026-12-19 |\n`;
  const read = (path) => (path.endsWith("build-order.md") ? order : path.endsWith("open-questions.md") ? now : "");
  const plain = config({}, { buildOrder: { ...DEFAULTS.buildOrder, file: "docs/build-order.md" } });
  const scope = branchScope("/nowhere", plain, "CH-07", { read, mergeBase: () => "abc123", textAt: () => QLOG });
  assert.equal(scope.chunk, "CH-07");
  assert.deepEqual([...scope.added], ["Q-009"], "the row the base branch did not have");
  // A name that is no chunk of the build order would let every question through, so it is refused.
  for (const wrong of ["CH-5", "ch-05", "x"]) assert.match(branchScope("/nowhere", plain, wrong, { read }).problem, /no chunk .* in docs\/build-order\.md/, wrong);
  // A row the branch moved under another heading is the branch's too, as wf question table reads it.
  const moved = `${QLOG.replace("## CH-01: Sign-in", "## CH-07: Settings")}`;
  const movedScope = branchScope("/nowhere", plain, null, { read: (path) => (path.endsWith("open-questions.md") ? moved : read(path)), mergeBase: () => "abc123", textAt: () => QLOG });
  assert.deepEqual([...movedScope.added].sort(), ["Q-001", "Q-002"]);
  // A log that was not on the base branch tells nothing: every chunk's count, and the reason is said.
  const fresh = branchScope("/nowhere", plain, null, { read, mergeBase: () => "abc123", textAt: () => "" });
  assert.equal(fresh.added, null);
  assert.match(fresh.why, /open-questions\.md is not on main where this branch parted from it/);
  // With no base branch to compare, the questions it raised cannot be told, and the reason is said.
  const lost = branchScope("/nowhere", plain, null, { read, mergeBase: () => "" });
  assert.equal(lost.added, null);
  assert.match(lost.why, /no main branch here that this one parted from/);
});
