# The settings page

One page to set the kit up in a new project and to change its settings later: each feature with its switch, its settings, their defaults, and what is recommended here. Research, 2026-12-23. All seven steps of the order of work below are built, up to v2.32.0, but for the search and the less common settings of step 4. The Open list is the owner's to settle.

## What there is

- **`wf features --ask`** switches features on a page: one grid of auto, on, and off. It shows no settings.
- **No command wrote a setting** before v2.28.0. `wf config` only read, so a change was a hand edit of `.workflow/config.json`, then the right syncs.
- **`/workflow-init`** asked in the chat before v2.30.0, four questions at a time, and wrote an answers file for `wf init`.
- **The words exist.** Every setting has a description and a default, and 100 of the 306 have a reason of their own. They are written for hover and the reference doc, not for a page.

## What the research found

- **Few settings matter to most projects.** Of 306, three real projects set 103 differently from the default between them, and 20 in all three. The list of checks, `check.steps`, changes most, and is too long for a form.
- **A wizard suits a first setup, not later changes.** It fits a rare task done by a novice, and is tedious when repeated or when steps could go in any order ([NN/g](https://www.nngroup.com/articles/wizards/)). So a new project gets steps, and an existing one gets the list.
- **Two levels at most.** More than two levels of disclosure read badly ([NN/g](https://www.nngroup.com/articles/progressive-disclosure/)). The main settings show first, and the rest are one level down and in search.
- **Defaults steer.** People keep what is already picked, so a recommendation starts picked only when something in the repository, or the person, says so.
- **Today's parts are not enough.** Six settings as ordinary questions took about 3,500 px, and no question type tells now, default, and recommended apart.

## Options weighed

| | Generated questions on today's page | A settings page | The agent proposes, a page reviews |
| --- | --- | --- | --- |
| Idea | Specs made from the config's own words, and one writer | A template of its own: a row per feature, opening into its settings | The agent reads the repository and drafts the whole config |
| Good at | Cost and risk | Clarity, and moving smoothly | Going back and forth |
| Falls short | Long, cluttered pages | The most code: about 3,100 lines, and 1,400 of tests | An empty repository, and a person who wants to browse |

**Proposed: the settings page,** with the third option's rules for recommendations, built on a writer that is useful without any page.

## The page

A new `settings` template of the ask page, always `local`, built by the kit from the registry and the config's own words.

- **A row per feature,** with its switch and one line. Opening it shows its main settings, up to 7 of them, then the rest.
- **Turning one on** turns on what it needs, says so in both rows, and marks a value that must be filled in.
- **Each setting** marks Now, Default, and Recommended apart, in words and shape as well as colour. A recommendation gives its reason and where it came from; with no reason there is none.
- **What will change** sits beside the rows, with Undo on each change the person made. Nothing is written until the person sends it.
- **A new project** goes through three steps: This project, Features, Check. **An existing one** opens on the rows, or on one feature.
- **Movement.** Rows open in place and nothing else jumps. The person never waits for the agent, and focus stays where it was.

## Going back and forth

- The person asks inside a feature's row, and the agent answers there and adds recommendations to the open page. It never changes a pick.
- A page built again drops that conversation (`DROPPED_ON_CHANGE` in `features/ask/lib/life/store.mjs`), so recommendations are added in place.
- For a setting with no control on the page, such as `check.steps`, the agent proposes the whole value, shown before and after. One that runs something, or loosens a protection, says so and is never taken with the others at once.
- When sources disagree, what the person said comes first, then what a file shows, then the agent, then the kit.
- One or two changes need no page: the agent says them in the chat and asks.

## The writer

Built in v2.28.0: `wf config set` and `unset`, a dry run unless `--write`. The page calls the same code, `planEdits` and `writePlan` in `features/config/lib/write.mjs`, with a list of `{ path, value }` or `{ path, unset: true }`, then `syncAll` in `aftersync.mjs`.

- **It writes only what differs** from the default, in place, and keeps the file's layout. An edit counts only when the text reads back as what was asked; else the file is written whole. `ask.notify`, `ask.remind`, and `ask.open` are written even at the default, since left out they are each person's own.
- **It checks everything first:** unknown keys, words, types, roles, areas, check groups, the board's names, and what each feature needs. A value of the wrong type used to pass for 263 of the 306 settings.
- **An upgrade stops no project.** A wrong type, and a word outside the nine new word lists, is a warning when the config loads, and refused from the release after v2.28.0 (`soonRefused` in `config.mjs`). `set` refuses both now.
- **It mends a config the kit refuses to load.** What was wrong before is said and does not stop an edit; what the edit makes wrong does.
- **The page must refuse a setting changed in the file** since it was built, as `wf features --from` does since v2.27.1. The writer itself refuses only a file that changed while it ran.
- **It runs every sync after,** says what no sync can do, such as the branch ruleset, and offers the starter files `wf init` would have made for a feature or an area added later; `--starters` makes them.

## After an upgrade

- **What is new** is what the schema in the project lacks when `wf docs sync` replaces it, so a project needs no record of the version it had.
- **When each setting arrived** is in `features/config/lib/since.json`, made from the release tags and kept by `node dev/since.mjs`; a kit test fails while a setting is not in it.
- **A feature that is off** has its new settings counted, never explained. A default that changed is in the changelog, not here.

## Order of work

| Step | What lands | Size |
| --- | --- | --- |
| 1 | The five faults, in v2.27.1 | Small |
| 2 | The writer, and the word lists missing from `CHOICES`: built in v2.28.0 | Medium |
| 3 | A label and a line for the main settings, and what each value means, held by a test: built in v2.29.0, for 50 of them | Small in code, slow to write |
| 4 | The page for an existing project: built in v2.29.0, with every row, but not yet the search and the other settings under each feature | Large |
| 5 | Going back and forth: built in v2.31.0, with the `workflow-config` skill | Medium |
| 6 | A new project's three steps, and `/workflow-init` on them: built in v2.30.0 | Medium |
| 7 | New settings listed after an upgrade: built in v2.32.0, as `wf config new` | Small |

Steps 2, 4, and 6 are each a good place to stop.

## To keep in mind

- **Adding an area later** makes its docs folder and stories file only with `--starters`, and `doc:check` says nothing. Changing its prefix or folder means moving files and IDs.
- **An older kit refuses a newer setting** as an unknown key, so a teammate who has not upgraded is stopped. The page should say when a setting is newer than the version pinned.
- **Turning a feature off mid-work** can leave open findings, and links to docs that went. The row should say so before it is sent.
- **The setup skill is inside the plugin** it installs, so a person adds the plugin first, and the skill runs the plugin's own copy of the kit until the project has one.
- **Not tried yet:** Safari, Firefox, a screen reader, the desktop app's own pane, and any person but the author.

## Open

1. An existing project first, or a new one? Proposed: existing, as its settings change far more often. Steps 5 and 6 can swap.
2. Is sending the page the yes to write? Proposed: yes, with a second yes in the chat for a command the kit will run, a file to delete, or the branch ruleset.
3. May a recommendation start picked? Proposed: only in a new project, and only for what a file shows or the person said.
4. Who approves the words of the main settings? Proposed: the agent drafts them and the owner reads them, a feature at a time.
