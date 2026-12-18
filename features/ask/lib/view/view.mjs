// Where question sheets and ask pages are served from, so they open in a
// browser pane beside the question: the `ask-pages` preview server in
// .claude/launch.json, `wf view serve`, serving .cache/view on loopback and
// taking an ask page's answers. `wf init` and `wf view setup` write it.

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import path from "node:path";

import { below } from "../../../../shared/files.mjs";

export const VIEW_DIR = ".cache/view";
export const VIEW_PORT = Number(process.env.WF_VIEW_PORT) || 8765;
export const SERVER = {
  name: "ask-pages",
  // Node runs the project's own install of the kit: no npx, which on Windows is npx.cmd, a program the
  // desktop app's launcher may not start without a shell, and none fetched from the registry.
  runtimeExecutable: "node",
  runtimeArgs: ["node_modules/freeorbit-workflow/bin/wf.mjs", "view", "serve"],
  port: VIEW_PORT,
};

/** The entry's name before v0.86.0, which doctor still accepts and setup renames. */
export const OLD_NAME = "question-pictures";

/**
 * What a project's ask-pages entry is: the kit's server (`wf view serve`,
 * with any options, through npx or node), the old python file server the kit
 * wrote before v0.49.0, the project's own, or none. The kit's server is found
 * by what it runs, whatever its name: under another name or there more than
 * once it is `untidy`, and under the old name alone it is `kit` with `legacy`.
 * Doctor and setup both read it, so a check that fails always has a fix that
 * works.
 */
export function viewEntry(launch) {
  const all = Array.isArray(launch?.configurations) ? launch.configurations.filter(Boolean) : [];
  const python = all.find((each) => [SERVER.name, OLD_NAME].includes(each.name) && each.runtimeExecutable === "python3" && (each.runtimeArgs ?? []).includes("http.server"));
  if (python) return { kind: "old", entry: python };
  const named = all.find((each) => each.name === SERVER.name);
  if (named && !runsKit(named)) return { kind: "own", entry: named };
  const kits = all.filter(runsKit);
  if (!kits.length) return { kind: "none", entry: null };
  const entry = named ?? kits.find((each) => each.name === OLD_NAME) ?? kits[0];
  const others = kits.filter((each) => each !== entry);
  if (!others.length && entry.name === SERVER.name) return { kind: "kit", entry, others };
  if (!others.length && entry.name === OLD_NAME) return { kind: "kit", entry, others, legacy: true };
  // One port, so one entry, by the name the skills start.
  return { kind: "untidy", entry, others };
}

/** Whether a launch entry runs the kit's server, whatever its name. */
function runsKit(entry) {
  const words = [entry.runtimeExecutable, ...(entry.runtimeArgs ?? [])].map(String).join(" ");
  return /(^|\s|\/)wf(\.mjs)?\s+view\s+serve(\s|$)/.test(words);
}

/**
 * .claude/launch.json with the ask-pages server, keeping the project's own
 * configurations. The kit's old python entry is replaced, and an entry that
 * runs the kit's server under another name, the old one included, or a
 * second one, becomes the one ask-pages entry with its options kept.
 */
export function withViewServer(text) {
  const launch = text ? JSON.parse(text) : { version: "0.0.1", configurations: [] };
  if (!launch || typeof launch !== "object" || Array.isArray(launch) || (launch.configurations && !Array.isArray(launch.configurations))) {
    throw new Error(".claude/launch.json is not an object with a configurations list; fix it, then run init again");
  }
  launch.version ??= "0.0.1";
  launch.configurations ??= [];
  const { kind, entry, others, legacy } = viewEntry(launch);
  // An entry through npx, as kits before v1.49.0 wrote it, runs npx.cmd on Windows: it becomes node, its options kept.
  if (entry && kind !== "own" && kind !== "old" && entry.runtimeExecutable === "npx") {
    const args = entry.runtimeArgs ?? [];
    const options = args.slice(args.indexOf("serve") + 1);
    Object.assign(entry, { runtimeExecutable: SERVER.runtimeExecutable, runtimeArgs: [...SERVER.runtimeArgs, ...options] });
  }
  if (kind === "old") launch.configurations[launch.configurations.indexOf(entry)] = SERVER;
  else if (kind === "untidy" || legacy) {
    entry.name = SERVER.name;
    launch.configurations = launch.configurations.filter((each) => !others.includes(each));
  } else if (kind === "none") launch.configurations.push(SERVER);
  return `${JSON.stringify(launch, null, 2)}\n`;
}

/**
 * A project's key on the shared server: its folder's name and a short hash of
 * its real path, so two checkouts or worktrees of one repository differ.
 */
export function projectKey(root) {
  let real = path.resolve(root);
  try {
    // The native call gives one spelling of a folder, so on Windows a short name such as RUNNER~1 and git's long one key alike.
    real = realpathSync.native(real);
  } catch {
    // A root that does not exist yet keeps its plain path.
  }
  const name = path.basename(real).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "project";
  return `${name}-${createHash("sha1").update(real).digest("hex").slice(0, 6)}`;
}

/** A sheet or page's address on the shared server, or null when it is not under the served folder. */
export function viewAddress(root, page, port = VIEW_PORT) {
  const served = path.join(root, VIEW_DIR);
  const file = path.resolve(root, page);
  if (!below(served, file)) return null;
  const inside = path.relative(served, file);
  return `http://127.0.0.1:${port}/${projectKey(root)}/${inside.split(path.sep).map(encodeURIComponent).join("/")}`;
}
