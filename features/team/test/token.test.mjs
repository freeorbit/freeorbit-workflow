// The team server's token from a worktree's main checkout: read only when the main checkout's config names the same
// server, so a token is never sent where its own project did not say.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { teamFor } from "../lib/client.mjs";
import { repoWithWorktree } from "../../../shared/test/fixtures/worktree.mjs";

test("the team server reads the main checkout's token only when its config names the same server", (t) => {
  const { dir, main, tree } = repoWithWorktree("WF_TEAM_TOKEN=from-main\n");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const team = (url) => ({ teamServer: { url, project: "demo" } });
  const write = (root, config) => {
    spawnSync("mkdir", ["-p", join(root, ".workflow")]);
    writeFileSync(join(root, ".workflow", "config.json"), JSON.stringify(config));
  };
  write(main, team("https://asks.example.com"));
  assert.equal(teamFor(team("https://asks.example.com"), {}, tree).token, "from-main");
  assert.throws(() => teamFor(team("https://elsewhere.example"), {}, tree), /not read for WF_TEAM_TOKEN/);
  assert.throws(() => teamFor({ teamServer: { url: "https://asks.example.com", project: "demo", tokenEnv: "OTHER" } }, {}, tree), /OTHER is not set/);
});
