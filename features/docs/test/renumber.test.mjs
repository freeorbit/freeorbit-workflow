// wf id renumber, on real repositories: this branch's clashing IDs made new ones, only where this branch wrote them.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { idClashes } from "../lib/ids/clash.mjs";
import { addedAt, relabel, renumber } from "../lib/ids/renumber.mjs";

const config = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", docs: "docs/uplink" }] });
const DECISIONS = "docs/log/decisions/uplink.md";
const HEAD = "| ID | Date | Decision | Why | Status |\n| --- | --- | --- | --- | --- |\n";
const row = (id, words) => `| ${id} | 2026-12-22 | ${words} was decided here | Because | active |\n`;

test("an ID is renamed whole, in a link's anchor too, and a chunk's in its lanes", () => {
  const renames = new Map([["D-GM-008", "D-GM-020"], ["GM-07", "GM-30"], ["CH-12", "CH-40"], ["SEC-012", "SEC-050"]]);
  const chunks = new Set(["CH-12"]);
  for (const [line, want] of [
    ["see D-GM-008, not D-GM-0081 or XD-GM-008", "see D-GM-020, not D-GM-0081 or XD-GM-008"],
    ["GM-07.3 and R-GM-07 and #gm-07-a-title", "GM-30.3 and R-GM-07 and #gm-30-a-title"],
    ["[SEC-012](#sec-012) not #sec-0121", "[SEC-050](#sec-050) not #sec-0121"],
    ["CH-12, CH-12-fe, CH-12b, D-GM-008-old", "CH-40, CH-40-fe, CH-12b, D-GM-008-old"],
  ]) assert.equal(relabel(line, renames, chunks), want);
});

test("the lines a diff adds are counted, so one that looks like a header is a line", () => {
  const diff = ["--- a/x.md", "+++ b/x.md", "@@ -1 +1,3 @@", "--- gone", "+one", "+++ b/not-a-file.md", "+three", "@@ -9,0 +12 @@", "+twelve", "--- a/y.md", "+++ /dev/null", "@@ -1 +0,0 @@", "-y"].join("\n");
  assert.deepEqual([...addedAt(diff)].map(([path, lines]) => [path, [...lines]]), [["x.md", [1, 2, 3, 12]]]);
});

