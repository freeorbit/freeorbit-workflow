import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { flagValue, git, ownFolder } from "../shared/process.mjs";

test("a run folder in a shared place is made this user's alone, and a link is refused (SA-2)", { skip: process.platform === "win32" && "Windows has no POSIX modes, and its temporary folder is the user's own" }, () => {
  const base = mkdtempSync(join(tmpdir(), "wf-own-"));
  const fresh = ownFolder(join(base, "a"));
  assert.equal(statSync(fresh).mode & 0o777, 0o700);
  mkdirSync(join(base, "open"), { mode: 0o777 });
  chmodSync(join(base, "open"), 0o777);
  assert.equal(statSync(ownFolder(join(base, "open"))).mode & 0o777, 0o700, "one of ours left open is closed");
  symlinkSync(fresh, join(base, "link"));
  assert.throws(() => ownFolder(join(base, "link")), /is a link or a file/);
});

test("a flag's value is given, null when the flag is not, and an error that names it when its value is missing (TB-7)", () => {
  const rows = [
    [["--gate", "CH-01"], "CH-01", "a value"],
    [["--other"], null, "not given"],
  ];
  for (const [args, want, why] of rows) assert.equal(flagValue(args, "--gate"), want, why);
  for (const args of [["--gate"], ["--gate", "--light"], ["--gate", ""]]) assert.throws(() => flagValue(args, "--gate"), /--gate needs a value/);
});

test("git gives its output, throws with git's own message, and gives nothing when asked to be quiet", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-git-"));
  git(root, ["init", "-q"]);
  assert.match(git(root, ["rev-parse", "--git-dir"]), /\.git/);
  assert.throws(() => git(root, ["rev-parse", "--verify", "no-such-ref"]), /git rev-parse failed: .+/);
  assert.equal(git(root, ["rev-parse", "--verify", "no-such-ref"], { quiet: true }), "");
});
