import assert from "node:assert/strict";
import { test } from "node:test";

import { merge } from "../../../lib/config/config.mjs";
import { DEFAULTS } from "../../../lib/config/defaults.mjs";
import { refOf } from "../lib/refs.mjs";

test("a ref is read from a branch with no ref group, a part or a pair of parts at a time, and never when buildOrder.ref is empty", () => {
  const config = merge(DEFAULTS, { buildOrder: { ref: "RUM-\\d+|\\d{9,12}" } });
  assert.equal(refOf({ branch: "tom/RUM-699-board-sync" }, config), "RUM-699");
  assert.equal(refOf({ branch: "sumneet/2929080561-home" }, config), "2929080561");
  assert.equal(refOf({ branch: "app/home-page" }, config), null);
  assert.equal(refOf({ title: "RUM-12: x", branch: "tom/RUM-699-y" }, config), "RUM-12");
  assert.equal(refOf({ title: "docs: x", branch: "tom/RUM-699-y" }, config), "RUM-699");
  assert.equal(refOf({ branch: "tom/RUM-699-y" }, merge(DEFAULTS, {})), null);
});
