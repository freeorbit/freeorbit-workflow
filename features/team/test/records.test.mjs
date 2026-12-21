// The team's records: a sign-in found by its hash among the team's most,
// and a name that is not there costing a member's scrypt.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { costOf, SCRYPT } from "../lib/passwords.mjs";
import { openTeam, TEAM_LIMITS } from "../lib/store.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");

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
  assert.throws(() => team.members()[0].projects.push("taken"), TypeError, "a list shared with the records is frozen");
  // A sign-out is seen by the next lookup.
  team.logout(secrets[1]);
  assert.equal(team.session(secrets[1]), null);
  assert.equal(team.session(secrets[2]).name, "m0");
});

test("a name with no password is checked at today's scrypt cost, so its answer takes a member's time", () => {
  assert.deepEqual(costOf(undefined), SCRYPT);
  assert.deepEqual(costOf(null), SCRYPT);
  assert.deepEqual(costOf({ salt: "00", key: "00" }), { N: 16384, r: 8, p: 1 }, "a password from before its cost was kept");
  assert.deepEqual(costOf({ salt: "00", key: "00", ...SCRYPT }), SCRYPT);
});