test("clashing IDs get reserved ones where this branch wrote them, and nothing else moves", () => {
  const top = mkdtempSync(join(tmpdir(), "wf-renumber-"));
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const work = join(top, "work");
  git(top, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(top, "clone", "-q", "origin.git", "work");
  const put = (path, text) => {
    mkdirSync(join(work, path, ".."), { recursive: true });
    writeFileSync(join(work, path), text);
  };
  const read = (path) => readFileSync(join(work, path), "utf8");
  put(DECISIONS, HEAD + row("D-GM-007", "The first thing"));
  put("docs/uplink/notes.md", "An ID looks like D-GM-008.\n");
  put("docs/workflow/ids.md", "Such as D-GM-008.\n");
  git(work, "add", ".");
  git(work, "commit", "-qm", "main");
  git(work, "push", "-q", "origin", "HEAD:main");
  git(work, "checkout", "-q", "-b", "theirs", "origin/main");
  put(DECISIONS, HEAD + row("D-GM-008", "Their own choice") + row("D-GM-007", "The first thing"));
  git(work, "commit", "-qam", "theirs");
  git(work, "push", "-q", "origin", "theirs");
  git(work, "checkout", "-q", "-b", "ours", "origin/main");
  put(DECISIONS, HEAD + row("D-GM-009", "Our second choice") + row("D-GM-008", "Our first choice") + row("D-GM-007", "The first thing"));
  put("docs/uplink/notes.md", "An ID looks like D-GM-008.\nWe chose it (D-GM-008).\n");
  git(work, "commit", "-qam", "ours");
  put("src/app.mjs", "// D-GM-008, and D-GM-009\n");
  put("db/one.sql", "-- D-GM-008\n");
  writeFileSync(join(work, "docs/old.txt"), Buffer.from("caf\xe9 D-GM-008\n", "latin1"));
  put("docs/workflow/ids.md", "Such as D-GM-008.\nAnd D-GM-008 again.\n");

  const dry = renumber(work, config);
  assert.match(dry.lines.join("\n"), /^D-GM-008 -> the next one free: 4 lines this branch added, docs\/log\/decisions\/uplink\.md:4, docs\/uplink\/notes\.md:2, db\/one\.sql:1, src\/app\.mjs:1\ndocs\/old\.txt is not UTF-8 text and holds D-GM-008: change it by hand\.\nNothing written\./);
  assert.equal(dry.left, 1);
  assert.match(read("src/app.mjs"), /D-GM-008/);
  assert.equal(git(work, "ls-remote", "origin", "refs/wf/ids"), "", "a look takes no number");

  const done = renumber(work, config, { write: true });
  assert.equal(done.left, 1, "the file it could not read");
  assert.equal(read("db/one.sql"), "-- D-GM-010\n");
  assert.deepEqual(readFileSync(join(work, "docs/old.txt")), Buffer.from("caf\xe9 D-GM-008\n", "latin1"));
  assert.match(done.lines[0], /^D-GM-008 -> D-GM-010: 4 lines this branch added$/);
  assert.equal(read(DECISIONS), HEAD + row("D-GM-010", "Our first choice") + row("D-GM-009", "Our second choice") + row("D-GM-007", "The first thing"), "newest on top still");
  assert.equal(read("docs/uplink/notes.md"), "An ID looks like D-GM-008.\nWe chose it (D-GM-010).\n");
  assert.equal(read("src/app.mjs"), "// D-GM-010, and D-GM-009\n");
  assert.equal(read("docs/workflow/ids.md"), "Such as D-GM-008.\nAnd D-GM-008 again.\n");
  assert.deepEqual(idClashes(work, config).clashes, []);
  assert.match(renumber(work, config).lines.join("\n"), /No ID this branch adds is taken/);

  // Built on an open branch whose own ID clashes: that branch renumbers it.
  git(work, "stash", "-q", "--include-untracked");
  git(work, "push", "-q", "origin", "ours");
  git(work, "checkout", "-q", "-b", "child", "origin/ours");
  git(work, "branch", "-q", "--unset-upstream");
  const child = renumber(work, config, { write: true });
  assert.deepEqual([child.lines, child.left], [["D-GM-008 came with origin/ours: renumber it on that branch, then update this one."], 1]);
  assert.match(read(DECISIONS), /D-GM-008/);
});

test("a chunk with a letter is left for a person, and the exit says one is", () => {
  const top = mkdtempSync(join(tmpdir(), "wf-renumber-hand-"));
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const work = join(top, "work");
  git(top, "init", "-q", "--bare", "-b", "main", "origin.git");
  git(top, "clone", "-q", "origin.git", "work");
  const order = (title) => {
    mkdirSync(join(work, "docs/log"), { recursive: true });
    writeFileSync(join(work, "docs/log/build-order.md"), `| Chunk | Status |\n| --- | --- |\n${title ? `| 37n. ${title} | x |\n` : ""}`);
  };
  order("");
  git(work, "add", ".");
  git(work, "commit", "-qm", "main");
  git(work, "push", "-q", "origin", "HEAD:main");
  for (const name of ["theirs", "ours"]) {
    git(work, "checkout", "-q", "-b", name, "origin/main");
    order(`Chunk of ${name}`);
    git(work, "commit", "-qam", name);
    if (name === "theirs") git(work, "push", "-q", "origin", name);
  }
  const { lines, left } = renumber(work, config, { write: true });
  assert.deepEqual([lines, left], [["37n: renumber it by hand; its number is part of its name or heading."], 1]);
});
