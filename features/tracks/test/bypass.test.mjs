import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { readProof, readProofFile, readWalks, withPart, withWalks } from "../../docs/lib/logs/proof.mjs";
import { runGh } from "../lib/bypass.mjs";
import { runSignoffs } from "../lib/signoffs.mjs";
import { runTrack } from "../lib/tracks.mjs";

const PROOF = "docs/log/proof/CH-12.md";
const REASON = "Eleven tests need CI's gitleaks | they passed there on the base";
const config = (more = {}) => merge(DEFAULTS, { team: "team", people: [{ name: "Sam", handle: "sam", roles: ["owner"] }], tracks: { fullCheck: "npx wf check --all" }, ...more });

/** gh signed in as `login`, an admin or not; or no gh. */
const ghAs = (login, permission = "admin") => (args) => (login === null ? { error: new Error("ENOENT") } : { status: 0, stdout: `${args[1] === "user" ? login : permission}\n` });

/** wf done chunk CH-12 in a folder of its own, each command passing unless `failing` names it: { code, out, ran, file }. */
function done(args, { root = mkdtempSync(join(tmpdir(), "wf-tracks-bypass-")), failing = [], gh = ghAs("sam"), cfg = config(), phase = "done", today = "2026-12-22" } = {}) {
  const ran = [];
  const result = (cmd) => {
    ran.push(cmd);
    return { status: failing.some((part) => cmd.includes(part)) ? 1 : 0 };
  };
  const texts = { [cfg.logs.ledger]: "Last reviewed: abc1234 on 2026-12-20\n", [cfg.buildOrder.done]: "| Chunk | Title | Who | Status |\n| --- | --- | --- | --- |\n| CH-12 | Jobs | developer | Done |\n" };
  const io = { sh: result, wf: (wfArgs) => result(`npx wf ${wfArgs.join(" ")}`), read: (path) => texts[path] ?? "", branch: () => "core/x", head: () => "abc1234", files: () => [], reviewedAfter: () => false, gh, today };
  const out = [];
  const code = runTrack(root, cfg, phase, args, io, (line) => out.push(line));
  return { root, code, out, ran, file: existsSync(join(root, PROOF)) ? readFileSync(join(root, PROOF), "utf8") : null };
}
const CHUNK = ["chunk", "CH-12"];
const BYPASS = [...CHUNK, "--bypass-full-check", REASON];

