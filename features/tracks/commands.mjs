// The wf commands of the tracks, always on: `wf ready <track> [chunk]` and `wf done <track> [chunk]`, the facts a
// track's start and end need; `wf plan`, a chunk's plan, and `wf evidence`, the page of what shows it works; and
// `wf signoffs`, the questions a branch still waits on. bin/wf.mjs takes them in; each
// loads its code only when run.

import { loadConfig, project, projectRoot } from "../config/lib/config.mjs";

export const commands = {
  async ready(args) {
    const { runTrack } = await import("./lib/tracks.mjs");
    const root = projectRoot();
    return runTrack(root, loadConfig(root), "ready", args);
  },

  async done(args) {
    const { runTrack } = await import("./lib/tracks.mjs");
    const root = projectRoot();
    return runTrack(root, loadConfig(root), "done", args);
  },

  async plan(args) {
    const { runPlan } = await import("./lib/planprint.mjs");
    return runPlan(project(), args);
  },

  async evidence(args) {
    const { runEvidence } = await import("./lib/evidence.mjs");
    return runEvidence(project(), args);
  },

  async signoffs(args) {
    const { localToday } = await import("../../shared/dates.mjs");
    const { runSignoffs } = await import("./lib/signoffs.mjs");
    const root = projectRoot();
    return runSignoffs(root, loadConfig(root), args, localToday());
  },
};
