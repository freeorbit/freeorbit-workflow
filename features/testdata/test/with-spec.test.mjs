import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { lf } from "../../config/lib/config.mjs";
import { PROJECTS, saidIn } from "./specproject.mjs";

const WF = fileURLToPath(new URL("../../../bin/wf.mjs", import.meta.url));

// Each fixture is what v2.43.0 said, before features/proof, but for what v2.45.0 changed: the sentences asked for with no
// board, the day a proof was written later, and the command that writes one. So a project whose test data has a spec is judged by it alone, so
// neither a sign-off with no row in its proof table nor a shell test counts there, as they do by the plain rules.
for (const name of Object.keys(PROJECTS)) {
  test(`with a test-data spec, the trace, the chunk end, the proof file, the evidence, and doc:check are as recorded: ${name}`, () => {
    assert.equal(saidIn(WF, name), lf(readFileSync(new URL(`fixtures/with-spec-${name}.txt`, import.meta.url), "utf8")));
  });
}
