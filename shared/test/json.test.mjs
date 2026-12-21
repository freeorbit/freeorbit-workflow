import assert from "node:assert/strict";
import { mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { keptJson, readJson, readJsonFile, stampOf } from "../json.mjs";

const folder = () => mkdtempSync(join(tmpdir(), "wf-json-"));
// Written whole, by a rename, as the kit writes the files a poll reads, so a new write is a new inode.
const write = (file, text) => {
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
};

test("a JSON file is read past a byte-order mark, and one not there or broken gives the fallback", () => {
  const dir = folder();
  write(join(dir, "a.json"), '\uFEFF{"a":1}');
  write(join(dir, "bad.json"), "{");
  for (const read of [readJson, keptJson]) {
    assert.deepEqual(read(join(dir, "a.json"), null), { a: 1 });
    assert.deepEqual(read(join(dir, "none.json"), { none: true }), { none: true });
    assert.equal(read(join(dir, "bad.json"), "fallback"), "fallback");
  }
  assert.equal(stampOf(join(dir, "none.json")), null);
  assert.match(stampOf(join(dir, "a.json")), /^[\d.]+:\d+:\d+$/);
});

test("a poll's read is kept, frozen, until the file changes, and a fresh read is a copy of its own that is not kept", () => {
  const dir = folder();
  const file = join(dir, "live.json");
  write(file, '{"state":"running","log":["a"]}');
  const first = keptJson(file);
  assert.equal(keptJson(file), first, "the same object, from memory");
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.log), "frozen all the way down, as every poll shares it");
  const fresh = keptJson(file, null, { fresh: true });
  assert.deepEqual(fresh, first);
  assert.ok(!Object.isFrozen(fresh) && fresh !== first);
  fresh.state = "changed";
  assert.equal(keptJson(file).state, "running", "a fresh read leaves the kept one alone");
  write(file, '{"state":"done"}');
  assert.equal(keptJson(file).state, "done", "a new write is read again");
});

test("at most 1,000 files are kept, the least read going first, and a file over 3.2 MB is read each time", () => {
  const dir = folder();
  const files = Array.from({ length: 1001 }, (_, i) => join(dir, `${i}.json`));
  for (const file of files) write(file, "{}");
  const firsts = files.map((file) => keptJson(file));
  assert.notEqual(keptJson(files[0]), firsts[0], "the least read went when the 1,001st came");
  assert.equal(keptJson(files[1000]), firsts[1000]);
  const big = join(dir, "big.json");
  write(big, JSON.stringify({ text: "x".repeat(3.3 * 1024 * 1024) }));
  assert.notEqual(keptJson(big), keptJson(big), "parsed again each time");
});

test("a file that is not JSON is named, with what to do (TB-11)", () => {
  const dir = folder();
  writeFileSync(join(dir, "c.json"), "{ nope }");
  assert.throws(() => readJsonFile(join(dir, "c.json"), ".workflow/config.json"), /^Error: \.workflow\/config\.json is not valid JSON \(.+\); fix it, then run the command again$/);
  assert.throws(() => readJsonFile(join(dir, "missing.json")), { code: "ENOENT" });
});
