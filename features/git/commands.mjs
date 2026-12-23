// The wf commands of git, always on: `wf github <sync | check | track | ruleset | labels>`, the
// project's GitHub files and a pull request's track, and `wf hooks <install | pre-commit | pre-push>`, the git hooks
// that hold branches.md. bin/wf.mjs takes them in; each loads its code only when run.

import { loadConfig, projectReader, projectRoot } from "../config/lib/config.mjs";

export const commands = {
  async github([sub, ...args]) {
    const { ruleset, rulesetBlocked, syncGithub } = await import("./lib/github.mjs");
    const { ghIn, syncLabels } = await import("./lib/github-issues.mjs");
    const root = projectRoot();
    const config = loadConfig(root);
    if (sub === "labels") {
      const write = args.includes("--write");
      const { problems, changed, wanted } = syncLabels(config, ghIn(root), { write });
      for (const problem of problems) console.error(problem);
      if (!wanted) console.log("No labels to make: github.issueTemplates is off and github.labels is empty.");
      else if (!problems.length) console.log(write ? `Labels are in step (${changed} updated).` : "Labels are in step.");
      return problems.length ? 1 : 0;
    }
    if (sub === "ruleset") {
      const blocked = rulesetBlocked(config);
      if (blocked) {
        console.log(`No ruleset: ${blocked}.`);
        return 0;
      }
      const { featuresOn } = await import("../config/lib/switches.mjs");
      console.log(JSON.stringify(ruleset(config, featuresOn(config, root)), null, 2));
      console.error("Apply it with: gh api repos/{owner}/{repo}/rulesets -X POST --input <file>");
      return 0;
    }
    if (sub === "track") {
      const { runTrackCheck } = await import("./lib/track.mjs");
      const { readFileSync } = await import("node:fs");
      const { spawnProgram } = await import("../../shared/shell.mjs");
      return runTrackCheck(config, args, process.env, {
        readFile: (file) => readFileSync(file, "utf8"),
        read: projectReader(root),
        gh: (ghArgs) => spawnProgram("gh", ghArgs, { cwd: root, encoding: "utf8" }),
      });
    }
    if (sub !== "sync" && sub !== "check") {
      console.log("Usage: wf github <sync | check | track [--body-file <file>] | ruleset | labels [--write]>");
      return 2;
    }
    const { problems, changed } = syncGithub(root, config, { write: sub === "sync" });
    for (const problem of problems) console.error(problem);
    if (!problems.length) console.log(sub === "sync" ? `GitHub files are in step (${changed} updated).` : "GitHub files are in step.");
    return problems.length ? 1 : 0;
  },

  async hooks([hook, ...args]) {
    const { install, runHook } = await import("./lib/hooks.mjs");
    const root = projectRoot();
    if (hook === "install") {
      for (const line of install(root)) console.log(line);
      return 0;
    }
    if (hook !== "pre-commit" && hook !== "pre-push") {
      console.log("Usage: wf hooks <install | pre-commit | pre-push>");
      return 2;
    }
    // Every commit and push waits for this, so what a later version refuses is left for the other commands to warn of.
    const { code, lines } = runHook(root, loadConfig(root, process.env, null), hook, { args });
    for (const line of lines) console.error(line);
    return code;
  },
};
