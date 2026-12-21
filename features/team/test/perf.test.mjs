// The team server's hot paths: a sign-in found by its hash among many, the
// inbox's walk that leaves out pages answered long ago, and a run's requests
// held to a pool.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { checkAnswers } from "../../ask/lib/answers.mjs";
import { buildPage } from "../../ask/lib/page.mjs";
import { answersPath, askDir } from "../../ask/lib/store.mjs";
import { KIT_KINDS } from "../../../shared/kinds.mjs";
import { inPool } from "../lib/pool.mjs";
import { pageCache } from "../lib/server/cache.mjs";
import { openTeam, TEAM_LIMITS } from "../lib/store.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const opt = (id) => ({ id, label: id.toUpperCase(), why: `${id}, as it says.` });

test("a session and a kit token are found by their hash among the team's most, and copies are given, never the kept record", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-team-perf-"));
  mkdirSync(join(dir, "team"), { recursive: true });
  const ends = new Date(Date.now() + 86_400_000).toISOString();
  const members = [];
  const sessions = [];
  const secrets = [];
  const tokens = [];
  for (let i = 0; i < TEAM_LIMITS.members; i++) {
    const token = randomBytes(32).toString("base64url");
    tokens.push(token);
    members.push({ name: `m${i}`, role: "member", client: false, admin: false, projects: ["*"], secret: sha(token), created: ends, expires: null, revoked: i === 7 ? ends : null });
    for (let j = 0; j < TEAM_LIMITS.sessions; j++) {
      const secret = randomBytes(32).toString("base64url");
      secrets.push(secret);
      sessions.push({ secret: sha(secret), name: `m${i}`, created: ends, expires: j === 3 ? new Date(Date.now() - 1000).toISOString() : ends });
    }
  }
  writeFileSync(join(dir, "team", "members.json"), JSON.stringify({ members }));
  writeFileSync(join(dir, "team", "sessions.json"), JSON.stringify({ sessions }));
  const team = openTeam(dir);
  assert.equal(team.session(secrets.at(-1)).name, `m${TEAM_LIMITS.members - 1}`, "the last session of 2,000");
  assert.equal(team.session(secrets[3]), null, "a session out of date");
  assert.equal(team.session(secrets[7 * TEAM_LIMITS.sessions]), null, "a revoked member's session");
  assert.equal(team.session("x".repeat(43)), null, "no such session");
  assert.equal(team.who(tokens.at(-1)).name, `m${TEAM_LIMITS.members - 1}`);
  assert.equal(team.who(tokens[7]), null, "a revoked member's token");
  const found = team.session(secrets[0]);
  assert.equal(found.secret, undefined, "no hash goes out");
  found.projects.push("taken");
  assert.deepEqual(team.session(secrets[0]).projects, ["*"], "changing what was given changes nothing kept");
  // A sign-out is seen by the next lookup.
  team.logout(secrets[1]);
  assert.equal(team.session(secrets[1]), null);
  assert.equal(team.session(secrets[2]).name, "m0");
});

test("the inbox walk leaves out a page answered long ago, and a write to it brings it back", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-team-perf-cache-"));
  const view = join(dir, "projects", "atlas");
  mkdirSync(view, { recursive: true });
  writeFileSync(join(view, "project.json"), JSON.stringify({ name: "Atlas", kinds: {} }));
  const asked = new Date(Date.now() - 41 * 86_400_000);
  const old = new Date(Date.now() - 40 * 86_400_000);
  for (const id of ["old-one", "new-one"]) {
    const { spec } = buildPage(dir, view, { id, title: id, questions: [{ id: "q1", text: "Pick?", type: "one", options: [opt("a"), opt("b")], recommended: "a", why: "w" }] }, KIT_KINDS);
    const { answers } = checkAnswers(spec, { id, hash: spec.hash, answers: { q1: { choice: "a" } } }, KIT_KINDS);
    mkdirSync(join(view, "answers"), { recursive: true });
    writeFileSync(answersPath(view, id), JSON.stringify(answers));
    // Answered after it was asked: an answers file older than the page is not its answers.
    if (id === "old-one") {
      utimesSync(join(askDir(view, id), "spec.json"), asked, asked);
      utimesSync(answersPath(view, id), old, old);
    }
  }
  const cache = pageCache(join(dir, "projects"), () => {});
  const who = { name: "sam", role: "member", client: false, projects: ["*"] };
  const brief = () => ({ assigned: [] });
  const ids = () => cache.inboxOf(who, brief).map((i) => i.id);
  assert.equal(cache.pages.get("atlas/old-one").line.state, "answered");
  assert.deepEqual(ids(), ["new-one"]);
  assert.deepEqual(ids(), ["new-one"], "and on the next poll");
  assert.ok(cache.pages.has("atlas/old-one"), "it is still served");
  // Answered again now: written, and refreshed.
  writeFileSync(answersPath(view, "old-one"), readFileSync(answersPath(view, "old-one")));
  cache.refresh("atlas", "old-one");
  assert.deepEqual(ids().sort(), ["new-one", "old-one"]);
});

test("a pool runs a few at once, and gives the results in the list's order", async () => {
  let open = 0;
  let most = 0;
  const got = await inPool(Array.from({ length: 20 }, (_, i) => i), async (n) => {
    open++;
    most = Math.max(most, open);
    await new Promise((done) => setTimeout(done, 20 - n));
    open--;
    return n * 2;
  }, 4);
  assert.equal(most, 4);
  assert.deepEqual(got, Array.from({ length: 20 }, (_, i) => i * 2));
  assert.deepEqual(await inPool([], async () => 1), []);
  await assert.rejects(inPool([1, 2, 3], async (n) => { if (n === 2) throw new Error("no"); return n; }), /no/);
});
