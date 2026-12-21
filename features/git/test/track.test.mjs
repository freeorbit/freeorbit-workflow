import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { bodyToCheck, parseTrack, runTrackCheck, trackLine, trackProblem, withoutComments } from "../lib/track.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));
const HEAD = "| Chunk | Title | Who | Status |\n| --- | --- | --- | --- |\n";
const config = merge(DEFAULTS, { areas: [{ id: "uplink", prefix: "GM", name: "Uplink", docs: "docs/uplink" }] });
const texts = {
  [config.buildOrder.file]: `${HEAD}| CH-15 | Settings | developer | Not started |\n| CH-01-fe | Sign-in screens | developer:frontend | Not started |\n`,
  [config.buildOrder.done]: `${HEAD}| CH-12 | Sign-in | developer | Done |\n`,
};
const read = (file) => texts[file] ?? "";

test("the Track: line is read past the template's comment, and its forms are quick, an area, or chunks with a follow-up", () => {
  assert.equal(trackLine("Track: <!-- quick, or chunk CH-12 -->\n\n- APP-01: x"), "");
  assert.equal(trackLine("Intro.\ntrack:  chunk CH-12 \n"), "chunk CH-12");
  assert.equal(trackLine("No line here."), null);
  assert.deepEqual(parseTrack("quick"), { kind: "quick", ids: [], followUps: [] });
  assert.deepEqual(parseTrack("area GM"), { kind: "area", ids: ["GM"], followUps: [] });
  assert.deepEqual(parseTrack("chunk CH-12, CH-15"), { kind: "chunk", ids: ["CH-12", "CH-15"], followUps: [] });
  assert.deepEqual(parseTrack("chunk CH-12 (follow-up)"), { kind: "chunk", ids: ["CH-12"], followUps: ["CH-12"] });
  assert.deepEqual(parseTrack("chunk CH-12 (follow-up), CH-15"), { kind: "chunk", ids: ["CH-12", "CH-15"], followUps: ["CH-12"] }, "each chunk marked on its own");
  assert.match(parseTrack("chunk CH-12; rm -rf /").problem, /"CH-12\? rm -rf \?" is not a chunk's id/);
  assert.match(parseTrack("chunk CH-12,").problem, /has an empty part between its commas/);
  assert.match(parseTrack(`chunk CH-12${" ".repeat(300)}x`).problem, /longer than 200 characters/);
  assert.match(parseTrack("").problem, /names no track/);
  assert.match(parseTrack("whatever").problem, /"whatever" is not a track/);
});

test("a track holds when its area is in the config and its chunks are in the build order or done list, a follow-up's all done", () => {
  assert.equal(trackProblem(config, "Track: quick", read), null);
  assert.equal(trackProblem(config, "Track: area gm", read), null, "an area by its prefix, in any case");
  assert.equal(trackProblem(config, "Track: area uplink", read), null, "or by its id");
  assert.match(trackProblem(config, "Track: area DR", read), /"DR", which is no area's id or prefix/);
  assert.equal(trackProblem(config, "Track: chunk CH-12, CH-01-fe", read), null, "a closing pull request's chunk is in the done list; a lane is a row");
  assert.match(trackProblem(config, "Track: chunk CH-2", read), /names CH-2, which neither/);
  assert.equal(trackProblem(config, "Track: chunk CH-12 (follow-up)", read), null);
  assert.match(trackProblem(config, "Track: chunk CH-15 (follow-up)", read), /marks CH-15 a follow-up, but it is not in/);
  assert.equal(trackProblem(config, "Track: chunk CH-12 (follow-up), CH-15", read), null, "a follow-up beside an open chunk");
  assert.match(trackProblem(config, "Track: <!-- quick; chunk CH-12 -->", read), /names no track/);
  assert.match(trackProblem(config, "- APP-01: no track", read), /no Track: line/);
});

test("the body to check comes from --body-file, a pull request's event, where a bot is not asked, or the branch's pull request", () => {
  const files = {
    "body.md": "Track: quick",
    "/event.json": JSON.stringify({ pull_request: { body: "Track: chunk CH-12", user: { login: "ana", type: "User" } } }),
    "/bot.json": JSON.stringify({ pull_request: { body: "Bumps x", user: { login: "dependabot[bot]", type: "Bot" } } }),
  };
  const io = { readFile: (file) => files[file], gh: () => ({ status: 0, stdout: JSON.stringify({ body: "Track: area GM" }) }) };
  assert.deepEqual(bodyToCheck(["--body-file", "body.md"], {}, io), { body: "Track: quick" });
  assert.deepEqual(bodyToCheck([], { GITHUB_EVENT_PATH: "/event.json", GITHUB_EVENT_NAME: "pull_request" }, io), { body: "Track: chunk CH-12" });
  assert.match(bodyToCheck([], { GITHUB_EVENT_PATH: "/bot.json", GITHUB_EVENT_NAME: "pull_request" }, io).none, /dependabot\[bot\]/);
  assert.match(bodyToCheck([], { GITHUB_EVENT_PATH: "/event.json", GITHUB_EVENT_NAME: "push" }, io).none, /a push run, not a pull request/);
  assert.deepEqual(bodyToCheck([], {}, io), { body: "Track: area GM" });
  assert.match(bodyToCheck([], {}, { gh: () => ({ status: 1 }) }).none, /no pull request for this branch/);
  assert.match(bodyToCheck([], {}, { gh: () => ({ error: new Error("ENOENT") }) }).none, /no gh/);
});

test("wf github track passes a body with its track, fails one without, skips what is no pull request, and says its usage", () => {
  const run = (args, body, env = {}) => {
    const out = [];
    const code = runTrackCheck(config, args, env, { readFile: () => body, read, gh: () => ({ status: 1 }) }, (line) => out.push(line));
    return { code, out };
  };
  assert.deepEqual(run(["--body-file", "b.md"], "Track: chunk CH-12\n"), { code: 0, out: ["OK   Track: chunk CH-12"] });
  const failed = run(["--body-file", "b.md"], "Track: <!-- quick -->\n");
  assert.equal(failed.code, 1);
  assert.match(failed.out[0], /^FAIL the pull request's track: its Track: line: it names no track/);
  assert.equal(run([], "").code, 0, "no pull request for this branch is nothing to check");
  assert.equal(run(["--body"], "").code, 2);
});

test("what is printed of a body carries no workflow command, escape, or line break, and a long body costs little", () => {
  for (const words of ["area ##[error]Release blocked", "area ::add-mask::x", "chunk \u001b[2J", "nonsense ::error::x"]) {
    const problem = trackProblem(config, `Track: ${words}`, read);
    assert.doesNotMatch(problem, /##\[|::|\u001b/, words);
  }
  // Growth, not wall time, which a slow runner stretches: each size read 300 times, so even the small one takes a
  // millisecond or more, and the best of five such runs, so one pause does not count. Linear is eight times at eight times the
  // length; a regular expression tried again at each place would be sixty-four.
  const best = (body) => Math.min(...Array.from({ length: 5 }, () => {
    const started = performance.now();
    for (let i = 0; i < 300; i++) trackProblem(config, body, read);
    return performance.now() - started;
  }));
  const growth = (bodyOf) => best(bodyOf(8)) / best(bodyOf(1));
  // Up to GitHub's 65,536 characters: spaces in a Track: line, and comments opened and never closed.
  const spaces = growth((n) => `Track: chunk a${" ".repeat(n * 8000)}b`);
  assert.ok(spaces < 24, `spaces in a Track: line cost in step with their length, ${spaces.toFixed(1)} times at eight times as many`);
  const comments = growth((n) => `${"<!--".repeat(n * 2000)}\nTrack: quick`);
  assert.ok(comments < 24, `opened comments cost in step with their number, ${comments.toFixed(1)} times at eight times as many`);
});

test("wf github track reads the body file and the project's own build order, from the command line", () => {
  const root = mkdtempSync(join(tmpdir(), "wf-track-cli-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ project: "P" }));
  mkdirSync(join(root, dirname(config.buildOrder.done)), { recursive: true });
  writeFileSync(join(root, config.buildOrder.done), texts[config.buildOrder.done]);
  writeFileSync(join(root, "body.md"), "Track: chunk CH-12 (follow-up)\n");
  writeFileSync(join(root, "bad.md"), "Track: chunk CH-99\n");
  const env = { ...process.env, GITHUB_EVENT_PATH: "" };
  const wf = (...args) => spawnSync(process.execPath, [WF, "github", "track", ...args], { cwd: root, env, encoding: "utf8" });
  const passed = wf("--body-file", "body.md");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.equal(passed.stdout, "OK   Track: chunk CH-12 (follow-up)\n");
  const failed = wf("--body-file", "bad.md");
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /names CH-99, which neither/);
});

test("a body's comments go from each <!-- to the first --> after it, and one never closed stays with what follows it", () => {
  for (const [text, left] of [
    ["a<!-- b -->c", "ac"],
    ["a<!-- b --><!-- c -->d", "ad"],
    ["a<!-->b-->c", "ac"],
    ["a<!-- b <!-- c -->d-->e", "ad-->e"],
    ["a<!-- never closed\nTrack: quick", "a<!-- never closed\nTrack: quick"],
    ["a<!-- b -->c<!-- open", "ac<!-- open"],
  ]) assert.equal(withoutComments(text), left, text);
  assert.equal(trackLine("<!-- Track: area GM -->\nTrack: quick"), "quick", "a Track: line inside a comment is not the track");
});
