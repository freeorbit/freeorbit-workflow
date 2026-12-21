// A team member's password: how long it may be, and its scrypt hash, kept
// with a salt and the cost it was made at, so the cost can be raised later.

import { randomBytes, scrypt } from "node:crypto";

/** How long a password is, at least and at most. */
export const PASSWORD_LENGTH = [12, 200];
// scrypt's cost, at OWASP's guidance (N=2^14, r=8, p=5, as strong as N=2^17, p=1) with 16 MiB a try, so a small
// container holds several at once. Kept with each hash, so it can be raised later.
export const SCRYPT = { N: 16384, r: 8, p: 5 };

/** A new salt for a password, as hex. */
export const newSalt = () => randomBytes(16).toString("hex");

/** A password's scrypt hash with `salt` (hex), at `cost`, as hex. */
export const scrypted = (password, salt, cost = SCRYPT) => new Promise((done, fail) => scrypt(String(password), Buffer.from(salt, "hex"), 64, { ...cost, maxmem: 128 * cost.N * cost.r * 2 }, (err, key) => (err ? fail(err) : done(key.toString("hex")))));

/**
 * A password's stored cost: its own, or the first version's for one kept
 * before its cost was. With none, for a name with no password, today's
 * cost, so a name that is not there takes a member's time.
 */
export const costOf = (stored) => (stored ? { N: stored.N ?? 16384, r: stored.r ?? 8, p: stored.p ?? 1 } : { ...SCRYPT });

/** What is wrong with a password chosen, or "". */
export const passwordProblem = (password) => {
  const [least, most] = PASSWORD_LENGTH;
  return typeof password !== "string" || password.length < least || password.length > most ? `a password is at least ${least} characters, and at most ${most}` : "";
};
