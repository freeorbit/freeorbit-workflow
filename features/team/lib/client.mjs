// The kit's side of a team server: what `wf ask` sends to it and reads from
// it when the project's config names one (`teamServer`). The server is
// features/team/lib/server.mjs; the design is docs/features/team-server.md.

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { askDir } from "../../ask/lib/life/store.mjs";
import { tokenFrom } from "../../../shared/envfile.mjs";
import { loadConfig } from "../../config/lib/config.mjs";
import { switchedOff } from "../../index.mjs";
import { laterRoles } from "../../config/lib/roles.mjs";
import { laterChunks } from "../../ask/lib/buildorder.mjs";
import { prFor } from "./origin.mjs";
import { gitProgram } from "../../../shared/shell.mjs";

const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

/**
 * The project's team server, or null when it works alone: `{ server,
 * project, token }`. The address is https:, or plain http on this machine
 * for a try. The token comes from the environment variable it names, else
 * from `root`'s .env, or the main checkout's when `root` is a worktree and
 * the main checkout's config names the same server and variable, read as
 * the board's token is: only when git ignores it and does not track it
 * (shared/envfile.mjs).
 */
export function teamFor(config, env = process.env, root = null) {
  const t = config?.teamServer ?? {};
  // features.team off sends nothing to the server, whatever teamServer.url says.
  if (!t.url || switchedOff(config ?? {}, "team")) return null;
  const server = String(t.url).replace(/\/+$/, "");
  if (!/^https:\/\/[^/\s]+$/.test(server) && !LOCAL.test(server)) throw new Error(`teamServer.url is the server's https: address, such as https://asks.example.com, not ${t.url}`);
  if (!/^[a-z0-9][a-z0-9-]{0,48}$/.test(String(t.project ?? ""))) throw new Error("teamServer.project is this project's key on the server: lowercase letters, digits, and dashes");
  const name = t.tokenEnv || "WF_TEAM_TOKEN";
  const git = (args) => spawnSync(gitProgram(), args, { cwd: root, encoding: "utf8" }).stdout ?? "";
  const mainAgrees = (main) => {
    let m;
    try {
      m = loadConfig(main).teamServer ?? {};
    } catch {
      return false;
    }
    return String(m.url ?? "").replace(/\/+$/, "") === server && (m.tokenEnv || "WF_TEAM_TOKEN") === name;
  };
  const { token, problem } = root ? tokenFrom(root, name, { env, git, mainAgrees }) : { token: env[name] };
  if (problem) throw new Error(problem);
  if (!token) throw new Error(`${name} is not set: put the token your invite link gave you in it, or in a gitignored .env at the project's root (a worktree also reads the main checkout's)`);
  return { server, project: t.project, token };
}

/** A team server that did not answer: worth trying again, unlike one that said no. */
export class Unreachable extends Error {}

/**
 * One call to the team server as the kit: JSON both ways, its error as the
 * thrown message. A redirect is refused, so a page or a token never goes to
 * another host.
 */
