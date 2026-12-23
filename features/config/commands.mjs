// The wf commands of the config, always on: `wf config`, the project's settings over the kit's defaults, or one of
// them, with `set` and `unset` to change them, and the page of settings; `wf roles`, who decides what; and `wf features`, which features are on and why, `check <id>` for a skill, and
// the page that switches them. bin/wf.mjs takes them in; each loads its code only when run.

import { loadConfig, projectRoot } from "./lib/config.mjs";

export const commands = {
  async roles([flag]) {
    const { roleProblems, rolesBlock, writeRoles } = await import("./lib/roles.mjs");
    const root = projectRoot();
    const config = loadConfig(root);
    for (const problem of roleProblems(config)) console.error(`.workflow/config.json: ${problem}`);
    if (flag !== "--write") {
      console.log(rolesBlock(config));
      return 0;
    }
    const lines = writeRoles(root, config);
    for (const line of lines) (line.error ? console.error : console.log)(line.text);
    return lines.some((line) => line.error) ? 1 : 0;
  },

  async config([key, ...rest]) {
    // Before the config is loaded: these mend one that does not load.
    if (key === "set" || key === "unset") {
      const { runConfigSet } = await import("./lib/set.mjs");
      return runConfigSet(projectRoot(), key, rest);
    }
    if (key === "--ask" || key === "--from") {
      const { runSettingsPage } = await import("./lib/settingspage.mjs");
      return runSettingsPage(projectRoot(), [key, ...rest]);
    }
    if (key === "new") {
      const { runConfigNew } = await import("./lib/fresh.mjs");
      return runConfigNew(projectRoot(), rest);
    }
    const config = loadConfig(projectRoot());
    // One setting by its dotted path, such as commits.subject, prints just its value, for a skill to read.
    if (key) {
      const value = key.split(".").reduce((at, part) => (at !== null && typeof at === "object" && Object.hasOwn(at, part) ? at[part] : undefined), config);
      if (value === undefined) {
        console.error(`wf config: no setting ${key}`);
        return 1;
      }
      console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
      return 0;
    }
    console.log(JSON.stringify(config, null, 2));
    // Each setting that came from the person's own config: one the project leaves out, which they set.
    const { PERSONAL, projectGiven, userConfig, userConfigPath } = await import("./lib/config.mjs");
    const at = (obj, path) => path.split(".").reduce((value, part) => (value && typeof value === "object" ? value[part] : undefined), obj);
    const own = userConfig();
    const project = projectGiven(projectRoot());
    const theirs = PERSONAL.filter((path) => at(own, path) !== undefined && at(project, path) === undefined);
    if (theirs.length) console.log(`\nFrom your own config, ${userConfigPath()}: ${theirs.map((path) => `${path} ${JSON.stringify(at(own, path))}`).join(", ")}.`);
    console.log(`\nWhat each setting does, its default, and why: ${config.docs.workflow}/config.md, and on hover in an editor from .workflow/config.schema.json.`);
    return 0;
  },

  async features(args) {
    if (args[0] === "--ask" || args[0] === "--from") {
      const { runFeaturesPage } = await import("./lib/featurespage.mjs");
      return runFeaturesPage(projectRoot(), args);
    }
    const usage = "wf features [check <id>] | --ask [id] | --from <id> [--write]";
    const [sub, id, ...rest] = args;
    if ((sub !== undefined && sub !== "check") || (sub === "check" && (!id || rest.length))) {
      console.log(`Usage: ${usage}`);
      return 2;
    }
    const { featuresReport, checkFeature, requireProblems } = await import("../index.mjs");
    const { projectStates } = await import("./lib/switches.mjs");
    // A skill reads exit 1 as off and skips its step, so a config it cannot read is 2, never 1.
    let states;
    try {
      const root = projectRoot();
      states = projectStates(loadConfig(root), root);
    } catch (error) {
      console.log(`wf features: ${error.message}`);
      return 2;
    }
    if (sub === "check") {
      const { code, line } = checkFeature(states, id);
      console.log(line);
      return code;
    }
    for (const line of featuresReport(states)) console.log(line);
    return requireProblems(states).length ? 1 : 0;
  },
};
