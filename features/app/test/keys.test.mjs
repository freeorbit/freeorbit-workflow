// How a press step's keys are read: names in any case, aliases, one
// character, and keys held with "+", as Chromium's key events (#219).

import assert from "node:assert/strict";
import { test } from "node:test";

import { keyEvents, pressKeys } from "../lib/page/keys.mjs";

const brief = (events) => events.map((e) => `${e.type} ${e.key}${e.modifiers ? ` +${e.modifiers}` : ""}${e.text ? ` "${e.text}"` : ""}${e.commands ? ` [${e.commands}]` : ""}`);

test("a named key goes down and up, typing its text where it has one", () => {
  assert.deepEqual(brief(keyEvents("Enter")), ['keyDown Enter "\r"', "keyUp Enter"]);
  assert.deepEqual(brief(keyEvents("tab")), ["rawKeyDown Tab", "keyUp Tab"]);
  assert.deepEqual(brief(keyEvents("esc")), ["rawKeyDown Escape", "keyUp Escape"]);
  assert.deepEqual(brief(keyEvents("Down")), ["rawKeyDown ArrowDown", "keyUp ArrowDown"]);
  assert.deepEqual(brief(keyEvents("Space")), ['keyDown   " "', "keyUp  "]);
  assert.equal(keyEvents("Enter")[0].windowsVirtualKeyCode, 13);
});

test("one character types itself, with its code", () => {
  assert.deepEqual(brief(keyEvents("a")), ['keyDown a "a"', "keyUp a"]);
  assert.deepEqual(keyEvents("7").map((e) => e.code), ["Digit7", "Digit7"]);
});

test("held keys go down first and up last, and a letter held with Control reads as a person's keyboard gives it", () => {
  assert.deepEqual(brief(keyEvents("Shift+Tab")), ["rawKeyDown Shift +8", "rawKeyDown Tab +8", "keyUp Tab +8", "keyUp Shift"]);
  assert.deepEqual(brief(keyEvents("Shift+a")), ["rawKeyDown Shift +8", 'keyDown A +8 "A"', "keyUp A +8", "keyUp Shift"]);
  assert.deepEqual(brief(keyEvents("Control+K", "linux")), ["rawKeyDown Control +2", "rawKeyDown k +2", "keyUp k +2", "keyUp Control"], "e.key is k, not K");
  assert.deepEqual(brief(keyEvents("Control+Shift+z", "linux")), ["rawKeyDown Control +2", "rawKeyDown Shift +10", "rawKeyDown Z +10", "keyUp Z +10", "keyUp Shift +2", "keyUp Control"]);
  assert.deepEqual(brief(keyEvents("Alt++")), ["rawKeyDown Alt +1", "rawKeyDown + +1", "keyUp + +1", "keyUp Alt"], "the plus key, held with Alt");
  assert.deepEqual(brief(keyEvents("+")), ['keyDown + "+"', "keyUp +"]);
});

test("on macOS, Meta's editing shortcuts carry their command, redo with Shift; elsewhere the key does it alone", () => {
  assert.deepEqual(keyEvents("Meta+A", "darwin")[1].commands, ["selectAll"]);
  assert.deepEqual(keyEvents("Meta+Z", "darwin")[1].commands, ["undo"]);
  assert.deepEqual(keyEvents("Meta+Shift+Z", "darwin")[2].commands, ["redo"]);
  assert.equal(keyEvents("Control+A", "darwin")[1].commands, undefined, "Control+A on macOS is the start of the line, not select all");
  assert.equal(keyEvents("Control+A", "linux")[1].commands, undefined);
});

test("press never copies, cuts, or pastes, and Shift with a character it changes asks for that character", () => {
  for (const combo of ["Control+C", "Control+x", "Meta+V", "Control+Shift+V"]) assert.throws(() => keyEvents(combo), /press does not copy, cut, or paste: the clipboard is the person's/, combo);
  assert.throws(() => keyEvents("Shift+1"), /press the character itself, such as press !/);
  assert.throws(() => keyEvents("Shift++"), /press the character itself/);
});

test("a key it does not know, a held key that is not one to hold, or a stray plus says which", () => {
  assert.throws(() => keyEvents("Enterr"), /no key "Enterr"; keys are Enter, Tab, Escape/);
  assert.throws(() => keyEvents("Tab+a"), /"Tab" is not a key to hold; hold Control, Shift, Alt, or Meta/);
  for (const combo of ["", "Control+", "a+", "Control++Shift+a"]) assert.throws(() => keyEvents(combo), /usage: press <key>/, JSON.stringify(combo));
});

test("press on a Tauri app fails and says why, after reading the keys", async () => {
  const p = { call: () => assert.fail("no key is sent") };
  await assert.rejects(pressKeys(p, "Enter", false), /press needs a web app's browser/);
  await assert.rejects(pressKeys(p, "Nope", false), /no key "Nope"/, "a wrong key is named first");
});
