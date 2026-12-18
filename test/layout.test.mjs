import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { buildMap, codePurpose, docPurpose, MAP_FILE, needsHeader, trackedFiles } from "../scripts/map.mjs";
import { isImportLine, kitPath, leftoverPatterns, moved, moveProblems, rewrite } from "../scripts/move.mjs";

const KIT = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(join(KIT, file), "utf8");
const files = trackedFiles();

test("every code file of the kit, tests aside, says at its top what it is for", () => {
  const missing = files.filter(needsHeader).filter((file) => !codePurpose(read(file)));
  assert.deepEqual(missing, [], "start each with a comment whose first sentence says what the file does");
});

test("MAP.md lists the kit's files as they are, so npm run map has run since the last change", () => {
  assert.equal(read(MAP_FILE), buildMap(files, read), "run npm run map");
});

test("shared/ imports only Node's own modules, other shared files, and the self-contained guard", () => {
  const allowed = (from, spec) => {
    if (spec.startsWith("node:")) return true;
    if (!spec.startsWith(".")) return false;
    const target = join(from, "..", spec).slice(KIT.length).split("\\").join("/");
    return target.startsWith("shared/") || target === "features/guard/guard.mjs";
  };
  const bad = files
    .filter((file) => file.startsWith("shared/") && /\.m?js$/.test(file))
    // Named, bare, and dynamic imports, and a path built from the file's own place.
    .flatMap((file) => [...read(file).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+|new URL\(\s*)["']([^"']+)["']/gm)].map((match) => [file, match[1]]))
    // shared/kit.mjs names the kit's root folder, its parent, as a path: no import of anything there.
    .filter(([file, spec]) => !allowed(join(KIT, file), spec) && !(file === "shared/kit.mjs" && spec === "../"))
    .map(([file, spec]) => `${file} imports ${spec}`);
  assert.deepEqual(bad, []);
});

test("a move rewrites each import that points at a moved file or folder, from where both end up", () => {
  const toShared = [["lib/process.mjs", "shared/process.mjs"], ["lib/browser", "shared/browser"], ["test/lock.test.mjs", "shared/test/lock.test.mjs"]];
  const deeper = [["lib/review.mjs", "features/review/lib/review.mjs"], ["lib/design", "features/design/lib"], ["test/ids.test.mjs", "features/docs/test/ids.test.mjs"]];
  const rows = [
    // [what it shows, the moves, the file, its text, the text after]
    ["a file that stays, importing one that moves", toShared, "lib/app/start.mjs", 'import { sleep } from "../process.mjs";', 'import { sleep } from "../../shared/process.mjs";'],
    ["a file inside a moved folder, importing a moved file", toShared, "lib/browser/settle.mjs", 'import { sleep } from "../process.mjs";', 'import { sleep } from "../process.mjs";'],
    ["a moved test, importing a file that stays", toShared, "test/lock.test.mjs", 'import { tryLock } from "../lib/lock.mjs";', 'import { tryLock } from "../../lib/lock.mjs";'],
    ["a dynamic import, a bare import, and a URL", toShared, "bin/wf.mjs", 'await import("../lib/browser/cdp.mjs");\nimport "../lib/process.mjs";\nnew URL("../lib/process.mjs", import.meta.url)', 'await import("../shared/browser/cdp.mjs");\nimport "../shared/process.mjs";\nnew URL("../shared/process.mjs", import.meta.url)'],
    ["a package import is left alone", toShared, "lib/app/start.mjs", 'import x from "node:fs"; import y from "pkg";', 'import x from "node:fs"; import y from "pkg";'],
    ["a file moved deeper, importing one that stays", deeper, "lib/review.mjs", 'import { x } from "./setup/ai.mjs";', 'import { x } from "../../../lib/setup/ai.mjs";'],
    ["files inside a folder moved deeper, importing each other", deeper, "lib/design/render.mjs", 'import { y } from "./check.mjs";', 'import { y } from "./check.mjs";'],
    ['the kit\'s root as "..", from a test moved deeper', deeper, "test/ids.test.mjs", 'new URL("..", import.meta.url)', 'new URL("../../..", import.meta.url)'],
  ];
  for (const [what, moves, file, text, after] of rows) assert.equal(rewrite(text, file, moves), after, what);
  assert.equal(moved("lib/browser/cdp.mjs", toShared), "shared/browser/cdp.mjs");
  assert.equal(moved("lib/browserish.mjs", toShared), "lib/browserish.mjs", "a folder move takes only what is inside it");
  assert.equal(kitPath("./lib\\x.mjs/"), "lib/x.mjs", "an argument is read as git names the path");
  assert.deepEqual(moveProblems([["lib/nope.mjs", "x.mjs"], ["README.md", "AGENTS.md"]], files), ["lib/nope.mjs is not a file or folder git tracks", "AGENTS.md is there already; git mv would put README.md inside it"]);
});

test("a file's purpose is its leading comment's first sentence, a doc's lead, or a skill's description", () => {
  assert.equal(codePurpose("#!/usr/bin/env node\n// The command line. Run it anywhere:\n// more\n\nconst x = 1;\n"), "The command line.");
  assert.equal(codePurpose('#!/usr/bin/env python3\n"""Read the ledger. Then more."""\n'), "Read the ledger.");
  assert.equal(codePurpose("/** The page's state,\n * kept here. */\nexport const s = 1;\n"), "The page's state, kept here.");
  assert.equal(codePurpose("const x = 1;\n"), "");
  assert.equal(docPurpose("# Title\n\nWhat it is for. And more.\n\n## Part\n"), "What it is for.");
  assert.equal(docPurpose("---\nname: x\ndescription: >-\n  Does a thing well. Use it then.\n---\n\n# X\n"), "Does a thing well.");
  // A description that runs over several lines is read whole, never cut at the first line's end.
  assert.equal(docPurpose("---\nname: x\ndescription: Triages issues (type, area,\n  status, a comment), then more. Use it.\nmodel: inherit\n---\n"), "Triages issues (type, area, status, a comment), then more.");
});