test("an admin's bypass lets the chunk end past a failed full check alone, and the proof file keeps who, when, and why", () => {
  assert.equal(done(CHUNK, { failing: ["check --all"] }).code, 1, "with no bypass the full check holds the chunk");
  const { code, out, file } = done(BYPASS, { failing: ["check --all"] });
  assert.equal(code, 0, out.join("\n"));
  assert.ok(out.some((line) => line.startsWith("BYPASS the project's full check passes: `npx wf check --all` failed; bypassed by @sam on 2026-12-22: Eleven tests")), out.join("\n"));
  assert.ok(out.some((line) => line.startsWith(`WROTE ${PROOF}: the full check's bypass`)));
  assert.match(file, /## Bypassed\n\n\| Check \| Who \| Date \| Why \|\n\| --- \| --- \| --- \| --- \|\n\| full check \| @sam \| 2026-12-22 \| Eleven tests need CI's gitleaks \\\| they passed there on the base \|\n/);
  const other = done(BYPASS, { failing: ["check --all", "doc:check"] });
  assert.equal(other.code, 1, "every other gate still holds");
  assert.equal(other.file, null, "and nothing is kept until they pass");
});

test("a bypass the full check did not need is not kept, and a later pass takes an earlier one out", () => {
  const first = done(BYPASS, { failing: ["check --all"] });
  const again = done(CHUNK, { root: first.root });
  assert.equal(again.code, 0);
  assert.doesNotMatch(again.file, /Bypassed/);
  const unneeded = done(BYPASS);
  assert.equal(unneeded.code, 0);
  assert.equal(unneeded.file, null);
  assert.ok(unneeded.out.some((line) => /the full check passed, so the bypass is not kept/.test(line)));
  const failed = done(CHUNK, { root: done(BYPASS, { failing: ["check --all"] }).root, failing: ["check --all"] });
  assert.match(failed.file, /Bypassed/, "a run that fails changes nothing");
});

test("a bypass that does not count stops before any check runs, and says why", () => {
  for (const [options, why] of [
    [{ gh: ghAs("sam", "write") }, /@sam is a repository admin now/],
    [{ gh: ghAs("kim") }, /@kim is not one of the project's people/],
    [{ gh: ghAs(null) }, /gh is not installed or not signed in, or did not answer/],
  ]) {
    const { code, out, ran } = done(BYPASS, options);
    assert.equal(code, 1);
    assert.match(out.join("\n"), why);
    assert.deepEqual(ran, []);
  }
  for (const reason of ["  ", "word ".repeat(200), "two\nlines"]) assert.equal(done([...CHUNK, "--bypass-full-check", reason]).code, 1, JSON.stringify(reason.slice(0, 12)));
});

test("in a solo project the one person bypasses, with no admin to confirm", () => {
  const solo = (people) => done(BYPASS, { failing: ["check --all"], gh: ghAs(null), cfg: config({ team: "solo", people }) }).file;
  assert.match(solo([{ name: "Sam", handle: "sam", roles: ["owner"] }]), /\| full check \| @sam \|/);
  assert.match(solo([{ name: "Sam", roles: ["owner"] }]), /\| full check \| Sam \|/);
});

test("the bypass is only wf done chunk's, with a chunk and a reason", () => {
  for (const args of [[...CHUNK, "--bypass-full-check"], ["chunk", "--bypass-full-check", REASON], ["quick", "--bypass-full-check", REASON], [...CHUNK, "--bypass-full-check", "--follow-up"], [...BYPASS, "--bypass-full-check", REASON]]) {
    const { code, out } = done(args);
    assert.equal(code, 2, args.join(" "));
    assert.match(out[0], /^Usage: wf done .*--bypass-full-check "<reason>"/);
  }
  assert.equal(done(BYPASS, { phase: "ready" }).code, 2);
  assert.equal(done(["chunk", "--bypass-full-check", REASON, "CH-12"], { failing: ["check --all"] }).code, 0, "before the chunk too");
});

test("a rewrite of the proof or the walks keeps the bypass, and the bypass keeps both", () => {
  const { root } = done(BYPASS, { failing: ["check --all"] });
  const path = join(root, PROOF);
  const table = "| Line | How it was proven | By |\n| --- | --- | --- |\n| GM-01.1 | test | a test |";
  const text = withWalks(withPart(readFileSync(path, "utf8"), "CH-12", table), "CH-12", new Map([["GM-01.2", { chunk: "CH-12", verdict: "done", who: "Sam", date: "2026-12-22", note: "" }]]));
  assert.match(text, /## Bypassed\n\n[^#]*@sam/);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const { file } = done(BYPASS, { root, failing: ["check --all"] });
  assert.equal(file, text, "the same bypass again changes nothing");
  assert.equal(readProof(file, "CH-12").size, 1);
  assert.equal(readWalks(file).size, 1);
});

test("a follow-up keeps how the chunk was closed: a pass leaves the bypass, and one of its own goes below", () => {
  const { root, file } = done(BYPASS, { failing: ["check --all"] });
  const passed = done([...CHUNK, "--follow-up"], { root });
  assert.equal(passed.code, 0, passed.out.join("\n"));
  assert.equal(passed.file, file);
  const second = [...CHUNK, "--follow-up", "--bypass-full-check", "Still CI alone"];
  const both = done(second, { root, failing: ["check --all"], today: "2027-01-05" }).file;
  assert.match(both, /\| full check \| @sam \| 2026-12-22 \| Eleven .*\n\| full check \| @sam \| 2027-01-05 \| Still CI alone \|\n/);
  assert.equal(done(second, { root, failing: ["check --all"], today: "2027-01-06" }).file, both, "a rerun adds no row");
});

test("the file never says every gate passed over a bypass, and a rerun on a later day keeps the first date", () => {
  const { root, file } = done(BYPASS, { failing: ["check --all"] });
  assert.match(file, /once every gate but the project's full check passed, which was bypassed as below;/);
  assert.equal(readProofFile(file, "CH-12").bypassed, true);
  assert.equal(done(BYPASS, { root, failing: ["check --all"], today: "2026-12-24" }).file, file);
  assert.match(done(CHUNK, { root }).file, /once every gate passed;/);
});

test("a bypass given where no full check is set is said not to be kept", () => {
  const { code, out, file } = done(BYPASS, { cfg: config({ tracks: { fullCheck: "" } }) });
  assert.equal(code, 0);
  assert.equal(file, null);
  assert.ok(out.some((line) => /^NOTE the full check is not set, in tracks\.fullCheck, so the bypass is not kept/.test(line)));
});

test("gh is asked about the project's own repository, never the one GH_REPO names", { skip: process.platform === "win32" }, () => {
  const bin = mkdtempSync(join(tmpdir(), "wf-tracks-gh-"));
  writeFileSync(join(bin, "gh"), '#!/bin/sh\necho "repo=${GH_REPO:-own}"\n');
  chmodSync(join(bin, "gh"), 0o755);
  assert.equal(runGh(bin, { PATH: `${bin}:${process.env.PATH}`, GH_REPO: "sam/own" })(["api"]).stdout.trim(), "repo=own");
});

test("wf signoffs fails when gh is there and does not answer, and reads no gh, or no pull request, as no body", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-signoffs-slow-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  const asked = (answer) => runSignoffs(root, config(), [], "2026-12-22", { gh: () => answer });
  const failed = (code) => ({ status: null, stdout: "", error: Object.assign(new Error(code), { code }) });
  assert.throws(() => asked(failed("ETIMEDOUT")), /gh did not answer .* \(ETIMEDOUT\), so its open sign-offs cannot be read/);
  assert.equal(asked(failed("ENOENT")), 0);
  assert.equal(asked({ status: 1, stdout: "" }), 0);
});

test("wf signoffs --bypass reads and writes the same repository's pull request, whatever GH_REPO names", { skip: process.platform === "win32" }, () => {
  const root = mkdtempSync(join(tmpdir(), "wf-signoffs-repo-"));
  const bin = mkdtempSync(join(tmpdir(), "wf-signoffs-gh-"));
  const log = join(bin, "log");
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "\${GH_REPO:-own} $1 $2" >> "${log}"\ncase "$1 $2" in\n"pr view") echo '{"body":"Words"}' ;;\n"api user") echo sam ;;\n"pr edit") cat > /dev/null ;;\n*) echo admin ;;\nesac\n`);
  chmodSync(join(bin, "gh"), 0o755);
  mkdirSync(join(root, "docs/log"), { recursive: true });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ team: "team", people: [{ name: "Sam", handle: "sam", roles: ["owner"] }], logs: { openQuestions: "docs/log/open.md" } }));
  writeFileSync(join(root, "docs/log/open.md"), "# Open questions\n\n## CH-01: Sign in\n\n| ID | Question | Needs | Story | Raised |\n| --- | --- | --- | --- | --- |\n| Q-012 | Which? | owner | APP-01 | 2026-12-01 |\n");
  execFileSync("git", ["init", "-q"], { cwd: root });
  const wf = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
  const ran = spawnSync(process.execPath, [wf, "signoffs", "--bypass", "The owner said yes"], { cwd: root, encoding: "utf8", env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, GH_REPO: "other/repo" } });
  const calls = readFileSync(log, "utf8").trim().split("\n");
  assert.ok(calls.includes("own pr edit"), `${ran.stdout}${ran.stderr}${calls.join("\n")}`);
  assert.ok(calls.every((call) => call.startsWith("own ")), calls.join("\n"));
});
