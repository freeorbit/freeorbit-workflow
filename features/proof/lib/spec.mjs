// The test-data spec a chunk's lines are judged by, for a caller that may not import testdata: { spec }, as the chunk trace
// takes it (trace.mjs), or {} for the plain rules.

import { hook } from "../../index.mjs";

/** testdata's specOf, while testdata is among `on`, the features that are on. `read` gives a file's text, or "". */
export const specFor = (config, on, read) => hook("testdata", "spec", on)?.specOf(config, read) ?? {};
