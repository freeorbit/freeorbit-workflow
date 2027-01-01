---
name: workflow-init
description: Sets up a new project, or an existing repository, on the workflow kit. Reads what is there, opens the settings page for the owner to check who is on the team, the parts of the product, and which features to use, shows every file it will write, sets the project up on their yes, and checks it with wf doctor. Use only when someone invokes /workflow-init.
disable-model-invocation: true
---

# Set up a project on the workflow kit

Run in the new project's root, a git clone. Nothing is committed or pushed without the owner's yes.

**The kit's command.** The kit is not installed in the project yet, so every `wf` below, until step 4, is this plugin's own copy, with nothing to download:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/wf.mjs" <command>
```

Where that is no path, as in OpenCode, Codex, or a terminal, it is `npx --yes --package "git+https://github.com/freeorbit/freeorbit-workflow.git#<tag>" wf <command>`, with the newest release as the tag. Use one of them throughout: the project is pinned to the version that sets it up. Where its output says to run `npx wf ...`, run that with this command too, since the project has no `wf` yet.

## 1. Look first

- `git status` and `git remote -v`. If the folder is not a clone, say so and stop. If `.workflow/config.json` is there, the project is set up already: its settings are changed with `npx wf config --ask`, so say that and stop.
- `node --version` must be 24 or later. A missing tool is named with its install command, never installed.
- The page reads the rest itself: the README's name, `package.json`, the apps, the branches, the hook runner, and whether `AGENTS.md` and `CLAUDE.md` were written by hand. Read the README and those two yourself, so you can answer when the owner asks what fits.

## 2. Ask on the page

```bash
wf init --ask | wf ask page -
wf ask open settings
wf ask wait settings
```

- `open` says where the page is; bring it into view as the `ask-page` skill says. Run `wait` in the background, and say in one line, starting **Waiting on the ask page:**, that it has a few things to check and then sets the project up. Ask nothing in the chat meanwhile.
- **What it shows.** It is the settings page, with every setting at the value set-up would write. "Start here" has what only the owner knows: the project's name and kind, the people, each part of the product, and the agent tools, filled in from the repository with where each was seen. Then what is worth filling in, such as a test among the checks, and what the agent does, with a switch each. Everything else can stay. Its button shows it all once more before it sends.
- **It is the same page later.** Tell the owner so: any setting is changed on it once the project is set up.
- **When `wait` prints More asked**, answer from what the project says, in place, with `wf ask more settings <row> --md -`, then `wait` again. When the answer is a setting, add it with `--recommend`, as `[{ "setting", "value", "why" }]`: it waits there with Use it, and picks nothing itself.

**No page.** Where no browser can show one, ask with the question tool, in batches of up to four: each person's name, GitHub name, email, and roles (`owner`, `designer`, `developer`, `reviewer`; one person alone holds them all), each part of the product (an id, a story prefix of two to five capitals, and a folder under `docs/`), and which features to use. Write `.cache/workflow-init.json` and give it to `wf init` in step 3; for a repository with a history, `wf init --survey` prints what each setting would be:

```json
{ "project": "Acme Notes",
  "people": [{ "name": "Ana", "handle": "ana-gh", "email": "ana@example.com", "roles": ["owner", "designer", "developer", "reviewer"] }],
  "areas": [{ "id": "app", "prefix": "APP", "docs": "docs/app" }],
  "plugins": ["core", "review", "testdata", "design", "release"],
  "kit": { "tag": "v2.30.0" }, "base": "main",
  "config": { "ai": { "tools": ["claude"] } } }
```

`plugins` names the features on: `core` always, `review`, `testdata`, `design`, `release`, `e2e`, and `stack-web` or `stack-tauri-rust` for the app driver, which `e2e` needs. `base` is the branch work lands on.

## 3. Show it, then set it up

1. `wf init --from settings`, or `wf init .cache/workflow-init.json --dry-run` with no page, writes nothing. It prints the config as it will be, and each file that would be written, merged, kept, or replaced, or that it would leave because the project wrote its own. It says too which branch work lands on: when that is another, add `--base <branch>`, here and with `--write`.
2. When a line starts FAIL, or the owner changes their mind, say on the page what to change: `wf ask reply settings <row> "<what>"`, such as `project`, which has the people and the parts. It asks the page again with its answers kept, so `wf ask wait settings` waits for the next send; with no reply, it gives the old answers at once.
3. Tell the owner in a few lines what will be written, and which files of theirs are touched: a hand-written `AGENTS.md` or `CLAUDE.md` is copied to `docs/archive/agent-rules-<date>/` first, and one of theirs under `docs/workflow/` is replaced with no copy, so they move it if it is worth keeping. Ask for their yes.
4. On it, `wf init --from settings --write`, or `wf init .cache/workflow-init.json` with no page.
5. Offer to move the rules of a replaced `AGENTS.md` or `CLAUDE.md` into the kit's `wf:local` parts.

## 4. Install and check

1. The package install, such as `pnpm install`, installs the kit and its `prepare` script turns the branch hooks on. From here the command is `npx wf`.
2. In Claude Code: `claude plugin marketplace add "freeorbit/freeorbit-workflow#<tag>" --scope project`, then `claude plugin install wf@freeorbit-workflow --scope project`, with the tag `package.json` pins. Ask the person to restart Claude Code.
3. `npx wf doctor`. Every line is OK, or its FAIL says what to run. `npx wf doc:check` passes.

## 5. Hand over

- Tell the owner what is next: Step 1 for the first part of the product, its stories and flows (`npx wf ready area`). Any setting is changed later on the same page: `npx wf config --ask | npx wf ask page -`, or by asking you to open the workflow settings.
- Propose the set-up's commit on a `workflow/<slug>` branch and its pull request, with the `commit` and `pull-request` skills.
- If init or the doctor showed a gap in the kit itself, say so plainly, with the file and what broke.
