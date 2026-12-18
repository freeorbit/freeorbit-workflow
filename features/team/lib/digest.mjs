// A short digest of a question's words in the open questions log, which a page of questions left for later keeps for
// each question it was sent with: the inbox carries it in place of the words, and doc:check compares it with the log.

import { createHash } from "node:crypto";

/** Twelve hex of the words' SHA-256: enough to tell a reworded question, and no more of the words than that. */
export const laterDigest = (text) => createHash("sha256").update(String(text ?? "")).digest("hex").slice(0, 12);
