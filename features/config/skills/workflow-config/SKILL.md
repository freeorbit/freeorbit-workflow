---
name: workflow-config
description: Changes how this project uses the workflow kit, its features and settings in .workflow/config.json. Use when someone asks to turn a feature on or off, change or review the workflow's settings, or what the kit could do better here, and after a kit upgrade that brought new settings.
---

# Change the workflow's settings

The person decides; you find what fits, say why, and carry it out. Nothing is written before their yes.

## 1. Chat or page

- **One or two changes they named**, such as "review every pull request": no page. Run `npx wf config set <key> <value>`, show them the change it prints, and on their yes run it again with `--write`. `npx wf config <key>` prints what a setting is now, and `docs/workflow/config.md` says what each does; search it, never read it whole.
- **A look through the settings, a feature to set up, or more than two changes**: the page, below.
- A project with no `.workflow/config.json` is set up first, with `/workflow-init`, on this same page.

## 2. Open the page

```bash
npx wf config --ask | npx wf ask page -
npx wf ask open settings
npx wf ask wait settings
```

`npx wf config --ask <page, feature, or setting>`, such as `review`, `people`, or `design.base`, opens it there. Bring the page into view as the `ask-page` skill says, run `wait` in the background, and say in one line, starting **Waiting on the ask page:**, what it asks.

### After an upgrade

`npx wf docs sync` says when settings are new to the project, with the command that explains them, such as `npx wf config new 2.21.0`. Read what it prints, and judge each against the project:

- **None matters here:** say so in a line, with what is new, and open no page.
- **One or two do:** suggest them in the chat, each with why.
- **More, or they want to look:** `npx wf config --ask --new 2.21.0 | npx wf ask page -` lists them on its first page. Suggest on it as below.

Name one whose default changes what the kit already does here, such as something it now pushes or posts, even when you would keep it.

## 3. Suggest what fits

Every setting is on the page and can be changed there, in twelve pages with named groups, and its search finds any. The page already recommends what the kit can tell from the project's files. You add what takes reading: while the person looks, read what bears on it, such as the README, the CI workflows, `package.json`'s scripts, and what the logs in `docs/log/` show was put off or went wrong. Then put it on the page:

```bash
npx wf ask more settings --page --md - --recommend .cache/suggestions.json <<'EOF'
Two things would save you time here.
EOF
```

`--recommend` takes a list, in a file, on stdin, or inline: `[{ "setting": "review.gates.pr", "value": "light", "why": "Your last six changes went in by pull request with no review." }]`.

- **`setting`** is any setting's path, or a feature's switch, `features.<id>`, `on` or `off`. A list of entries, such as `check.steps`, is given whole, as the config holds it, and shown as its entries with what changes between. A group, such as `release`, is not one: name the settings in it.
- **`why`** says what the person gets or stops getting, in plain words, then what you saw or what they said that makes it fit. The page puts the value before it, "The agent suggests: **Off**.", so go on from there: "Nothing more is pushed for each new story. You two seldom add stories at the same time." Use no word only the kit uses, and never say that it is good practice. With nothing to point to, suggest nothing.
- **Few.** What you would change yourself, the ones that matter most, seldom over five. "I would change nothing" is a good answer, and worth saying.
- The person's picks stay as they are: each suggestion waits at its setting, with a button that names its value, such as Set to Off. One that runs something, loosens a protection, deletes, or sends elsewhere says so and is used only there, one by one. The kit refuses one that is no setting or no value for it, and says when the config would refuse it on its own, such as one that needs another with it.

**When `wait` prints More asked**, answer under that row with `npx wf ask more settings <row> --md -`, with `--recommend` when the answer is a setting, then `wait` again. What the person tells you outweighs what a file shows.

## 4. Carry it out

1. When the page is sent, `npx wf config --from settings` prints what changes, with the diff, and writes nothing. A line that starts FAIL is put to the person on the page, as it says.
2. Sending the page is their yes to the settings on it. Ask again in the chat only for what runs or cannot be taken back: a changed command (`check.steps`, `release.commands`, and the like), a file it says to delete, or the branch ruleset on GitHub.
3. `npx wf config --from settings --write`, with `--starters` when it offers starter files and they want them. It writes the config, then the docs, agent files, and GitHub files.
4. Say what is left by hand, as it prints it, and offer the commit.
