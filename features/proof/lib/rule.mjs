// The one rule for how a project's acceptance lines are proven: by its test-data spec while testdata is on and an area has
// one, else plainly (plain.mjs). The gates, wf testdata, doc:check, the evidence page, and the board all ask here, so each
// says the same of one project. It imports nothing, so a caller that only asks loads nothing else.

/** Whether any area with a docs folder has a test-data spec. `read` gives a file's text, or "" for one that is not there. */
export const hasSpec = (config, read) => config.areas.some((area) => area.docs && Boolean(read(`${area.docs}/test-data/README.md`)));

/** Whether the plain rules hold: testdata is not among `on`, the features that are on, or no area has a spec. */
export const plainProof = (config, on, read) => !on.has("testdata") || !hasSpec(config, read);

/** Whether the client is shown the sentence written for each line a test proves: the board is on, and board.proof is steps. */
export const sentencesShown = (config, on) => config.board.proof === "steps" && on.has("board");

/**
 * Whether the chunk end's checksProven waits for those sentences, as testdata.chunkChecks says: the client is shown them,
 * and a test-data spec decides how lines are proven. Everywhere else tracks.sentences says what one still to write does.
 */
export const specHolds = (config, on, read) => sentencesShown(config, on) && !plainProof(config, on, read);
