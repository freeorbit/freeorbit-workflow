// Publishing a page to the team server: a member's kit sends the page's spec
// and its pictures, and the server keeps them in the project's folder, from
// which it draws the page itself (server.mjs). The design is
// docs/features/team-server.md.
//
//   ask/<id>/spec.json     the page, checked as the kit makes one
//   ask/<id>/team.json     the project's roles and people, for Later
//   ask/<id>/chunks.json   the build order's chunks not done, for Later's Ask again
//   ask/<id>/origin.json   who published it, and its pull request
//   ask/<id>/p/<n>.<ext>   its pictures
//
// A page published again as it was keeps what it said between builds; one
// with other questions drops it (DROPPED_ON_CHANGE), and starts from the
// shared answers it still asks (carried in collab.mjs) and the agent's
// replies under the questions it still asks (keptReplies in ../ask/live.mjs).

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { keptReplies, writeReplies } from "../../ask/lib/life/live.mjs";
import { answersPath, askDir, DROPPED_ON_CHANGE } from "../../ask/lib/life/store.mjs";
import { writeWhole } from "../../../shared/files.mjs";
import { specProblem } from "./check.mjs";
import { originProblem } from "./origin.mjs";

/** Where a page's questions left for later stand in the asker's log, beside the page: brought in, or resolved. */
export const LATER_STATE = "later-state.json";
export const LATER_STATES = ["pulled", "resolved"];

/** The most a page's pictures weigh together, in bytes. */
export const PICTURES = 24 * 1024 * 1024;
const PICTURE = /^p\/\d{1,3}\.(png|jpe?g|gif|webp|svg)$/;

const readJson = (file) => {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  } catch {
    return null;
  }
};

/**
 * Keep a page a member's kit published: its spec, checked as the kit makes
 * one, and its pictures. The server draws the page itself from the kit's own
 * code, so a page holds no script but the kit's, whoever published it.
 * `project` is `{ key, view, kinds }`, `who` the member, `before` the spec
 * the page had, and `collab` the pages' shared state. Gives `{ hash }`, or
 * `{ status, error }` and writes nothing.
 */
export function publishPage(project, id, body, { who, before, collab }) {
  const spec = body?.spec;
  const problem = specProblem(spec, id);
  if (problem) return { status: 422, error: `${problem}; build it with this kit's npx wf ask page` };
  if (body.origin != null && originProblem(body.origin)) return { status: 422, error: originProblem(body.origin) };
  const roles = (Array.isArray(body.team) ? body.team : []).filter((t) => t && typeof t.role === "string" && Array.isArray(t.names)).slice(0, 50).map((t) => ({ role: t.role.slice(0, 40), names: t.names.map(String).slice(0, 20) }));
  const pictures = body.pictures && typeof body.pictures === "object" ? body.pictures : {};
  let size = 0;
  for (const [name, data] of Object.entries(pictures)) {
    if (!PICTURE.test(name) || typeof data !== "string") return { status: 422, error: `${name} is not a page's picture, such as p/1.png` };
    size += data.length * 0.75;
  }
  if (size > PICTURES) return { status: 413, error: "a page's pictures are at most 24 MB" };
  const dir = askDir(project.view, id);
  // Written beside, then put in place, so a page is never half there.
  const next = `${dir}.${process.pid}.new`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(join(next, "p"), { recursive: true, mode: 0o700 });
  for (const [name, data] of Object.entries(pictures)) writeFileSync(join(next, name), Buffer.from(data, "base64"), { mode: 0o600 });
  writeWhole(join(next, "spec.json"), `${JSON.stringify(spec, null, 2)}\n`);
  writeWhole(join(next, "team.json"), `${JSON.stringify(roles)}\n`);
  // The chunks "Ask again" offers, as the kit read them from its build order: ids and titles only.
  const chunks = (Array.isArray(body.chunks) ? body.chunks : []).filter((k) => k && /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/.test(String(k.id))).slice(0, 100).map((k) => ({ id: String(k.id), title: String(k.title ?? "").slice(0, 120) }));
  writeWhole(join(next, "chunks.json"), `${JSON.stringify(chunks)}\n`);
  // Who asked it is the member whose token published it, never what the spec says; the pull request's state stays until their kit says a new one.
  const had = readJson(join(dir, "origin.json")) ?? {};
  // A pull request said before is kept only for the same person's page from the same branch: another's, or another branch's, has none until their kit says one.
  const same = had.pr && had.by === who.name && (before?.asker?.branch ?? "") === (spec.asker?.branch ?? "");
  const work = body.origin ? { pr: String(body.origin.pr), prState: body.origin.prState, checked: new Date().toISOString() } : same ? { pr: had.pr, prState: had.prState, checked: had.checked } : {};
  // Who first asked it stays, whoever publishes it again: they, or an admin, may remove it (SECURITY.md).
  writeWhole(join(next, "origin.json"), `${JSON.stringify({ by: who.name, first: had.first ?? had.by ?? who.name, at: new Date().toISOString(), ...work })}\n`);
  // What the page said between builds stays with the same page; a changed one drops what was about the page before (as features/ask/lib/page.mjs does).
  if (existsSync(dir)) for (const file of readdirSync(dir).filter((f) => f.endsWith(".json") && !["spec.json", "team.json", "chunks.json", "origin.json"].includes(f))) {
    if (before?.hash === spec.hash || !DROPPED_ON_CHANGE.includes(file)) renameSync(join(dir, file), join(next, file));
  }
  if (before?.hash !== spec.hash) {
    // Where a question left for later stood is about the words it asked: a question reworded since starts again.
    const stood = readJson(join(next, LATER_STATE));
    if (stood) {
      const has = (later, q) => Boolean(later?.questions) && Object.hasOwn(later.questions, q);
      const kept = Object.fromEntries(Object.entries(stood).filter(([q]) => has(spec.later, q) && has(before?.later, q) && before.later.questions[q].text === spec.later.questions[q].text));
      writeWhole(join(next, LATER_STATE), `${JSON.stringify(kept)}\n`);
    }
    // The answers being made come along to the changed page, where it still asks for them, so no one picks them again.
    // The agent's replies under the questions still asked stay, for the same people only, and a person's reply to one stays with them.
    const replies = keptReplies(readJson(join(dir, "replies.json")), before, spec);
    if (replies) writeReplies(join(next, "replies.json"), replies);
    const carried = collab.carried(project.key, id, before, spec, project.kinds, Object.keys(replies ?? {}));
    if (carried) writeWhole(join(next, "working.json"), `${JSON.stringify(carried)}\n`);
    rmSync(answersPath(project.view, id), { force: true });
    collab.forget(project.key, id);
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(project.view, "ask"), { recursive: true, mode: 0o700 });
  renameSync(next, dir);
  return { hash: spec.hash };
}
