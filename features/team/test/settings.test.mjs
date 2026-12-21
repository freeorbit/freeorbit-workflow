// Each person's own settings on a team server: kept for them, one file each, put in every page and inbox they open,
// from any browser, and never another person's.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { runAsk } from "../../ask/lib/command.mjs";
import { memberSettings, teamServe } from "../lib/server.mjs";

process.env.WF_ASK_NO_SERVER = "1";
process.env.WF_STATE_DIR = mkdtempSync(join(tmpdir(), "wf-settings-state-"));
const ADMIN = "d".repeat(40);

const freePort = () => new Promise((done) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
function call(port, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const req = httpRequest({ host: "127.0.0.1", port, path, method, headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => done({ status: res.statusCode, text, headers: res.headers, json: () => JSON.parse(text) }));
    });
    req.on("error", fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const keptIn = (html) => JSON.parse(html.match(/<script type="application\/json" id="wf-settings">([\s\S]*?)<\/script>/)[1]);

test("memberSettings keeps each person's settings in a file of their own, and nothing for a caller with no name", () => {
  const folder = join(mkdtempSync(join(tmpdir(), "wf-member-settings-")), "settings");
  const mine = memberSettings(folder);
  assert.deepEqual(mine.read("ana"), {});
  mine.write("ana", { "wf-ask:own": { off: ["hints"] } });
  assert.deepEqual(memberSettings(folder).read("ana"), { "wf-ask:own": { off: ["hints"] } }, "kept on disk, read again by a new server");
  assert.deepEqual(mine.read("bo"), {});
  assert.deepEqual(mine.read(undefined), {});
  assert.deepEqual(mine.read("../ana"), {}, "a name that is no member's reads nothing");
  mine.write("../x", { "wf-ask:own": { off: [] } });
  assert.equal(existsSync(join(folder, "..", "x.json")), false);
  // Two names that differ by case keep files of their own.
  mine.write("Ana", { "wf-ask:own": { off: ["keys"] } });
  assert.deepEqual(memberSettings(folder).read("ana"), { "wf-ask:own": { off: ["hints"] } });
});

test("a person's settings saved from one browser are in every page and inbox they open, and not in another person's", async (t) => {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const dir = mkdtempSync(join(tmpdir(), "wf-settings-srv-"));
  const s = await teamServe({ dir, origin, port, host: "127.0.0.1", adminToken: ADMIN, secureCookie: false, log: () => {} });
  t.after(() => s.close());
  const headers = (extra) => ({ Host: `127.0.0.1:${port}`, Origin: origin, ...extra });
  const enroll = async (what) => {
    const { link } = (await call(port, "/__team/invite", { method: "POST", headers: headers({ Authorization: `Bearer ${ADMIN}` }), body: what })).json();
    const res = await call(port, "/__team/join", { method: "POST", headers: headers(), body: { code: link.split("#")[1], password: "correct horse battery" } });
    return { cookie: res.headers["set-cookie"][0].split(";")[0], token: res.json().token };
  };
  const ana = await enroll({ name: "ana", role: "designer", projects: ["atlas"] });
  const bo = await enroll({ name: "bo", role: "developer", projects: ["atlas"] });
  const root = mkdtempSync(join(tmpdir(), "wf-settings-proj-"));
  mkdirSync(join(root, ".workflow"));
  writeFileSync(join(root, ".workflow/config.json"), JSON.stringify({ teamServer: { url: origin, project: "atlas", tokenEnv: "WF_TEAM_SETTINGS_TEST" } }));
  writeFileSync(join(root, "package.json"), "{}");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const cwd = process.cwd();
  process.chdir(root);
  process.env.WF_TEAM_SETTINGS_TEST = bo.token;
  t.after(() => { process.chdir(cwd); delete process.env.WF_TEAM_SETTINGS_TEST; });
  writeFileSync(join(root, "p.json"), JSON.stringify({ id: "pick", title: "Pick", questions: [{ id: "q", text: "Which?", type: "text" }] }));
  assert.equal(await runAsk(["page", "p.json"], () => {}), 0);

  // Ana saves her settings from the page, with its token, as her browser does.
  const page = await call(port, "/atlas/ask/pick/", { headers: headers({ Cookie: ana.cookie }) });
  const token = page.text.match(/name="wf-token" content="([^"]+)"/)[1];
  const own = { "wf-ask:own": { off: ["hints", "presence"] }, "wf-ask:look": { mode: "dark" } };
  assert.equal((await call(port, "/__hub/settings", { method: "POST", headers: headers({ Cookie: ana.cookie, "X-WF-Token": token }), body: { key: "atlas", id: "pick", settings: own } })).status, 200);
  // Any page and her inbox, from any browser, start from them; Bo's do not.
  assert.deepEqual(keptIn((await call(port, "/atlas/ask/pick/", { headers: headers({ Cookie: ana.cookie }) })).text).settings, own);
  assert.deepEqual(keptIn((await call(port, "/", { headers: headers({ Cookie: ana.cookie }) })).text).settings, own);
  assert.deepEqual(keptIn((await call(port, "/atlas/ask/pick/", { headers: headers({ Cookie: bo.cookie }) })).text).settings, {});
  const files = readdirSync(join(dir, "team", "settings"));
  assert.equal(files.length, 1);
  assert.match(files[0], /^ana-[0-9a-f]{8}\.json$/, "named in lower case with a digest of the exact name");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "team", "settings", files[0]), "utf8")), own);
  // More than the limit in all is refused, so nothing kept can vanish at the next start.
  const big = { "wf-ask:inbox": { x: "y".repeat(15 * 1024) } };
  assert.equal((await call(port, "/__hub/settings", { method: "POST", headers: headers({ Cookie: ana.cookie, "X-WF-Token": token }), body: { key: "atlas", id: "pick", settings: big } })).status, 200);
  const more = { "wf-ask:look": { x: "z".repeat(8 * 1024) } };
  const over = await call(port, "/__hub/settings", { method: "POST", headers: headers({ Cookie: ana.cookie, "X-WF-Token": token }), body: { key: "atlas", id: "pick", settings: more } });
  assert.equal(over.status, 422);
  assert.match(over.json().error, /at most 16 KB in all/);
  // The limit is in bytes, as the file is read back: text of two bytes a letter counts twice.
  const wide = { "wf-ask:look": { x: "é".repeat(8400) } };
  assert.equal((await call(port, "/__hub/settings", { method: "POST", headers: headers({ Cookie: ana.cookie, "X-WF-Token": token }), body: { key: "atlas", id: "pick", settings: wide } })).status, 422);
  // A save is a write, held to the person's limit.
  let limited = 0;
  for (let i = 0; i < 130 && !limited; i++) if ((await call(port, "/__hub/settings", { method: "POST", headers: headers({ Cookie: bo.cookie, "X-WF-Token": token }), body: { key: "atlas", id: "pick", settings: { "wf-ask:notify": i % 2 === 0 } } })).status === 429) limited = i;
  assert.ok(limited > 0 && limited <= 121, `the limit holds (${limited})`);
  assert.ok(keptIn(page.text).keys.includes("wf-ask:own"));
});
