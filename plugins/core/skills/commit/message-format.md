# Message format

How a commit message or a pull request's title and body are written. A squash merge makes the pull request's title and body the commit on `main`, so both follow this.

## Topics

A topic is one reason. The change and the docs or tests that exist for that reason are one topic. The subject names the main topic, and the body lists every topic, grouped by kind under [sections](#sections).

## Subject

`scope: what changed`, in 72 characters or fewer, with no full stop.

- **Lead.** `npx wf config commits.subject` says how a subject starts: `{scope}: ` by default, or `{ref}: ` for a project whose tools read a tracker's ref there, such as `2929080561: the home page lists my brands`.
- **Scope.** The part the change touches most, one of `scopes` in `.workflow/config.json`.
- **Ref.** The chunk's Ref cell in the build order, or the branch's ref when it has one. With no ref to lead with, such as a docs fix no tracker item covers, the subject leads with the scope.
- **What changed.** Plain words starting with a verb, such as "add", "check", "fix", or "name". No commit type (`feat`, `fix`, `docs`), and no file names.

## Body

After a blank line, one bullet per topic, wrapped at 72 characters.

- Start a bullet with its ID when it has one: a story (DR-05), a finding (SEC-043), a chunk (CH-19), or a question.
- One line on what changed and why, two at most. The full reasons stay in the docs the IDs point to.
- Name a file only when the topic is that file, such as a research note.
- A one-topic change with nothing to add beyond the subject may have no body. A pull request has no test plan unless someone asked for one.

## Sections

A body with topics of more than one kind groups its bullets under labels, so a reader sees at a glance how the change divides.

| Label | Holds |
|---|---|
| `Breaking:` | What someone must do after this change: a removed option, a changed default, a migration to run |
| `Decisions:` | What was decided or answered: a decision, a resolved question, a design written down and not yet built |
| `Features:` | What the product or the tool does now that it did not: a story, a new command, a new option |
| `Changes:` | What works differently on purpose and was not wrong before: a default, a wording, a layout |
| `Security:` | A security finding, a vulnerable dependency, a tightened check or permission |
| `Performance:` | What is faster or lighter: a performance finding, a cache, less work in a loop |
| `Fixes:` | What was wrong and is right: a bug, a structure finding, a misleading message |
| `Refactors:` | Structure that changed with no change in what it does: a split file, a rename, a shared piece |
| `Tests:` | Tests added or mended with no change behind them |
| `Docs:` | A doc written or corrected with no change behind it |
| `Tooling:` | The build, CI, dependencies, config, and release steps, such as a version bump |
| `Other:` | What fits none of the above |

- **The list is fixed.** No other label is written, so every message reads the same way and a log can be searched by label. What fits none goes under `Other:`.
- **Order.** The labels come in the table's order. A label with no bullet is left out.
- **Within a label**, bullets go in order of weight, as before.
- **One kind, no labels.** A body whose bullets are all one kind is a plain list, since a single label says nothing the subject does not.
- **A plain line, not a heading.** A label is its word and a colon on a line of its own, with a blank line before it. A line that starts with `#` is a comment to git, and is dropped when the message passes through an editor.
- **A topic goes under one label**, the one for why it was made. A fix that needed a refactor is a fix, and the tests and docs written for a feature are part of the feature.
- **When two fit, the earlier one.** A fix for a security finding goes under `Security:`, and a feature that breaks a setting under `Breaking:`.
- **Other lines stay where they are.** A `- [ ] needs <role>:` line in a pull request's body is not a topic and sits under no label.

Good, one kind, so a plain list:

```
release: check build tools after bundling, close CH-19

- SEC-043: rehash the tools after the build; an AppRun or AppImage
  not in build-tools.txt fails it.
- SEC-044: every Windows SDK link must resolve inside its folder.
```

Good, mixed, so under labels:

```
downlink: name the plugin and hand services over from Uplink

Decisions:
- D-DR-004: the plugin is named Downlink; Q-DR-002 is answered.

Features:
- Stories DR-01 to DR-20 and flows, from the data requests research.
- APP-37 and GM-33: hand services over from Uplink when the user
  approves, so neither plugin reads the other's data.

Security:
- SEC-051: the hand-over reads only the services the user ticked.

Fixes:
- STD-031: the hand-over dialog named the wrong plugin.

Refactors:
- Split the service list out of the Uplink page, with no change in
  what it shows.
```

Bad: `docs: update build-order.md, screens.md, and four-steps.md`

Bad: a subject that is the whole reason in two sentences. It is cut off in every list that shows it.
