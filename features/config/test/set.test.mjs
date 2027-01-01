// wf config set and unset, run in a scratch project as a person would.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { KIT, scratchProject as scratch } from "../../../test/fixtures/kit.mjs";

const AREA = { id: "app", prefix: "APP", docs: "docs/app" };
const config = (root) => JSON.parse(readFileSync(join(root, ".workflow/config.json"), "utf8"));

test("set is a dry run with the diff, and --write writes it and syncs", () => {
  const { root, wf } = scratch();
  const dry = wf("config", "set", "docs.blockWords", "50");
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^docs\.blockWords: 60 to 50$/m);
  assert.match(dry.stdout, /^\+ .*"blockWords":50/m);
  assert.match(dry.stdout, /A dry run; --write applies it/);
  assert.equal(config(root).docs, undefined);
  const wrote = wf("config", "set", "docs.blockWords", "50", "--write");
  assert.equal(wrote.status, 0, wrote.stdout + wrote.stderr);
  assert.equal(config(root).docs.blockWords, 50);
  assert.match(wrote.stdout, /are in step/);
  assert.ok(existsSync(join(root, "docs/workflow/overview.md")), "the docs are synced");
  assert.ok(existsSync(join(root, ".opencode/agents")), "and the agent files");
  assert.equal(wf("config", "docs.blockWords").stdout, "50\n");
  // Asked again, it writes nothing and syncs, so a run a sync stopped can be finished.
  assert.match(wf("config", "set", "docs.blockWords", "50", "--write").stdout, /already so\nNothing to change in the config; .* synced to it anyway/);
  const back = wf("config", "unset", "docs.blockWords", "--write");
  assert.match(back.stdout, /^docs\.blockWords: 50 to 60, the default, so it is left out of the file$/m);
  assert.equal(config(root).docs, undefined);
});

test("a refused call exits 1 with every problem and nothing written; a bad call exits 2 with how to call it", () => {
  const { root, wf } = scratch();
  const refused = wf("config", "set", "review.gates.pr", "lite", "scopes", "app", "nope", "1", "--write");
  assert.equal(refused.status, 1);
  assert.deepEqual(refused.stdout.split("\n").filter((line) => line.startsWith("FAIL")).length, 3, refused.stdout);
  assert.match(refused.stdout, /Nothing written\. npx wf config lists the settings\./);
  assert.equal(config(root).review, undefined);
  for (const call of [["set"], ["set", "project"], ["unset"], ["set", "project", "--write"], ["set", "scopes", "-", "areas", "-"]]) {
    const bad = wf("config", ...call);
    assert.equal(bad.status, 2, call.join(" "));
    assert.match(bad.stdout, /^Usage: wf config set <key> <value>/);
  }
});

test("a config the kit refuses to load is mended, and synced once it loads", () => {
  const { root, wf } = scratch({ project: "P", tema: "solo", screens: { sample: 900 } });
  assert.equal(wf("config").status, 1);
  const first = wf("config", "unset", "tema", "--write");
  assert.equal(first.status, 1, "it still does not load");
  assert.match(first.stdout, /Still wrong, from before: screens\.sample/);
  assert.match(first.stdout, /still does not load, so nothing was synced: .*screens\.sample/);
  assert.deepEqual(config(root), { project: "P", screens: { sample: 900 } });
  const second = wf("config", "set", "screens.sample", "30", "--write");
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.equal(wf("config").status, 0);
});

test("a long value is read from stdin", () => {
  const { root } = scratch();
  const steps = [{ name: "docs", command: "npx --no wf doc:check" }];
  const run = spawnSync(process.execPath, [join(KIT, "bin/wf.mjs"), "config", "set", "check.steps", "-", "--write"], { cwd: root, encoding: "utf8", input: `\uFEFF${JSON.stringify(steps, null, 2)}\r\n` });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.deepEqual(config(root).check.steps, steps);
});

test("a feature turned on later is offered the files wf init would have made, and --starters makes them", () => {
  const { root, wf } = scratch({ project: "P", areas: [AREA], features: { review: "off", design: "off", e2e: "off" } });
  const offered = wf("config", "set", "features.review", "on", "features.design", "on", "--write");
  assert.equal(offered.status, 0, offered.stdout + offered.stderr);
  const files = ["docs/app/design/screens.md", "docs/app/threat-model.md", "docs/app/hot-paths.md"];
  for (const file of files) {
    assert.ok(offered.stdout.includes(file), `${file} in\n${offered.stdout}`);
    assert.ok(!existsSync(join(root, file)), "only offered");
  }
  assert.doesNotMatch(offered.stdout, /user-stories\.md/, "nothing the area was already without");
  assert.match(offered.stdout, /npx wf config set features\.review on features\.design on --starters --write/);
  // The command it gives, run as it is, though the features are on by now.
  mkdirSync(join(root, "docs/app"), { recursive: true });
  writeFileSync(join(root, "docs/app/hot-paths.md"), "# Mine\n");
  const made = wf("config", "set", "features.review", "on", "features.design", "on", "--starters", "--write");
  assert.equal(made.status, 0, made.stdout + made.stderr);
  for (const file of files) assert.ok(existsSync(join(root, file)), file);
  assert.equal(readFileSync(join(root, "docs/app/hot-paths.md"), "utf8"), "# Mine\n", "a file that is there is never touched");
  assert.deepEqual(config(root).review, { threatModel: "docs/app/threat-model.md", hotPaths: "docs/app/hot-paths.md" });
  assert.match(made.stdout, /Give each new doc a row in docs\/README\.md/);
});

