// The wf commands the design feature adds: `wf design <render | check | storyboard | annotate>`,
// design frames, their pictures, and question sheets. bin/wf.mjs takes them in; each loads
// its code only when run.

export const commands = {
  async design(args) {
    const { design } = await import("./lib/index.mjs");
    return design(args);
  },
};
