import assert from "node:assert/strict";
import { test } from "node:test";

import { fileLink, listed, plain, table } from "../markdown.mjs";
import { cleanLaid, seen } from "../words.mjs";

test("a doc's words made plain link nowhere, load nothing, and hide nothing", () => {
  const said = plain('![x](https://evil.example/a.png) <img src=x> `code` www.evil.example | @sam \u202Eabc\u200B\u001b[31m #12');
  assert.doesNotMatch(said, /[^\\]\[|<img|`|:\/\/|www\.|\u202E|\u200B|\u001b|@sam|#12/);
  assert.match(said, /\\\|/, "a pipe stays inside its cell");
  assert.equal(plain("a".repeat(20), 10), `${"a".repeat(9)}…`);
  assert.equal(seen("a\u202Eb\u0007c"), "abc");
});

test("a link is built from the path alone, whatever is in its name", () => {
  assert.equal(fileLink("docs/a b (1).md", "../..", "docs/a b (1).md", "runs"), "[docs/a b (1).md](../../docs/a%20b%20%281%29.md#runs)");
  assert.equal(fileLink("docs/x](http://evil).md", "../.."), "[docs/x\\](http:&#8203;//evil).md](../../docs/x%5D%28http://evil%29.md)");
});

test("a heading's anchor cannot end its link early, or start one beside it", () => {
  assert.equal(fileLink("a.md", "../..", "a.md", "a)*www.evil_x"), "[a.md](../../a.md#a%29%2Awww.evil%5Fx)");
});

test("a long table and a long list say how many more there are", () => {
  const lines = table(["A"], Array.from({ length: 203 }, (_, i) => [String(i)]));
  assert.equal(lines.at(-1), "And 3 more.");
  assert.equal(listed(Array.from({ length: 12 }, (_, i) => `W-${i}`)), "W-0, W-1, W-2, W-3, W-4, W-5, W-6, W-7, W-8, W-9, and 2 more");
});

test("a line the kit laid out keeps its own spaces, and no character in it that moves a terminal", () => {
  assert.equal(cleanLaid("    GM-01.2  \u001b[2J\u001b]0;pwn\u0007\u202Eall\tproven"), "    GM-01.2  [2J]0;pwnall proven");
});
