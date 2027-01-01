// Which tests name an ID: each test of a Rust, JavaScript, or Python file, with the comments above it, and every test file
// as a whole. With `any`, as in a project with no test-data spec, a test file in any language counts, less docs, images,
// archives, fixtures, and what is no text to look in. Without it, only the code the kit knows, as a spec's gate reads it.

import { ACCEPTANCE_IN_TEXT, RULE_ID } from "../../docs/lib/ids/ids.mjs";

const CODE = /\.(rs|ts|tsx|js|mjs|cjs|py|toml|json|ya?ml)$/;
const RUST_TEST = /^\s*#\[(?:tokio::)?test\b|^\s*#\[rstest\b/;
const RUST_FN = /^(\s*)(?:pub(?:\([a-z]+\))? )?(?:async )?fn (\w+)/;
const JS_TEST = /^(\s*)(?:it|test)(?:\.\w+)?\(\s*(["'`])(.*?)\2/;
// A test run over a list of cases, `it.each([...])("name"`: its name comes after the list, which may span lines.
const JS_EACH = /^(\s*)(?:it|test)(?:\.\w+)*\.(?:each|for|skipIf|runIf)\b/;
const EACH_NAME = /[)`]\s*\(\s*(["'`])(.*?)\1/;
const JS_TESTS = /\.test\.(ts|tsx|mjs|js)$/;
const PY_TEST = /^(\s*)(?:async )?def (test\w*)/;
const PY_TESTS = /(^|\/)test_[^/]*\.py$|_test\.py$/;

/** Every token a text holds, with each underscore also read as a hyphen, so `sweep_bad_dates` names `sweep-bad-dates`. */
export function tokens(text) {
  const out = new Set();
  for (const t of String(text).match(/[A-Za-z0-9][A-Za-z0-9_-]*/g) ?? []) {
    out.add(t);
    out.add(t.replace(/_/g, "-"));
  }
  // An acceptance line's ID holds a dot, which no other token does: GM-07.3.
  for (const t of String(text).match(ACCEPTANCE_IN_TEXT) ?? []) out.add(t);
  return out;
}

/** How far a line is indented. */
const depth = (line) => line.search(/\S|$/);

/**
 * The text of the Python test whose `def` is at `at`: its decorators and the comments above them, however many lines,
 * then its body. A comment no deeper than the `def` ends the body, since it is the next test's.
 */
function pythonTest(lines, at) {
  const indent = depth(lines[at]);
  const above = (line) => line.trim() && (depth(line) > indent || (depth(line) === indent && /^\s*[@#)\]}]/.test(line)));
  let from = at;
  while (from > 0 && above(lines[from - 1])) from--;
  // Deeper lines left at the top are the body of the test before, with no blank line between them.
  while (depth(lines[from]) > indent) from++;
  // Text in a string of three quotes may start at any column, so only a line outside one ends the body.
  let quote = "";
  let end = at;
  for (; end < lines.length; end++) {
    const line = lines[end];
    if (end > at && !quote && line.trim() && depth(line) <= indent && !/^\s*\)/.test(line)) break;
    if (!quote && /^\s*#/.test(line)) continue;
    for (const [mark] of line.matchAll(/"""|'''/g)) quote = !quote ? mark : quote === mark ? "" : quote;
  }
  return lines.slice(from, end).join("\n").trimEnd();
}

/**
 * The text of the JavaScript test that opens at `at`, which is `named` there or further down: that line alone when it
 * also closes there, else to the `})` or `)` at its indent, or to the line before the next test, for one that closes on
 * a deeper line. A line such as `])("name", (n) => {` closes the list of cases and opens the test's own body.
 */
function jsTest(lines, at, named) {
  if (named && /\);?\s*$/.test(lines[at])) return lines[at];
  const indent = depth(lines[at]);
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || depth(line) > indent) continue;
    if (/^\s*\}?\)/.test(line)) {
      if (depth(line) < indent) return lines.slice(at, i).join("\n");
      if (!/[[({,`]\s*$/.test(line)) return lines.slice(at, i + 1).join("\n");
    } else if (/^\s*(\/\/|(?:it|test|describe)\b)/.test(line)) return lines.slice(at, i).join("\n");
  }
  return lines.slice(at).join("\n");
}

/** Each test in a code file, Rust, JavaScript, or Python, as `{ line, name, text }`: its body and the comment lines just above it. */
export function testsIn(path, text) {
  const lines = String(text).split(/\r?\n/);
  const out = [];
  const above = (at) => { const kept = []; for (let i = at - 1; i >= 0 && i >= at - 4 && /^\s*(\/\/|#\[)/.test(lines[i]); i--) kept.push(lines[i]); return kept.join("\n"); };
  const body = (from, indent, close) => { const end = lines.findIndex((l, i) => i > from && l.startsWith(indent + close)); return lines.slice(from, end < 0 ? lines.length : end + 1).join("\n"); };
  lines.forEach((line, at) => {
    if (path.endsWith(".rs") && RUST_TEST.test(line)) {
      for (let next = at + 1; next < Math.min(at + 4, lines.length); next++) {
        const fn = lines[next].match(RUST_FN);
        // The comments between #[test] and fn are the test's too, such as a `// C-GM-41` citing what it proves.
        if (fn) { out.push({ line: next + 1, name: fn[2], text: `${above(at)}\n${lines.slice(at, next).join("\n")}\n${body(next, fn[1], "}")}` }); break; }
      }
    } else if (JS_TESTS.test(path)) {
      const t = line.match(JS_TEST) ?? line.match(JS_EACH);
      if (!t) return;
      const whole = jsTest(lines, at, Boolean(t[3] ?? line.match(EACH_NAME)));
      const name = t[3] ?? whole.match(EACH_NAME)?.[2];
      if (name) out.push({ line: at + 1, name, text: `${above(at)}\n${whole}` });
    } else if (PY_TESTS.test(path)) {
      const t = line.match(PY_TEST);
      if (t) out.push({ line: at + 1, name: t[2], text: pythonTest(lines, at) });
    }
  });
  return out;
}

// A test or a scenario file as a whole: a fixture the generator writes may list IDs it proves nothing about.
const TEST_FILE = /(^|\/)(tests?|e2e|scenarios?)\/|[._-](test|spec)\.[a-z]+$|_tests?\.rs$/;
const FIXTURE = /(^|\/)fixtures\//;
// In any language: a text file in a test folder, whatever it is; and a program in a folder Ruby or Perl keeps its tests in, or
// named as a test, sign_in.bats, test.sh, test-sign-in.sh, tests.py, x_spec.rb, SignInTest.kt, or bin/test and x_test,
// which have no ending. A data file or a page is no program: an openapi-spec.yaml or a design.spec.html describes, and tests nothing.
const ANY_FOLDER = /(^|\/)(tests?|__tests__|e2e|scenarios?)\//i;
const ANY_PROGRAM = [/^(t|spec)\//, /\.(bats|t)$/, /(^|\/)tests?(\.\w+)?$/i, /(^|\/)test[_-][^/]+$/i, /[._-](tests?|specs?)\.\w+$/i, /[._-]tests?$/i, /[a-z0-9](Tests?|Spec)\.\w+$/];
const ANY_FIXTURE = /(^|\/)(__fixtures__|fixtures)\//i;
const NO_PROGRAM = /\.(ya?ml|json[5cl]?|xml|xsd|wsdl|x?html?|css|s[ac]ss|less|toml|ini|cfg|conf|properties|proto|graphql|gql|raml)$/i;
const NO_TEST = /\.(mdx?|rst|adoc|txt|log|csv|tsv|png|jpe?g|gif|webp|svg|ico|pdf|zip|t?gz|tar|bz2|xz|7z|jar|woff2?|[ot]tf|snap|lock)$/i;
/** The most bytes a file may have to be looked in with `any`: one past it is data, such as a recording. */
const MOST_BYTES = 1_000_000;

const isAnyTest = (path) => !NO_TEST.test(path) && (ANY_FOLDER.test(path) || (!NO_PROGRAM.test(path) && ANY_PROGRAM.some((each) => each.test(path))));
/** Whether a path is a test file as a whole: by its folder or its name, and with `any` in any language. */
const isTestFile = (path, any) => (any ? isAnyTest(path) : !FIXTURE.test(path) && TEST_FILE.test(path));

/**
 * Whether a file is text, with no NUL anywhere in it, and no larger than a test is. Its first bytes are looked at before the
 * rest is read, which most binary files need no more than, and code not at all. A link to a folder, or a file this user may
 * not open, is neither.
 */
function isText({ files, start, size }, path) {
  try {
    return !(size?.(path) > MOST_BYTES) && (CODE.test(path) || !start?.(path).includes("\0")) && !files(path).includes("\0");
  } catch {
    return false;
  }
}

/** The files codeFiles gives with `any`, by context: to tell a file that is no text, each is opened, and one command asks more than once. */
const looked = new WeakMap();

/**
 * The files looked in for an ID: the project's code outside docs/, and with `any` its tests in any language, less its
 * fixtures, whose sample tests show nothing, and those that are no text. `start` and `size` are project's (config.mjs).
 */
export function codeFiles(ctx, { any = false } = {}) {
  const code = (p) => !p.startsWith("docs/") && !/(^|\/)(node_modules|target|\.cache)\//.test(p);
  if (!any) return ctx.tracked.filter((p) => CODE.test(p) && code(p));
  if (!looked.has(ctx)) looked.set(ctx, ctx.tracked.filter((p) => (CODE.test(p) || isAnyTest(p)) && !ANY_FIXTURE.test(p) && code(p) && isText(ctx, p)));
  return looked.get(ctx);
}

/**
 * The tokens code names. With `tests`, only what a test or a scenario
 * names: each test's body and the comments above it, and every file under a
 * tests, e2e, or scenarios folder, and with `any` every other test file too.
 * Without, any code file, and its path.
 */
export function namedInCode(ctx, { tests = false, any = false } = {}) {
  const { files } = ctx;
  const named = new Set();
  for (const path of codeFiles(ctx, { any })) {
    if (!tests) {
      for (const t of tokens(files(path))) named.add(t);
      for (const t of tokens(path)) named.add(t);
    } else if (isTestFile(path, any)) for (const t of tokens(files(path))) named.add(t);
    else for (const each of testsIn(path, files(path))) for (const t of tokens(each.text)) named.add(t);
  }
  return named;
}

/** The code files that name each ID: Map(id, [path]). */
export function citingFiles(ctx, ids) {
  const out = new Map(ids.map((id) => [id, []]));
  for (const path of codeFiles(ctx)) {
    const text = ctx.files(path);
    if (!ids.some((id) => text.includes(id))) continue;
    const named = tokens(text);
    for (const id of ids) if (named.has(id)) out.get(id).push(path);
  }
  return out;
}

/**
 * The tests that cite each ID, for the proof file: Map(id, [{ path, line, name, text }]),
 * a test by its name, and a file under tests, e2e, or scenarios that cites it
 * outside any test it names as a whole, with no name. With `any`, a test file
 * in any language counts.
 */
export function testsCiting(ctx, ids, { any = false } = {}) {
  const out = new Map(ids.map((id) => [id, []]));
  for (const path of codeFiles(ctx, { any })) {
    const text = ctx.files(path);
    // The file's tokens are looked up among the IDs, never each ID in the file: doc:check asks for a whole project's.
    // As namedInCode reads them, an underscore names a hyphen too: R_GM_01 cites R-GM-01.
    if (!/[A-Z][-_]\d/.test(text)) continue;
    const named = [...tokens(text)].filter((id) => out.has(id));
    if (!named.length) continue;
    const found = new Set();
    for (const each of testsIn(path, text)) {
      const inTest = tokens(each.text);
      for (const id of named) if (inTest.has(id)) {
        out.get(id).push({ path, line: each.line, name: each.name, text: each.text });
        found.add(id);
      }
    }
    if (!isTestFile(path, any)) continue;
    for (const id of named) if (!found.has(id)) out.get(id).push({ path, line: null, name: null, text });
  }
  return out;
}

/**
 * The tests that prove a line or a rule, from testsCiting: { tests, rule }, those that cite it, else those that cite the
 * rule its By names, with `rule` that rule's ID; no tests when none does.
 */
export function provingTests(cites, id, by = "") {
  if (cites.get(id)?.length) return { tests: cites.get(id), rule: "" };
  if (RULE_ID.test(by) && cites.get(by)?.length) return { tests: cites.get(by), rule: by };
  return { tests: [], rule: "" };
}
