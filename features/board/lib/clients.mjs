// Who wrote a comment: a named client, from `board.clients`, a guest it does
// not name, or the team. A client's people are told by what monday gives and
// they cannot set, their user ID or email, never by their display name.

import { isObject } from "../../config/lib/config.mjs";

/** A client's label, which goes in the log and on the command line. */
const LABEL = /^[a-z][a-z0-9-]{0,30}$/;
/** Words that already name a side in `--from`. */
const TAKEN = ["client", "team"];
const isLabel = (name) => LABEL.test(name) && !TAKEN.includes(name);
const USER_ID = /^\d+$/;
const EMAIL = /^[^\s@|()]+@[^\s@|()]+$/;
const DOMAIN = /^@[^\s@|()]+\.[^\s@|()]+$/;

const plain = (value) => String(value).trim().toLowerCase();

/** The problems with `board.clients`. An entry is a person's, so a problem names its place, never the entry. */
export function clientProblems(clients) {
  if (!isObject(clients)) return ['board.clients is each client\'s label with its people, such as { "acme": ["12345678", "@acme.com"] }'];
  const problems = [];
  const seen = new Map();
  for (const [at, [name, people]] of Object.entries(clients).entries()) {
    // A label off its shape may be a person's email, put there the wrong way round, so it is named by its place.
    const label = isLabel(name) ? name : `label ${at} (counted from 0)`;
    if (!isLabel(name)) problems.push(`board.clients: ${label} is not 1 to 31 lowercase letters, digits, and hyphens, starting with a letter, and not ${TAKEN.join(" or ")}`);
    if (!Array.isArray(people) || !people.length) {
      problems.push(`board.clients.${label} is a list of people: monday user IDs, emails, or a whole domain such as @acme.com`);
      continue;
    }
    people.forEach((who, at) => {
      const entry = plain(who);
      if (typeof who !== "string" || ![USER_ID, EMAIL, DOMAIN].some((shape) => shape.test(entry))) problems.push(`board.clients.${label}: entry ${at} (counted from 0) is not a monday user ID in quotes, an email, or a domain such as @acme.com`);
      else if (seen.has(entry)) problems.push(`board.clients.${label}: entry ${at} (counted from 0) is in ${seen.get(entry)} too, so its comments would have two clients`);
      else seen.set(entry, label);
    });
  }
  return problems;
}

/** The clients' labels, those of the right shape. */
export const clientLabels = (config) => Object.keys(config.board.clients ?? {}).filter(isLabel);

/** Whether telling who wrote a comment needs its author's email: while `board.readFrom` or a client names one. */
export const needsEmails = (config) => config.board.readFrom.length > 0 || Object.values(config.board.clients).flat().some((who) => String(who).includes("@"));

/**
 * A lookup from a comment to its author's side: { client, listed }, the
 * client's label or null, and whether `board.readFrom` lists them. An ID
 * wins over an email, and an email over its domain.
 */
export function authorIn(config) {
  const by = new Map(Object.entries(config.board.clients).flatMap(([label, people]) => people.map((who) => [plain(who), label])));
  const team = new Set(config.board.readFrom.map(plain));
  return (comment) => {
    const email = typeof comment.creator?.email === "string" ? plain(comment.creator.email) : "";
    const domain = email.includes("@") ? email.slice(email.lastIndexOf("@")) : "";
    return { client: [String(comment.creator_id ?? ""), email, domain].map((who) => by.get(who)).find(Boolean) ?? null, listed: Boolean(email) && team.has(email) };
  };
}

/** Whether a From cell says it came by email, whoever wrote it there, so it is never shown to another client. */
export const isMailed = (from) => /\bemail\)$/.test(from);

/** Who a comment or an email is from, as the logs' From cell says it: "client (acme, monday)", "client (acme, email)", "client (monday)", or "team (monday)". */
export const fromCell = ({ from, client, channel = "monday" }) => (from === "team" ? `team (${channel})` : client ? `client (${client}, ${channel})` : `client (${channel})`);
