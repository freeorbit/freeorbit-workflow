import assert from "node:assert/strict";
import { test } from "node:test";

import { KIT_KINDS as KINDS, kindsFor } from "../kinds.mjs";

/** A config with only what kindsFor reads: the project's own kinds. */
const withKinds = (kinds) => ({ design: { kinds } });
const FIXED = {
  look: ["#3b82f6", "look here"],
  bug: ["#ef4444", "bug"],
  drift: ["#f59e0b", "drift"],
  ok: ["#22c55e", "fine"],
  new: ["#a855f7", "new or changed"],
};

test("every kind keeps its colour and word, and each colour is one kind's", () => {
  assert.deepEqual(Object.keys(KINDS), Object.keys(FIXED), "a kind was added, removed, or moved; add new kinds at the end, and to FIXED");
  for (const [kind, [color, word]] of Object.entries(FIXED)) {
    assert.equal(KINDS[kind].color, color, kind);
    assert.equal(KINDS[kind].word, word, kind);
    assert.ok(KINDS[kind].use, `${kind} says when to use it`);
  }
  const colors = Object.values(KINDS).map((k) => k.color.toLowerCase());
  assert.equal(new Set(colors).size, colors.length, "two kinds share a colour");
});

test("a project adds its own kinds after the kit's, and may not change one", () => {
  const extra = { pin: { color: "#14b8a6", word: "pinned", use: "A value fixed on purpose." } };
  assert.deepEqual(Object.keys(kindsFor(withKinds(extra))), [...Object.keys(KINDS), "pin"]);
  assert.throws(() => kindsFor(withKinds({ bug: { color: "#000001", word: "b", use: "u" } })), /already has a kind named bug/);
  assert.throws(() => kindsFor(withKinds({ mine: { color: "#EF4444", word: "m", use: "u" } })), /already the colour of bug/);
  assert.throws(() => kindsFor(withKinds({ mine: { color: "#000001" } })), /a color, a word, and a use/);
});