export async function call(team, path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`${team.server}${path}`, { method, redirect: "error", headers: { Authorization: `Bearer ${team.token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    throw new Unreachable(`the team server at ${team.server} did not answer (${err.cause?.message ?? err.message}); check teamServer.url and your connection, then run the command again`);
  }
  const got = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error("the team server did not take your token; put the one your invite link gave you in your token's variable, or ask an admin for a new link");
  // The status goes with the error, so a caller can tell a page that is not there from a server that refused.
  if (!res.ok) throw Object.assign(new Error(`the team server said: ${got.error ?? `HTTP ${res.status}`}`), { status: res.status });
  return got;
}

const page = (team, id, what = "") => `/__team/api/${team.project}/${id}${what ? `/${what}` : ""}`;

/**
 * Publish a page built here: its spec, and its pictures as copied beside
 * it. The server draws the page itself, so no one sends another person
 * script. Gives the page's address there.
 */
export async function publishPage(team, view, spec, { kinds, config, name, root = null, origin = undefined }) {
  // The branch's pull request, so the team sees the work the page came from: asked of gh while the rest goes, unless the caller knows it.
  const asked = origin !== undefined ? Promise.resolve(origin) : root ? prFor(root, spec.asker?.branch) : Promise.resolve(null);
  const dir = askDir(view, spec.id);
  const pictures = {};
  let files = [];
  try {
    files = readdirSync(join(dir, "p"));
  } catch {
    // A page with no pictures.
  }
  for (const file of files) pictures[`p/${file}`] = readFileSync(join(dir, "p", file)).toString("base64");
  await call(team, `/__team/api/${team.project}`, { method: "PUT", body: { name, kinds } });
  const work = await asked;
  const { address } = await call(team, page(team, spec.id), { method: "PUT", body: { spec, pictures, team: config ? laterRoles(config) : [], chunks: laterChunks(root, config), ...(work ? { origin: work } : {}) } });
  return address;
}

/** Say the page's pull request's state again, as gh has it now; nothing when there is none, and a failure is no one's concern. */
export async function sayOrigin(team, root, spec, known = null) {
  const origin = known ?? (await prFor(root, spec?.asker?.branch));
  if (!origin) return;
  await call(team, page(team, spec.id, "origin"), { method: "POST", body: origin }).catch(() => {});
}

/**
 * The page's state there: `{ version, hash, state, open, answers, untold,
 * more, replies }`, or `{ unchanged, version }` when it is still the
 * version `since`. `waiting` renews the mark that says the agent waits; `spec`
 * asks for the page's spec as well, which the server gives a member's kit.
 */
export const pageState = (team, id, { since = null, waiting = false, spec = false } = {}) => {
  const query = new URLSearchParams({ ...(since != null ? { since: String(since) } : {}), ...(waiting ? { waiting: "1" } : {}), ...(spec ? { spec: "1" } : {}) }).toString();
  return call(team, `${page(team, id)}${query ? `?${query}` : ""}`);
};
/** Say the agent waits on the page, renewed by each call, or that it stopped. */
export const markWaiting = (team, id, on, since) => call(team, page(team, id, "waiting"), { method: "POST", body: { on, since } });
/** The asks the agent was told of, so they wake it once. */
export const tellTold = (team, id, asks) => call(team, page(team, id, "told"), { method: "POST", body: { asks: asks.map((a) => ({ question: a.question, n: a.n })) } });
/** The agent's more under a question, or the page: checked blocks, and added options. */
export const sendMore = (team, id, question, blocks, options) => call(team, page(team, id, "more"), { method: "POST", body: { question, blocks, options } });
/** The agent's reply under a question. */
export const sendReply = (team, id, question, text) => call(team, page(team, id, "reply"), { method: "POST", body: { question, text } });
/** A live page's status, as it stands now. */
export const sendLive = (team, id, live) => call(team, page(team, id, "live"), { method: "POST", body: { live } });
/**
 * Remove a page from the team server, with its answers and rounds: only the
 * page with this hash, the one judged here, and one still asked there only
 * with force. One already gone there is fine. A server older than v1.52.0
 * removes none, and says so in its own words, which this names.
 */
export async function removePage(team, id, { hash, force = false }) {
  try {
    return await call(team, `${page(team, id)}?${new URLSearchParams({ hash, ...(force ? { force: "1" } : {}) })}`, { method: "DELETE" });
  } catch (err) {
    if (/the kit sends application\/json|GET a page's state, or PUT the page"?$/.test(err.message)) throw new Error("the team server is older than kit v1.52.0 and removes no page; update it, then run the command again", { cause: err });
    throw err;
  }
}

/**
 * Archive a page there, as the inbox's Archive does: out of everyone's inbox,
 * and kept, so its answers and threads can still be read. Only the kit of
 * whoever asked it, or an admin's. A server older than v2.4.0 has no such
 * route, which this says.
 */
export async function archivePage(team, id) {
  try {
    return await call(team, page(team, id, "archive"), { method: "POST", body: {} });
  } catch (err) {
    if (err.status === 404 && !/no page/.test(err.message)) throw new Error("the team server is older than kit v2.4.0 and archives no page from a kit; update it, then run the command again", { cause: err });
    throw err;
  }
}

/** Say where a page's questions left for later stand in the asker's log, all at once: each { question, state }, "pulled" or "resolved". */
export const sayLater = (team, id, questions) => call(team, page(team, id, "later"), { method: "POST", body: { questions } });

/** The page's address there. */
export const pageAddress = (team, id) => `${team.server}/${team.project}/ask/${id}/`;
