// The wf commands of the tracks, always on: `wf ready <track> [chunk]` and `wf done <track> [chunk]`, the facts a
// track's start and end need, and `wf signoffs`, the questions a branch still waits on. bin/wf.mjs takes them in; each
// loads its code only when run.

import { loadConfig, projectRoot } from "../../lib/config/config.mjs";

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

  async signoffs(args) {
    const { localToday } = await import("../../lib/docs/check.mjs");
    const { runSignoffs } = await import("./lib/signoffs.mjs");
    const root = projectRoot();
    return runSignoffs(root, loadConfig(root), args, localToday());
  },
};
