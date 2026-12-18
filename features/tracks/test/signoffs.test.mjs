// Sign-offs: the questions a branch still waits on, by who holds each role, and an admin's bypass line in the pull
// request's body, which gh confirms.

import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { branchChunk, bypassLine, bypassLines, openNeeds, PR_BODY, signoffs } from "../lib/signoffs.mjs";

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
  assert.ok(lines.some((line) => /names Q-007, which no chunk waits on/.test(line)));
  assert.equal(signoffs(config(), [["q.md", `${QLOG}\n${BYPASS}\n`]], { gh: fakeGh() }).code, 1, "only the pull request's body holds a bypass");
});

test("--bypass writes a line for the signed-in admin, and refuses anyone else", () => {
  const texts = [["q.md", QLOG], [PR_BODY, "Track: chunk"]];
  assert.equal(bypassLine(config(), texts, "the client signed off by phone", "2026-11-10", fakeGh()), BYPASS);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ login: null })), /not installed or not signed in/);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ admins: [] })), /not an admin/);
  assert.throws(() => bypassLine(config(), texts, "why", "2026-11-10", fakeGh({ login: "mallory", admins: ["mallory"] })), /@mallory is not one of/);
  assert.throws(() => bypassLine(config(), texts, " ", "2026-11-10", fakeGh()), /needs a reason/);
  assert.throws(() => bypassLine(config(), texts, "a (bracketed) reason", "2026-11-10", fakeGh()), /no brackets or line breaks/);
  assert.throws(() => bypassLine(config(), texts, Array(31).fill("word").join(" "), "2026-11-10", fakeGh()), /keep it to 30/);
  assert.throws(() => bypassLine(config(), [[PR_BODY, "- [ ] needs owner: ship?"]], "why", "2026-11-10", fakeGh()), /no open chunk question/);
});

test("with the branch's chunk known, only its questions hold the merge, and another chunk's are said", () => {
  const two = `${QLOG}\n## CH-02: Settings\n\n${QHEAD}\n| Q-003 | Dark mode? | owner | developer | none | 2026-11-10 |\n\n## CH-01-fe: Sign-in screens\n\n${QHEAD}\n| Q-004 | Which icon? | designer | developer | none | 2026-11-10 |\n`;
  assert.deepEqual(openNeeds(two, "q.md", "CH-01").map((need) => need.id), ["Q-001", "Q-002", "Q-004"], "a lane's question waits on its chunk");
  assert.deepEqual(openNeeds(two, "q.md", "CH-01-fe").map((need) => need.id), ["Q-001", "Q-002", "Q-004"], "and the chunk's on its lane");
  const blocked = signoffs(config(), [["q.md", two]], { chunk: "CH-02" });
  assert.equal(blocked.code, 1);
  assert.match(blocked.lines.join("\n"), /needs owner \(Ana\): Q-003 Dark mode\?/);
  assert.match(blocked.lines.join("\n"), /q\.md: waits on CH-01, not CH-02: needs designer: Q-001/);
  assert.match(blocked.lines.at(-1), /^1 open/);
  const free = signoffs(config(), [["q.md", QLOG]], { chunk: "CH-02" });
  assert.equal(free.code, 0, free.lines.join("\n"));
  assert.match(free.lines.join("\n"), /waits on CH-01, not CH-02/);
  assert.equal(free.lines.at(-1), "No open sign-offs.");
  // With none known, every chunk's question holds it, and the reason is said.
  const all = signoffs(config(), [["q.md", two]], { why: "buildOrder.ref is not set" });
  assert.equal(all.code, 1);
  assert.equal(all.lines[0], "Every chunk's questions count: buildOrder.ref is not set.");
  assert.match(all.lines.at(-1), /^4 open/);
});

test("a bypass names only the branch's chunk's questions", () => {
  const two = `${QLOG}\n## CH-02: Settings\n\n${QHEAD}\n| Q-003 | Dark mode? | owner | developer | none | 2026-11-10 |\n`;
  const line = bypassLine(config(), [["q.md", two]], "signed off by phone", "2026-11-10", fakeGh(), "CH-02");
  assert.equal(line, "- [x] bypassed by @bo on 2026-11-10: signed off by phone (Q-003)");
});

test("the branch's chunk comes from --chunk, then the pull request's title or the branch, by buildOrder.ref", () => {
  const order = "| Chunk | Title | Who | Ref | Status |\n| --- | --- | --- | --- | --- |\n| CH-05 | Sign-in | developer | RUM-12 | Not started |\n| CH-07 | Settings | developer | RUM-14 | Not started |\n";
  const read = (path) => (path.endsWith("build-order.md") ? order : "");
  const plain = config({}, { buildOrder: { ...DEFAULTS.buildOrder, file: "docs/build-order.md" } });
  assert.deepEqual(branchChunk("/nowhere", plain, "CH-07", "", { read }), { chunk: "CH-07" });
  assert.match(branchChunk("/nowhere", plain, null, "", { read }).why, /buildOrder\.ref is not set/);
  // A name that is no chunk of the build order would let every question through, so it is refused.
  for (const wrong of ["CH-5", "ch-05", "x"]) assert.match(branchChunk("/nowhere", plain, wrong, "", { read }).problem, /no chunk .* in docs\/build-order\.md/, wrong);
  const withRef = config({}, { buildOrder: { ...DEFAULTS.buildOrder, file: "docs/build-order.md", ref: "RUM-\\d+" } });
  assert.deepEqual(branchChunk("/nowhere", withRef, null, "RUM-12: sign-in", { read, branch: () => "tom/sign-in" }), { chunk: "CH-05" });
  assert.deepEqual(branchChunk("/nowhere", withRef, "RUM-12", "", { read, branch: () => "tom/sign-in" }), { chunk: "CH-05" }, "a Ref names its chunk");
  assert.match(branchChunk("/nowhere", withRef, "CH-07", "RUM-12: sign-in", { read, branch: () => "tom/sign-in" }).problem, /the branch carries CH-05, not CH-07/);
  assert.match(branchChunk("/nowhere", withRef, null, "", { read, branch: () => "tom/sign-in" }).why, /neither the pull request's title nor the branch carries a chunk's Ref/);
});