test("an area added later is offered its stories, flows, and notes; one that was there is not", () => {
  const { root, wf } = scratch({ project: "P", areas: [AREA] });
  const areas = JSON.stringify([AREA, { id: "admin", prefix: "ADM", docs: "docs/admin" }]);
  const dry = wf("config", "set", "areas", areas, "--starters");
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /Would make .*docs\/admin\/user-stories\.md/);
  assert.doesNotMatch(dry.stdout, /Would make .*docs\/app\//);
  const made = wf("config", "set", "areas", areas, "--starters", "--write");
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.ok(existsSync(join(root, "docs/admin/user-stories.md")) && existsSync(join(root, "docs/log/build-order/admin.md")));
  assert.match(made.stdout, /the new area one in the Areas table of docs\/log\/build-order\.md/);
  assert.deepEqual(config(root).stories.files, ["docs/app/user-stories.md", "docs/plugins/*/user-stories.md", "docs/admin/user-stories.md"], "so its stories are read");
});

test("an area whose folder or prefix changes is no new area: what to move is said, and no blank copy is offered", () => {
  const { root, wf } = scratch({ project: "P", areas: [AREA] });
  mkdirSync(join(root, "docs/app"), { recursive: true });
  const dry = wf("config", "set", "areas", JSON.stringify([{ id: "app", prefix: "WEB", docs: "docs/web" }]));
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /By hand after: docs\/app is where it was, and the config now names docs\/web/);
  assert.match(dry.stdout, /By hand after: Area app's prefix is now WEB: .* still start with APP/);
  assert.match(dry.stdout, /By hand after: stories\.files does not name docs\/web\/user-stories\.md/);
  assert.doesNotMatch(dry.stdout, /wf init would have/);
});

test("a starter that cannot be made stops the call before anything is written, dry run and write alike", () => {
  const { root, wf } = scratch({ project: "P", areas: [AREA], features: { review: "off", e2e: "off" }, review: { threatModel: "../x.md" } });
  for (const flags of [["--starters"], ["--starters", "--write"]]) {
    const refused = wf("config", "set", "features.review", "on", ...flags);
    assert.equal(refused.status, 1, flags.join(" "));
    assert.match(refused.stdout, /FAIL \.\.\/x\.md is not a path inside the project/);
    assert.equal(config(root).features.review, "off");
  }
  const blocked = scratch({ project: "P", areas: [AREA], features: { review: "off", e2e: "off" } });
  writeFileSync(join(blocked.root, "docs"), "a file\n");
  const run = blocked.wf("config", "set", "features.review", "on", "--starters", "--write");
  assert.equal(run.status, 1);
  assert.match(run.stdout, /FAIL docs\/app\/threat-model\.md cannot be made: a file stands where its folder goes/);
  assert.equal(config(blocked.root).features.review, "off");
});

test("the command offered after an unset turns a feature back on makes the files too", () => {
  const { root, wf } = scratch({ project: "P", areas: [AREA], features: { review: "off", e2e: "off" } });
  const run = wf("config", "unset", "features.review", "--write");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const [, command] = /made: npx wf (.+)$/m.exec(run.stdout);
  assert.equal(command, "config unset features.review --starters --write");
  const made = wf(...command.split(" "));
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.match(made.stdout, /^features\.review: not set in the file$/m);
  assert.ok(existsSync(join(root, "docs/app/threat-model.md")));
});

test("what no sync can do is said: the ruleset, the labels, a file whose setting moved, and OpenCode's old files", () => {
  const { root, wf } = scratch({ project: "P", github: { public: true } });
  mkdirSync(join(root, "docs/log"), { recursive: true });
  writeFileSync(join(root, "docs/log/feedback.md"), "# Feedback\n");
  assert.equal(wf("ai:sync").status, 0);
  const dry = wf("config", "set", "github.adminBypass", "true", "github.labels", '[{ "name": "later", "color": "cccccc" }]', "logs.feedback", "feedback.md", "ai.tools", '["claude"]');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  for (const part of [/By hand after: .*wf github ruleset/, /By hand after: .*wf github labels/, /docs\/log\/feedback\.md is where it was, and the config now names feedback\.md/, /delete \.opencode\//]) assert.match(dry.stdout, part);
  assert.match(wf("config", "set", "docs.synced", "[]", "team", "team", "people", '[{ "name": "Ana", "roles": ["owner", "designer", "developer", "reviewer"] }]').stdout, /By hand after: .*wf roles --write/);
  assert.doesNotMatch(wf("config", "set", "docs.blockWords", "50").stdout, /By hand/, "nothing is said where nothing is left");
});

test("a sync that fails is said, the others still run, and the exit is 1", () => {
  const { root, wf } = scratch();
  assert.equal(wf("docs", "sync").status, 0);
  // A part the kit's doc has no place for stops the docs sync.
  const doc = join(root, "docs/workflow/overview.md");
  writeFileSync(doc, `${readFileSync(doc, "utf8")}\n<!-- wf:local nowhere -->\nMine.\n<!-- /wf:local nowhere -->\n`);
  const run = wf("config", "set", "docs.blockWords", "50", "--write");
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /wf docs sync: .*nowhere/);
  assert.ok(existsSync(join(root, ".opencode/agents")), "the agent files are synced");
  assert.equal(config(root).docs.blockWords, 50);
});

test("the dry run names each file that turning a feature off deletes", () => {
  const { wf } = scratch();
  assert.equal(wf("docs", "sync").status, 0);
  const { stdout } = wf("config", "set", "features.release", "off");
  assert.match(stdout, /Would delete docs\/workflow\/releasing\.md, since release is off/);
  assert.match(wf("config", "set", "features.release", "off", "--write").stdout, /releasing\.md: removed, since release is off/);
});
