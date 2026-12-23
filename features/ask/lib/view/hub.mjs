// One ask-pages server for the whole machine, so several sessions,
// projects, and worktrees can ask at once. Each project keeps its own pages
// and answers under its own .cache/view; the server finds them through a
// registry in the user's state folder, and serves each at /<key>/, where the
// key names the project's folder. `wf ask page` and `wf view serve` start the
// server when none answers, detached, so it outlives the session that
// started it.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

import { KIT_ROOT } from "../../../../shared/kit.mjs";
import { VIEW_DIR, VIEW_PORT, projectKey } from "./view.mjs";
import { writeWhole } from "../../../../shared/files.mjs";
import { stampOf } from "../../../../shared/json.mjs";
import { HUB_NAME } from "./serve.mjs";
import { git } from "../../../../shared/process.mjs";
import { repoUrl } from "../../../git/lib/remote.mjs";

/** Where the registry and the server's log live: $WF_STATE_DIR, else $XDG_STATE_HOME/freeorbit-workflow, else ~/.local/state/freeorbit-workflow. */
export function stateDir(env = process.env) {
  if (env.WF_STATE_DIR) return env.WF_STATE_DIR;
  return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "freeorbit-workflow");
}
const registryFile = (env) => join(stateDir(env), "view-projects.json");

// The registry as last read, by its file and time, so the server's every request does not parse it again (P-1).
let kept = { file: "", at: "", raw: {} };

/** Whether a root is still a project: it has the kit's config, or ask pages built before it had one, as while the kit is being set up. */
const isProject = (root) => existsSync(join(root, ".workflow", "config.json")) || existsSync(join(root, VIEW_DIR, "ask"));

/** The registered projects, by key, keeping only roots that are still a project. */
export function projects(env = process.env) {
  const file = registryFile(env);
  const at = stampOf(file);
  if (!at) return {};
  if (kept.file !== file || kept.at !== at) {
    try {
      kept = { file, at, raw: JSON.parse(readFileSync(file, "utf8")) };
    } catch {
      return {};
    }
  }
  const raw = kept.raw;
  const out = {};
  for (const [key, entry] of Object.entries(raw ?? {})) {
    const root = entry?.root;
    if (typeof root !== "string" || !isProject(root)) continue;
    if (projectKey(root) !== key) continue;
    out[key] = { key, root, view: join(root, VIEW_DIR), name: String(entry.name ?? basename(root)) };
  }
  return out;
}

/** Add a project to the registry; returns its key. */
export function register(root, env = process.env) {
  const real = realpathSync(root);
  const key = projectKey(real);
  const now = projects(env);
  if (now[key]?.root === real) return key;
  mkdirSync(stateDir(env), { recursive: true, mode: 0o700 });
  const raw = Object.fromEntries(Object.values(now).map((each) => [each.key, { root: each.root, name: each.name }]));
  raw[key] = { root: real, name: basename(real) };
  writeWhole(registryFile(env), `${JSON.stringify(raw, null, 2)}\n`);
  return key;
}

const gitText = (root, args) => git(root, args, { quiet: true }).trim();
/** The repository's https address from its origin remote, or "": only one the page may link to. */
const webRepo = (root) => {
  const url = repoUrl((args) => gitText(root, args), {}) ?? "";
  return /^https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[A-Za-z0-9._~-]+){1,6}$/.test(url) ? url : "";
};

/**
 * Who asks: the repository, the branch, the worktree when it is one, the
 * agent session when the tool names it, the commit the page was built at,
 * and the repository's web address, with no credentials, when its remote
 * names one, so a page can link the work it came from.
 */
