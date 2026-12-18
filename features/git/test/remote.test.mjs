import assert from "node:assert/strict";
import { test } from "node:test";

import { repoUrl } from "../lib/remote.mjs";

test("the repository address comes from Actions' variables in CI, else the origin remote", () => {
  const git = (remote) => () => remote;
  assert.equal(repoUrl(git(""), { GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "acme/field-app" }), "https://github.com/acme/field-app");
  assert.equal(repoUrl(git("https://github.com/acme/field-app.git\n"), {}), "https://github.com/acme/field-app");
  assert.equal(repoUrl(git("https://user:tok@github.com/acme/field-app\n"), {}), "https://github.com/acme/field-app", "a token in a remote URL never reaches a link");
  assert.equal(repoUrl(git(""), {}), null);
});
