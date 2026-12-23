import assert from "node:assert/strict";
import { test } from "node:test";

import { editJson, pretty } from "../jsonedit.mjs";

const set = (text, path, value) => editJson(text, [{ path: path.split("."), value }]);
const unset = (text, path) => editJson(text, [{ path: path.split("."), unset: true }]);

test("a value is changed where it stands, and nothing else of the text moves", () => {
  const text = '{\n    "a" : 1,\n\n    "b": { "c": [1,2], "d": "x" }\n}\n';
  assert.equal(set(text, "b.d", "y"), text.replace('"x"', '"y"'));
  assert.equal(set(text, "a", 2), text.replace('"a" : 1', '"a" : 2'));
});

test("a new key goes last in its group, laid out as the keys beside it are", () => {
  assert.equal(set('{\n  "a": 1\n}\n', "b.c", "x"), '{\n  "a": 1,\n  "b": { "c": "x" }\n}\n');
  assert.equal(set('{\n\t"a": {\n\t\t"b": [1, 2]\n\t}\n}', "a.c", true), '{\n\t"a": {\n\t\t"b": [1, 2],\n\t\t"c": true\n\t}\n}', "tabs stay tabs");
  assert.equal(set('{ "a": { "b": 1 } }', "a.c", [1]), '{ "a": { "b": 1, "c": [1] } }', "a file on one line stays on one");
  assert.equal(set('{"a":{"b":1}}', "a.c", { d: [1, 2] }), '{"a":{"b":1,"c":{"d":[1,2]}}}', "with no spaces where it has none");
  // As JSON.stringify writes a config, every list and group is opened out; so is what is added.
  const opened = JSON.stringify({ a: [1, 2], b: { c: 1 } }, null, 2);
  assert.equal(set(opened, "b.d", ["x"]), JSON.stringify({ a: [1, 2], b: { c: 1, d: ["x"] } }, null, 2));
});

test("an empty file, and an empty group, take their first key", () => {
  assert.equal(set("{}\n", "a.b", 1), '{\n  "a": { "b": 1 }\n}\n');
  assert.equal(set('{\n  "a": {},\n  "z": 1\n}', "a.b", 1), '{\n  "a": {\n    "b": 1\n  },\n  "z": 1\n}');
  assert.equal(set('{"a":{}}', "a.b", 1), '{"a":{"b":1}}');
});

test("a key is taken out with its comma, first, last, or alone", () => {
  const text = '{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}\n';
  assert.equal(unset(text, "a"), '{\n  "b": 2,\n  "c": 3\n}\n');
  assert.equal(unset(text, "b"), '{\n  "a": 1,\n  "c": 3\n}\n');
  assert.equal(unset(text, "c"), '{\n  "a": 1,\n  "b": 2\n}\n');
  assert.equal(unset('{ "a": { "b": 1 } }', "a.b"), '{ "a": {} }');
  assert.equal(unset(text, "a.b.c"), text, "one that is not there changes nothing");
});

test("a key written twice: the last is the one read, so it is the one set, and both are taken out", () => {
  const text = '{ "a": { "b": 1 }, "x": 0, "a": { "b": 2 } }';
  assert.equal(set(text, "a.b", 3), '{ "a": { "b": 1 }, "x": 0, "a": { "b": 3 } }');
  assert.equal(unset(text, "a"), '{ "x": 0 }');
});

test("a path under a value that is no group replaces it with one", () => {
  assert.equal(set('{\n  "a": "x",\n  "b": 1\n}', "a.c.d", 1), '{\n  "a": { "c": { "d": 1 } },\n  "b": 1\n}');
  assert.equal(set('{ "a": null }', "a.c", 1), '{ "a": { "c": 1 } }');
});

test("Windows line endings and a byte-order mark stay, in what is added too", () => {
  const text = '\uFEFF{\r\n  "a": 1\r\n}\r\n';
  const long = ["a".repeat(40), "b".repeat(40)];
  const after = set(text, "b", long);
  assert.ok(after.startsWith("\uFEFF{\r\n"));
  assert.equal(after.replaceAll("\r\n", "").includes("\n"), false, "no line ends in \\n alone");
  assert.deepEqual(JSON.parse(after.slice(1)), { a: 1, b: long });
});

test("strings that look like structure are read as strings", () => {
  const text = '{ "a{": "}, \\"b\\": [", "\\u0062": 1, "c": "\\\\" }';
  assert.equal(set(text, "b", 2), text.replace(": 1", ": 2"), "an escaped key is the key it spells");
  assert.equal(unset(text, "a{"), '{ "\\u0062": 1, "c": "\\\\" }');
});

/** A small seeded random source, so a failure comes back. */
const source = (seed) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

test("whatever the text's layout, an edit reads back as the same edit of the value", () => {
  const random = source(7);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const keys = ["a", "b", "c", "x y", "{"];
  const make = (depth) => {
    const kind = random();
    if (depth && kind < 0.45) return Object.fromEntries(keys.filter(() => random() < 0.5).map((key) => [key, make(depth - 1)]));
    if (depth && kind < 0.6) return Array.from({ length: Math.floor(random() * 3) }, () => make(depth - 1));
    return pick([1, -2.5e3, "t", "}\n\"", true, null, ""]);
  };
  const space = () => pick(["", "", " ", "\n", "\r\n  ", "\t"]);
  const write = (value) => {
    if (Array.isArray(value)) return `[${space()}${value.map((each) => write(each) + space()).join(`,${space()}`)}]`;
    if (value && typeof value === "object") return `{${space()}${Object.entries(value).map(([key, each]) => `${JSON.stringify(key)}${space()}:${space()}${write(each)}${space()}`).join(`,${space()}`)}}`;
    return JSON.stringify(value);
  };
  const isGroup = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  const put = (value, [key, ...rest], next) => ({ ...(isGroup(value) ? value : {}), [key]: rest.length ? put(isGroup(value) ? value[key] : undefined, rest, next) : next });
  const drop = (value, [key, ...rest]) => {
    if (!isGroup(value) || !Object.hasOwn(value, key)) return value;
    if (rest.length) return { ...value, [key]: drop(value[key], rest) };
    const { [key]: _, ...others } = value;
    return others;
  };
  for (let round = 0; round < 3000; round++) {
    const value = Object.fromEntries(keys.filter(() => random() < 0.6).map((key) => [key, make(3)]));
    const text = space() + write(value) + space();
    const path = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(keys));
    const next = make(2);
    assert.deepEqual(JSON.parse(editJson(text, [{ path, value: next }])), put(value, path, next), JSON.stringify({ text, path, next }));
    assert.deepEqual(JSON.parse(editJson(text, [{ path, unset: true }])), drop(value, path), JSON.stringify({ text, path }));
  }
});

test("a text that is not JSON is refused", () => {
  for (const bad of ["", "{ broken", '{ "a": 1, }', '["a']) assert.throws(() => set(bad, "a", 1), SyntaxError, bad);
});

test("a value prints on one line while it fits in 72 characters, at the file's own indentation", () => {
  assert.equal(pretty({ a: [1, 2] }), '{ "a": [1, 2] }');
  const long = ["x".repeat(40), "y".repeat(40)];
  assert.equal(pretty(long, "", "    "), `[\n    "${long[0]}",\n    "${long[1]}"\n]`);
});
