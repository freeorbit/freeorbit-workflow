// The wf commands the team feature adds: `wf team <serve | invite | revoke | members>`,
// the team server and an admin's invites on it. bin/wf.mjs takes them in; each
// loads its code only when run.

export const commands = {
  async team(args) {
    const { runTeam } = await import("./lib/command.mjs");
    return runTeam(args);
  },
};