export function asker(root, env = process.env) {
  const common = gitText(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const own = gitText(root, ["rev-parse", "--path-format=absolute", "--git-dir"]);
  const repo = common ? basename(dirname(common)) : basename(root);
  return {
    project: repo,
    branch: gitText(root, ["symbolic-ref", "--short", "-q", "HEAD"]) || gitText(root, ["rev-parse", "--short", "HEAD"]),
    worktree: common && own && resolve(common) !== resolve(own) ? basename(root) : "",
    session: env.CLAUDE_CODE_HOST_SESSION_ID || env.CLAUDE_CODE_SESSION_ID || env.WF_ASK_SESSION || "",
    commit: gitText(root, ["rev-parse", "--short", "HEAD"]),
    repo: webRepo(root),
  };
}

/** Whether our server answers on the port: resolves with its /__hub record, or null. */
export async function hubUp(port = VIEW_PORT) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/__hub`, { signal: AbortSignal.timeout(800) });
    const body = await res.json();
    return body?.hub === HUB_NAME ? body : null;
  } catch {
    return null;
  }
}

const KIT_VERSION = JSON.parse(readFileSync(join(KIT_ROOT, "package.json"), "utf8")).version;
const hubFile = (env) => join(stateDir(env), "view-hub.json");

/** Whether version `a` is older than `b`, by its numbers; a version that is not numbers is never older. */
export function olderVersion(a, b) {
  const parts = (v) => String(v ?? "").split(".").map(Number);
  const [x, y] = [parts(a), parts(b)];
  if (x.length !== 3 || y.length !== 3 || [...x, ...y].some((n) => !Number.isInteger(n))) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

/**
 * The token the server last ran with on this port, from the state folder, or
 * undefined. A server that starts again takes it, so the pages already open
 * in a browser, whose own tokens come from it, can still send.
 */
export function keptToken(port, env = process.env) {
  try {
    const hub = JSON.parse(readFileSync(hubFile(env), "utf8"));
    return hub.port === port && /^[0-9a-f]{48}$/.test(hub.token ?? "") ? hub.token : undefined;
  } catch {
    return undefined;
  }
}

/** Stop the server on the port with the state folder's token; resolves true once nothing answers there. */
async function stopHub(port, env) {
  const token = keptToken(port, env);
  if (!token) return false;
  const res = await fetch(`http://127.0.0.1:${port}/__hub/stop`, { method: "POST", headers: { "X-WF-Token": token }, signal: AbortSignal.timeout(2000) }).catch(() => null);
  if (!res?.ok) return false;
  for (let i = 0; i < 30; i++) {
    if (!(await hubUp(port))) return true;
    await new Promise((done) => setTimeout(done, 100));
  }
  return false;
}

// What a server reads from its own kit while it serves: the page's and the inbox's styles and scripts.
const KIT_FILES = ["package.json", join("features", "ask", "lib", "browser", "style")];

/**
 * Whether a server's own kit is gone, such as a project worktree's
 * node_modules removed under it, so every page it serves fails. A server
 * that says its kit's folder is judged by that folder; one from before it
 * said so, by whether its front page, which reads the kit's styles, answers.
 */
export async function hubBroken(up, port = VIEW_PORT) {
  if (typeof up?.kit === "string" && up.kit) return !KIT_FILES.every((f) => existsSync(join(up.kit, f)));
  const res = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
  return !res?.ok;
}

/**
 * Start the server, detached, unless ours already answers on the port. One
 * older than this kit, or whose own kit is gone, is stopped and started again
 * on this kit, with the same token, so nobody has to run `wf view stop` after
 * an upgrade or after the worktree it ran from was removed; a newer one that
 * works is left alone, so two projects on different kits never take turns.
 * Resolves with its /__hub record. Throws when something else holds the port.
 */
export async function ensureHub({ port = VIEW_PORT, env = process.env, version = KIT_VERSION } = {}) {
  const up = await hubUp(port);
  if (up && !((olderVersion(up.version, version) || (await hubBroken(up, port))) && (await stopHub(port, env)))) return up;
  mkdirSync(stateDir(env), { recursive: true, mode: 0o700 });
  const logFd = openSync(join(stateDir(env), "view-server.log"), "a", 0o600);
  const child = spawn(process.execPath, [join(KIT_ROOT, "bin", "wf.mjs"), "view", "serve", "--hub", "--port", String(port)], { detached: true, windowsHide: true, stdio: ["ignore", logFd, logFd], env, cwd: stateDir(env) });
  child.unref();
  for (let i = 0; i < 40; i++) {
    await new Promise((done) => setTimeout(done, 100));
    const now = await hubUp(port);
    if (now) return now;
  }
  throw new Error(`the ask-pages server did not start on port ${port}; is another program using it? See ${join(stateDir(env), "view-server.log")}`);
}

/**
 * What every command that shows a page does: register the project, then make
 * sure the shared server runs. WF_ASK_NO_SERVER=1, for tests and CI, starts
 * none, unless `force`, which `wf view serve` uses since starting it is its job.
 */
export async function startHub(root, { register: add = true, port = VIEW_PORT, force = false, env = process.env } = {}) {
  if (add) register(root, env);
  if (!force && env.WF_ASK_NO_SERVER === "1") return null;
  return ensureHub({ port, env });
}
