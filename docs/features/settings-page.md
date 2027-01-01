# The settings page

One page to set the kit up in a new project and to change its settings later. Designed on 2026-12-23 and built up to v2.33.0 as a list of rows, with a set-up in three steps beside it; redesigned on 2027-01-01 as twelve pages that do both, in v2.47.0. [The redesign](#the-redesign-v2470) is what there is now; the parts after it are the first design, kept for its reasons.

## The redesign, v2.47.0

### What was wrong

Seven blind audits of the page as it was, on 2027-01-01, and a count of it:

- **One heap.** 248 of 304 settings sat under "More settings (N)", with no headings. All open, it was 51,000 px long.
- **No way to see how a project is set up.** Nothing listed what was changed from the defaults, or said that a feature is on and cannot work.
- **30 settings could not be changed there,** and real projects change 22 of those: the people, the parts, the checks, the scans.
- **The search needed the exact word.** "cheaper", "add person", and "who approves" found nothing.

Four rival designs were built as mockups and used blind for twelve tasks each. All beat the old page; the test could not part them. The owner chose the first, a page for each subject: its list of pages never leaves the screen, and a new setting needs only a page and a group.

### What the audit itself missed

The owner found both, and neither was among what the agents were asked:

- **Set-up was the same code and another page.** It was designed apart. Now there is one page with two states.
- **The fields inside a list.** Every check had been of the 306 settings' paths. What an entry holds, such as a part's own `kind`, was looked at by nobody. So every setting was read again from the code that uses it, by two readers and a third that settled them, and a test now holds the page to it.

**The rule from it:** list what the code accepts, and who else uses the thing, before asking anyone what they think of what is shown.

### How it is made

- **Where a setting stands** is in `features/config/lib/settingsmap.mjs`, apart from its words and from the row its answer is kept by. `settingsmap.test.mjs` fails a setting with no group, one that cannot be changed, and an entry's field the page lacks.
- **A list's entries** are in `entries.mjs`: their fields, and how the config's value becomes entries and back. An entry left alone is written back just as it was, with any key the page does not know.
- **What a value must be** is in `limits.mjs`, said as it is typed. The config's own checks still have the last word.
- **One element a setting** (`fieldUi`), made when it is first shown, and moved to whatever shows it. So it is changed in the search as on its page.
- **A new project's page** holds the config set-up would write (`setupSpec`), each value with where it was seen. What follows from the others, such as the scopes from the parts, is written again from them unless the person changed it.

- **Settings held to each other** say so in the spec: `live`, choices that another setting's entries give; `agrees`, what another setting must hold for a value to stand; `then`, what is set or offered with it; and `lacks`, what the project does not have yet. The config refuses a wrong pair too, but only once the page is sent, and then every other change on it is lost with it.

### What using it found

Five blind testers each did real work on throwaway projects, and two others tried to refute the 47 faults they reported: 45 were real. Nearly all were in what settings do to each other, not in any one control, which is why each tester alone found a page easy. The worst was set-up turning on a permission the page showed as off. Three blind code reviews then found that a send that failed was tried again with whatever had changed since, and that taking what the page recommended could undo what set-up writes. A second check, of the fixes, found 23 more, most of them near variants of what was just fixed: **a fix is checked against its neighbours, not only the case reported.**

### Kept on purpose

- **Nothing is saved until the last look.** A switch waits for it too, since turning one off deletes files.
- **No preset bundles,** such as "Spend less on AI". They set several things at once, and someone has to keep them true.
- **The three settings for checks stay three.** The two commands hold work up, and the list is what `wf check` runs. Merging them would change every project's config, so it waits for 3.0.

### Not tried yet

People. Every test so far was by agents, who read every word and do not tire.

## The first design, 2026-12-23

### What there was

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
| 3 | A label and a line for the main settings, and what each value means, held by a test: built in v2.29.0 for 50 of them, and for every setting by v2.33.0 | Small in code, slow to write |
| 4 | The page for an existing project: built in v2.29.0, and its search and the other settings under each feature in v2.33.0 | Large |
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
