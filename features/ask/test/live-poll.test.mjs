// A page's poll of its live status and the agent's replies: each file read
// again only when it changed, and what is kept shared, so frozen.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { liveNow, readLive, repliesFile, repliesNow, writeLive, writeReplies } from "../lib/life/live.mjs";
import { askDir } from "../lib/life/store.mjs";

test("a poll reads a page's status and replies again only when they changed, and shares a frozen copy", () => {
  const view = join(mkdtempSync(join(tmpdir(), "wf-ask-poll-")), ".cache/view");
  mkdirSync(askDir(view, "p1"), { recursive: true });
  assert.equal(liveNow(view, "p1"), null, "no status yet");
  assert.deepEqual(repliesNow(view, "p1"), {}, "no replies yet");
  writeLive(view, "p1", { state: "running", step: "one", progress: null, log: ["a"], blocks: [], at: "x" });
  const first = liveNow(view, "p1");
  assert.equal(first.step, "one");
  assert.equal(liveNow(view, "p1"), first, "the same copy while the file is the same");
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.log), "frozen, all the way down");
  assert.throws(() => first.log.push("b"), TypeError);
  writeLive(view, "p1", { ...readLive(view, "p1"), step: "two" });
  assert.equal(liveNow(view, "p1").step, "two", "a write is seen at once");
  assert.ok(!Object.isFrozen(readLive(view, "p1")), "readLive still gives a copy to change");
  writeReplies(repliesFile(view, "p1"), { q1: [{ text: "Sure?", at: "x" }] });
  assert.equal(repliesNow(view, "p1").q1[0].text, "Sure?");
  rmSync(repliesFile(view, "p1"));
  assert.deepEqual(repliesNow(view, "p1"), {}, "a file gone is gone");
});
