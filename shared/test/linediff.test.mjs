import assert from "node:assert/strict";
import { test } from "node:test";

import { lineDiff } from "../linediff.mjs";

const lines = (...all) => `${all.join("\n")}\n`;

test("a diff shows each change with two lines about it, and ... between changes far apart", () => {
  const before = lines("a", "b", "c", "d", "e", "f", "g", "h", "i", "j");
  const after = lines("a", "b", "c", "D", "e", "f", "g", "h", "i", "j", "k");
  assert.deepEqual(lineDiff(before, after), ["  b", "  c", "- d", "+ D", "  e", "  f", "...", "  i", "  j", "+ k"]);
});

test("a file made new is all added, one the same shows nothing, and line endings are no change", () => {
  assert.deepEqual(lineDiff("", lines("a", "b")), ["+ a", "+ b"]);
  assert.deepEqual(lineDiff(lines("a"), lines("a")), []);
  assert.deepEqual(lineDiff("\uFEFFa\r\nb\r\n", lines("a", "b")), []);
});

test("a line in both is kept between two changes, not shown out and in", () => {
  assert.deepEqual(lineDiff(lines("x", "same", "y"), lines("1", "same", "2")), ["- x", "+ 1", "  same", "- y", "+ 2"]);
});

test("a change too large to compare is shown whole, out then in", () => {
  const many = (word) => lines(...Array.from({ length: 2100 }, (_, i) => `${word}${i}`));
  const diff = lineDiff(many("a"), many("b"));
  assert.equal(diff.length, 4200);
  assert.equal(diff[2099][0] + diff[2100][0], "-+");
});
