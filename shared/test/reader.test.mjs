import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { arrayIn, runReader } from "../reader.mjs";

test("the reader runs with every tool, server, and setting off, in an empty folder, its input on stdin, and without the named variables", () => {
  process.env.WF_READER_TEST_TOKEN = "secret";
  let seen = /** @type {any} */ (null);
  const spawn = (name, args, options) => {
    seen = { name, args, options, files: readdirSync(options.cwd) };
    return { status: 0, stdout: "[1]" };
  };
  try {
    assert.equal(runReader({ system: "Be blind.", ask: "Read.", input: { text: "their words" }, without: ["WF_READER_TEST_TOKEN"] }, { spawn }), "[1]");
  } finally {
    delete process.env.WF_READER_TEST_TOKEN;
  }
  assert.equal(seen.name, "claude");
  const after = (flag) => seen.args[seen.args.indexOf(flag) + 1];
  assert.deepEqual([after("--tools"), after("--setting-sources"), after("--system-prompt")], ["", "", "Be blind."]);
  for (const flag of ["-p", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"]) assert.ok(seen.args.includes(flag), flag);
  assert.ok(!seen.args.join(" ").includes("their words"));
  assert.equal(JSON.parse(seen.options.input).text, "their words");
  assert.ok(!Object.hasOwn(seen.options.env, "WF_READER_TEST_TOKEN") && Object.keys(seen.options.env).length > 0);
  assert.deepEqual(seen.files, []);
  assert.ok(!existsSync(seen.options.cwd), "the folder is gone after");
});

test("a reader that cannot run says why, and never what it printed", () => {
  for (const [run, why] of [
    [{ error: { code: "ENOENT" } }, /claude is not installed/],
    [{ error: { code: "ETIMEDOUT" } }, /it timed out/],
    [{ error: { code: "E2BIG" } }, /could not be started \(E2BIG\)/],
    [{ status: 1, stderr: "their words" }, /run claude once in a terminal to sign in/],
  ]) assert.throws(() => runReader({ system: "s", ask: "a", input: {} }, { spawn: () => run }), (error) => why.test(error.message) && !error.message.includes("their words"));
});

test("the array in a reply is found inside a fence, and none is null", () => {
  assert.deepEqual(arrayIn("Here:\n```json\n[1, 2]\n```"), [1, 2]);
  for (const text of ["no array", "[1, 2", undefined]) assert.equal(arrayIn(text), null);
});
