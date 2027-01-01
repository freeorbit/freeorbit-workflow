# Ask page templates

Each template's items field, and what each item becomes, for the `ask-page` skill. `npx wf ask example <template>` prints a whole spec to start from.

| Template | Items field | Each item becomes |
| --- | --- | --- |
| `decision` | `questions` | A question as written |
| `batch` | `questions`, each with a `role` | A question, grouped under its role |
| `compare` | `pairs`: `left`, `right`, `label`, `look` | A verdict on the pair, with side by side, swipe, onion skin, and difference views |
| `frame-review` | `frames`: `image`, `name`, `area`, `boxes` | A verdict on the frame: fine, bug, drift, or look again |
| `storyboard` | `steps`: `image`, `caption` | Works or breaks, step by step |
| `triage` | `items`: `id`, `text`, `context`, `needs` | Answer now, keep open, or drop |
| `rank` | `items`: `id`, `label`, `why`, and `prompt` | One ordering of every item |
| `naming` | `items`: `where`, `current`, `options`, `picture` | A pick, or the person's own words |
| `testdata` | `tables`: `columns`, `rows` of `id`, `cells`, and `recommended` | Fine, a gap, wrong, or drop, per row |
| `plan` | `steps`, and `prompt` | Approve or change, per step, then the plan as a whole |
| `signoff` | `checks` | Done or object, per check |
| `datamodel` | `model` (an `erd` block's fields), and `questions` of its own, optional | The model drawn, the migration, the kit's checks; then how each new link relates, what a delete does, each changed table, how each query reads it, each table's lifecycle, the spec's questions, and the model as a whole, with comments on a table or column in its note. At chunk end, `npx wf ask model-check <id>` (run by `wf done chunk`) fails where the migrations do not build the approved model |
| `launch` | `runs`: `id`, `label`, `why`, `time`, `cost`, `command`; and `modifiers` | One question, Which run?, each run showing its command; each modifier a follow-up for the `runs` it names: a `toggle` (Yes adds its `flag`), a `choice` (each option's `flag`), or `text` (its `flag` with `{value}`, the words typed). A row above Send shows the command the answers make, and the answers start with `Command:`. `npx wf choose review`, `screens`, `chunk`, `release`, and `e2e` write one |
| `settings` | `features` | The settings of a project, kept by feature in `features`, each question of the `settings` type ([answer types](answer-types.md)), and laid out by `topics`: pages of named groups, with an overview first, a search, and what will change beside them. `guide` says what the overview shows first and what people search by. With `setup` it sets a project up. `npx wf config --ask` writes one from the project, and `npx wf config --from settings` carries out its answers. It stays on this machine |
| `status` | `questions`, which may be none | A live page: where a step stands while it runs, with any questions as written |

A paged template (`compare`, `frame-review`, `storyboard`) shows one item at a time, with a strip of every item and an all-at-once grid. `verdicts` in the spec replaces the template's options.
