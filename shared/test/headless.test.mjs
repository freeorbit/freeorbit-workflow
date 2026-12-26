import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { openChromium } from "../browser/headless.mjs";
import { browserFor } from "../platform.mjs";
import { alive, sleep } from "../process.mjs";

const scratch = () => mkdtempSync(join(tmpdir(), "wf-headless-"));
const POSIX_ONLY = { skip: process.platform === "win32" && "the stand-in browser is a sh script, and Windows has no signal to ignore" };

/** How long a failed start took, and the message it failed with. */
async function failedStart(root, program) {
  const began = performance.now();
  const error = await openChromium(root, program).then(() => assert.fail("the browser started"), (err) => err);
  return { ms: performance.now() - began, message: error.message };
}

/**
 * A stand-in for Chrome that says its debugging port is 1, which fetch refuses, so the start fails as soon as it
 * listens and openChromium has a running browser to close. `node` is code it runs first, which can set another `port`,
 * and `sh` how its script starts it.
 */
function standIn(t, { node = "", sh = 'exec "$@"' } = {}) {
  const root = scratch();
  const [script, program, pidFile] = ["browser.mjs", "browser", "pid"].map((name) => join(root, name));
  writeFileSync(script, `import { renameSync, writeFileSync } from "node:fs";
    let port = 1;
    ${node}
    writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
    const profile = process.argv.find((arg) => arg.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
    writeFileSync(profile + "/port", port + "\\n");
    renameSync(profile + "/port", profile + "/DevToolsActivePort");
    setInterval(() => {}, 1000);`);
  writeFileSync(program, `#!/bin/sh\nset -- "${process.execPath}" "${script}" "$@"\n${sh}\n`);
  chmodSync(program, 0o755);
  const pid = () => (existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : null);
  t.after(() => {
    if (pid() && alive(pid())) process.kill(pid(), "SIGKILL");
  });
  return { root, program, pid };
}

test("a browser that stops as it starts fails at once, with its exit code and what it printed, and leaves no profile", async () => {
  const root = scratch();
  // Node itself, which refuses Chrome's flags and exits with 9, on Windows too.
  const { ms, message } = await failedStart(root, process.execPath);
  assert.match(message, /stopped before its debugging port opened: exit code 9\. It printed:\n.*bad option: --/);
  assert.ok(ms < 15_000, `it took ${Math.round(ms)} ms, not the 30 seconds a slow start is given`);
  assert.deepEqual(readdirSync(join(root, ".cache")), []);
});

test("a failed start says why, also when its profile cannot be removed", { skip: POSIX_ONLY.skip || (process.getuid() === 0 && "root may remove anything") }, async (t) => {
  const { root, program } = standIn(t, { sh: 'for arg; do case "$arg" in --user-data-dir=*) dir="${arg#*=}/kept";; esac; done; mkdir "$dir"; touch "$dir/file"; chmod 500 "$dir"; exit 3' });
  assert.match((await failedStart(root, program)).message, /stopped before its debugging port opened: exit code 3$/);
  const [profile] = readdirSync(join(root, ".cache"));
  assert.ok(profile, "the profile could not be removed");
  chmodSync(join(root, ".cache", profile, "kept"), 0o700);
});

test("a browser that is not there fails with no wait for an exit that never comes", async () => {
  const { ms, message } = await failedStart(scratch(), "no-such-browser-wf");
  assert.match(message, /^no-such-browser-wf did not start: /);
  assert.ok(ms < 2500, `it took ${Math.round(ms)} ms`);
});

test("a browser a signal stopped is named with the signal", POSIX_ONLY, async (t) => {
  const { root, program } = standIn(t, { sh: "kill -KILL $$" });
  assert.match((await failedStart(root, program)).message, /stopped before its debugging port opened: SIGKILL$/);
});

test("a launcher that hands over to the browser and exits with 0 is waited for", POSIX_ONLY, async (t) => {
  const { root, program, pid } = standIn(t, { node: "await new Promise((r) => setTimeout(r, 500));", sh: '"$@" &' });
  const { message } = await failedStart(root, program);
  assert.match(message, /debugging port did not answer/);
  assert.ok(pid(), "the browser it started was reached");
});

test("a browser a launcher handed over to is closed with the rest", POSIX_ONLY, async (t) => {
  const root = scratch();
  const [program, pidFile] = [join(root, "launcher"), join(root, "pid")];
  writeFileSync(program, `#!/bin/sh\n"${browserFor({ design: { browser: "" } })}" "$@" &\necho $! > "${pidFile}"\n`);
  chmodSync(program, 0o755);
  const browser = await openChromium(root, program);
  const pid = Number(readFileSync(pidFile, "utf8"));
  t.after(() => {
    if (alive(pid)) process.kill(pid, "SIGKILL");
  });
  assert.equal(await browser.evaluate("1 + 1"), 2);
  await browser.close();
  // Its socket closes a moment before its process is gone.
  for (let i = 0; i < 50 && alive(pid); i++) await sleep(100);
  assert.equal(alive(pid), false);
});

test("a browser whose port opens and never answers fails after 5 seconds, by name", POSIX_ONLY, async (t) => {
  const { root, program } = standIn(t, {
    node: `const server = (await import("node:net")).createServer(() => {});
      await new Promise((r) => server.listen(0, "127.0.0.1", r));
      port = server.address().port;`,
  });
  const { ms, message } = await failedStart(root, program);
  assert.ok(message.startsWith(`${program}'s debugging port did not answer (`), message);
  assert.ok(ms < 15_000, `it took ${Math.round(ms)} ms`);
});

test("a browser that ignores the request to stop is killed", POSIX_ONLY, async (t) => {
  const { root, program, pid } = standIn(t, { node: 'process.on("SIGTERM", () => {});' });
  await failedStart(root, program);
  assert.ok(pid(), "it ran");
  assert.equal(alive(pid()), false);
});

test("a browser that stops when asked leaves no timer that keeps the process alive", POSIX_ONLY, async (t) => {
  const { root, program, pid } = standIn(t);
  const timers = () => process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;
  const before = timers();
  await failedStart(root, program);
  assert.equal(alive(pid()), false);
  assert.equal(timers(), before);
});