/** Every relative or package specifier a file imports, by any form. */
const importsOf = (file) => [...read(file).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+|new URL\(\s*)["']([^"']+)["']/gm)].map((match) => match[1]);

test("the guard imports only Node's own modules, and the feature registry nothing at all", () => {
  // shared/ may import the guard only because it is self-contained, and the config reads the registry at load.
  // Its policy loader is its one import; it reads features/, its own parent, for each feature's guard.json, as data.
  assert.deepEqual(importsOf("features/guard/guard.mjs").filter((spec) => !spec.startsWith("node:")), ["./policy.mjs"]);
  assert.deepEqual(importsOf("features/guard/policy.mjs").filter((spec) => !spec.startsWith("node:") && spec !== "../"), []);
  // It reads features/ for each feature's feature.json, as data, and imports no kit code.
  assert.deepEqual(importsOf("features/index.mjs").filter((spec) => !spec.startsWith("node:") && spec !== "./"), []);
});

test("every code file the kit runs is in a folder the package ships", () => {
  // A file outside package.json's files works from this checkout but is missing from the published package.
  const shipped = JSON.parse(read("package.json")).files;
  const devOnly = /^(test|scripts|\.github|\.claude)\/|\/test\//;
  const left = files.filter((file) => /\.m?js$/.test(file) && !devOnly.test(file) && !shipped.some((entry) => file.startsWith(`${entry}/`)));
  assert.deepEqual(left, []);
});

/** The feature a kit file belongs to: a features/<id>/ folder's id when it has a feature.json, else "always", as bin/, an always-on part's folder, and the registry, features/index.mjs, are. */
const ownerOf = (file) => {
  if (file.startsWith("features/")) return existsSync(join(KIT, "features", file.split("/")[1], "feature.json")) ? file.split("/")[1] : "always";
  return file.startsWith("bin/") ? "always" : null;
};

test("features import only shared code, the always-on parts, and the features they require (a warning until step 6)", async (t) => {
  const { FEATURES } = await import("../features/index.mjs");
  const requires = Object.fromEntries(FEATURES.map((feature) => [feature.id, feature.requires]));
  const crossings = files
    .filter((file) => (file.startsWith("bin/") || (file.startsWith("features/") && !file.includes("/test/"))) && /\.m?js$/.test(file))
    .flatMap((file) => importsOf(file).filter((spec) => spec.startsWith(".")).map((spec) => [file, join(KIT, file, "..", spec).slice(KIT.length).split("\\").join("/")]))
    .filter(([, target]) => target.startsWith("features/"))
    .filter(([file, target]) => {
      const [from, to] = [ownerOf(file), ownerOf(target)];
      return from !== to && to !== "always" && !(requires[from] ?? []).includes(to);
    })
    .map(([file, target]) => `${file} (${ownerOf(file)}) imports ${target} (${ownerOf(target)})`);
  // Each line is a crossing step 5 carries along, and step 6 turns this into a failure.
  for (const line of crossings) t.diagnostic(line);
  t.diagnostic(`${crossings.length} imports cross from one feature into another it does not require`);
  assert.ok(Array.isArray(crossings));
});

test("a feature's commands.mjs loads its code only when its command runs", () => {
  // bin/wf.mjs imports every feature's commands.mjs at start, the branch hooks' runs too, so a static import of a
  // feature's own code there would load it on every run.
  // The config is loaded at start anyway, by bin/wf.mjs, so a static import of it costs nothing; config's own names it as ./lib/config.mjs.
  const config = (file, spec) => spec.endsWith("/config/lib/config.mjs") || (file === "features/config/commands.mjs" && spec === "./lib/config.mjs");
  const allowed = (file, spec) => spec.startsWith("node:") || /(^|\/)shared\//.test(spec) || config(file, spec);
  const bad = files
    .filter((file) => /^features\/[^/]+\/commands\.mjs$/.test(file))
    .flatMap((file) => [...read(file).matchAll(/^\s*import\s+(?:[^"'()]*\sfrom\s*)?["']([^"']+)["']/gm)].map((match) => [file, match[1]]))
    .filter(([file, spec]) => !allowed(file, spec))
    .map(([file, spec]) => `${file} imports ${spec} at load; import it inside the command`);
  assert.deepEqual(bad, []);
});

test("a move lists each mention it cannot rewrite: the path, a file's quoted name, and a folder joined from parts", () => {
  assert.deepEqual(leftoverPatterns("plugins/review/scripts"), ["plugins/review/scripts", '"review", "scripts"']);
  assert.deepEqual(leftoverPatterns("lib/release.mjs"), ["lib/release.mjs", '"release.mjs"', '"lib", "release.mjs"']);
  const rows = [
    // [a line git grep found, whether the rewrite already handled it]
    ['lib/a.mjs:3:import { x } from "../release.mjs";', true],
    ['lib/a.mjs:9:  const { y } = await import("../release.mjs");', true],
    ['lib/a.mjs:4:export { z } from "./release.mjs";', true],
    ['lib/review.mjs:15:export const SCRIPTS = path.join(KIT_ROOT, "plugins", "review", "scripts");', false],
    ["docs/a.md:2:Where it comes from, and what to import from it: lib/release.mjs.", false],
  ];
  for (const [line, handled] of rows) assert.equal(isImportLine(line), handled, line);
});
