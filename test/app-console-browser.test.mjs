// `wf app console` on a web app, against a real Chromium: a page's own
// errors, the ones nobody logged, are what an agent debugging a blank page
// most needs to see (#208).

import assert from "node:assert/strict";
import { test } from "node:test";

import { said, webApp } from "./fixtures/web-app.mjs";

// One of each: a logged error, a throw nobody catches, a rejection nobody
// handles, a rejection handled a moment later, and a missing image the network
// log reports. The title says when all of it has happened.
const PAGE = `<!doctype html><title>console</title><img src="/missing.png">
<script>
console.error("logged-on-purpose");
setTimeout(() => { throw new Error("thrown-and-uncaught"); });
Promise.reject(new Error("rejected-and-unhandled"));
const late = Promise.reject(new Error("handled-later"));
setTimeout(() => late.catch(() => {}), 50);
setTimeout(() => { document.title = "settled"; }, 200);
</script>`;

test("console on a web app shows uncaught errors and unhandled rejections, with what was logged", async (t) => {
  const app = await webApp(PAGE, "settled");
  t.after(app.close);
  const out = (await said(() => app.commands.console())).join("\n");
  assert.match(out, /logged-on-purpose/);
  assert.match(out, /missing\.png/);
  assert.match(out, /Uncaught Error: thrown-and-uncaught/);
  assert.match(out, /Uncaught \(in promise\) Error: rejected-and-unhandled/);
  assert.doesNotMatch(out, /handled-later/, "a rejection the page handled is taken back");
  // A network entry has no line, and none is made up for it.
  assert.doesNotMatch(out, /:undefined/);
});
