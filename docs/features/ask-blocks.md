# Ask page blocks design

How an ask page grows from a list of questions into a page made of parts: text, numbers, tables, diffs, charts, and the questions among them. The kit's developers read it; each part moves into the `ask-page` skill as it is built.

## Direction

A page is still data only. The kit draws every block, and a spec can bring no HTML or script of its own. A `code`, `pictures`, or `erd` block names a file or folder the kit reads as it builds the page, only inside the project, and the page holds what was read, never the path to read again.

- **Blocks.** A spec may list `blocks`, in order, beside or around its questions. A `questions` block places the template's questions; with none, they come after the blocks.
- **Sections.** `sections` groups blocks under headings, each its own card.
- **Data, never paths.** A block takes its rows inline, or from a named source the kit reads, such as `open-questions`.
- **Off where it can be.** Each block kind and page feature can be turned off for a page, or for a project by default.
- **Export where it can be.** A block that holds data saves or copies it: a table as CSV or Markdown, a chart as SVG.

## The spec

A block is one object with a `type`; the page draws them in order.

```json
{
  "id": "chunk-12-status", "title": "Chunk 12: where it stands", "template": "decision",
  "sections": [
    { "title": "Where it stands", "blocks": [
      { "type": "stats", "items": [{ "label": "Checks", "value": "12 of 14", "tone": "warn" }] },
      { "type": "table", "title": "Open questions", "source": "open-questions" }
    ] },
    { "title": "Questions", "blocks": [{ "type": "questions" }] }
  ],
  "questions": [ … ],
  "off": ["bulk"]
}
```

- **Section.** `title` and `blocks`, optional `note`. A spec with plain `blocks` has one untitled section.
- **Limits.** At most 60 blocks a page and 500 rows a table, and 4,000 characters in a text block, so a page stays readable.

## Blocks

Phase 1 built the first four, phase 2 the richer answers below, and phase 3 the last four.

| Block | Holds | Export | Phase |
| --- | --- | --- | --- |
| `text` | Markdown, kept as written and parsed by the page as it draws (`features/ask/lib/browser/markdown.js`, which the kit also loads to check it): headings, lists, quotes, rules, tables, emphasis, code, and web and mail links; never HTML; parsed by the page since v1.19.0 | Markdown | 1 |
| `code` | Lines of a project file, read at build (`codeFile` in `features/ask/lib/sources.mjs`), or code inline; numbered, with lines marked | Markdown, the file | 5 |
| `stats` | Tiles: a label, a value, a tone (ok, warn, bad, info), and a note | Markdown, CSV | 1 |
| `table` | Columns and rows, sortable and filterable | CSV, Markdown | 1 |
| `diff` | Before and after text, by line or word, side by side or inline | Markdown, a unified diff | 1 |
| `questions` | Where the template's questions go | The answers | 1 |
| `part` | A project part, by name, with values to fill | As its blocks | 1 |
| `chart` | Bar or line from labels and series; a sparkline is a stats tile's `trend` | SVG, CSV, Markdown | 3 |
| `diagram` | Boxes and arrows from nodes and links, laid out by the kit | SVG, Mermaid | 3 |
| `timeline` | Events along a line, done and next | Markdown | 3 |
| `board` | Cards in columns, read only | Markdown | 3 |
| `pictures` | Up to 12 pictures from the project, copied in at build, side by side, each with a label and opening full size | — | 5 |

## Sources

A source is a name the kit knows and reads at `wf ask page`, never a path; its rows go into the page.

| Source | Rows |
| --- | --- |
| `open-questions` | The open questions log: ID, question, needs, from, story, raised |
| `decisions` | Every decisions file's rows: ID, decision, why, date, status; `filter` names one file |
| `ledger` | The review ledger's open findings: ID, severity, status, title, where |

A source the project lacks gives an empty table that says so, not an error.

## Parts

A part is a block list kept as data in `.workflow/ask-parts/<name>.json`, used with `{ "type": "part", "name": "<name>", "with": { … } }`.

- **Fill.** `{field}` in any string takes the value in `with`.
- **Checked like the kit's.** A part holds only kit blocks, and may not use itself.

## Turning things off

`off` lists what a page leaves out: block kinds, and the page features `bulk`, `outline`, `palette`, `pins`, and `compare`.

- **A project default.** `ask.off` in `.workflow/config.json` does the same for every page.
- **On again.** A page's `on` turns back on what the project turned off.

## Richer answers

Phase 2 asks for more than a pick, an order, or text. Each is a question `type`, checked at build like the rest, with its answer in a field of its own.

| Type | Asks for | Answer | Answered when |
| --- | --- | --- | --- |
| `scale` | Stars, a slider, or a number, from `min` to `max` by `step` | `number` | It is set |
| `grid` | One column for each row | `rows` | Every row has one |
| `buckets` | Each item sorted into a bucket | `rows` | Every item is placed |
| `edits` | Accept or reject each suggested change, shown as a diff | `edits` | Every edit is decided |
| `form` | A few fields: text, long text, a number, a tick, a choice, a date | `fields` | Every field is fine, and one is filled |

- **One rule.** What "answered" means, and when a follow-up shows, live in the page's `state.js`, which the kit's checks load too, so the page and the record cannot disagree.
- **Follow-ups.** `showIf` names an earlier question and what its answer must be. A follow-up not shown is not asked: never open, and its answer is dropped.
- **Owners and boxes.** `owners` lets the person assign a question; a drag in comment mode draws a box, a pin with a size.
- **Off.** Each type, and `followups`, `owners`, and `regions`, turns off like a block.
- **Export.** The answers' Markdown says each one in full: a grid row by row, the buckets, each edit, each field, the owner, and each box with its size.

## Charts and diagrams

Phase 3 draws charts, diagrams, timelines, and boards on the page, as SVG built node by node.

- **Charts.** One axis only; series that need another scale are a chart of their own. The eight series colours keep a fixed order, checked for colour-blind separation against the page's panel in light and dark, and chosen for each mode, not flipped. Three of the light ones are under 3:1 on white, so every chart has a legend from two series up and a table view. Bars are at most 24px wide with a rounded end and a 2px gap between stacked parts; lines are 2px with a ringed end dot. A bar or a column shows its tooltip on hover, a line a crosshair, and the arrow keys read each point.
- **Diagrams.** The kit ranks each box one past the furthest box pointing to it, and orders a rank by where its arrows come from. An arrow that closes a loop is dashed and left out of the ranking. A wide diagram shrinks to fit, to 70%, then scrolls.
- **Colours on export.** A chart is drawn in the page's colours at the time, so an exported SVG carries them, and the page redraws when the look changes.

## Data models

An `erd` block, and the `datamodel` template built on it, show a data model before it is built, so the person reviews tables, keys, and links as a picture with a few pointed questions, not as prose (phases 1 and 2 from 2026-12-02; phase 3, the queries and lifecycle, built in v1.29.0).

- **From the real schema.** `migrations` names folders of `.sql` files in the project; the kit runs them, the folders in the order given and each folder's files in name order, in an in-memory SQLite database (`node:sqlite`, no dependency) and reads back the tables, columns, keys, defaults, unique and other indexes, and each foreign key's ON DELETE. `proposed` names the files, or `sql` gives the statements, that are the change: the kit reads the schema before and after them and marks what is added, changed, or dropped, down to each column and index. Nothing is written to any database, a folder or a file is read only inside the project, as a code block reads one, and an authorizer refuses ATTACH, VACUUM INTO, recursion, big blobs, and extensions, so a migration cannot reach a file; the migrations run in a process of their own, stopped after 15 seconds and held to 256 MB of SQLite's memory, so none hangs the build. On a Node without the authorizer, migrations are not read. A model from migrations is held to the same limits as one the spec lists, so the team server takes the page too. A table or a column gone and another come with the same shape is a rename, not data lost; a foreign key of several columns is drawn from its first; a virtual table, such as a full-text index, is left out and said. The migrations are read and run once a page, however many blocks read them, and a datamodel page keeps its model once, on the spec, its erd blocks naming it. A project on another database lists its `tables` in the spec instead.
- **Drawn as cards.** Each table a card of its columns, keys marked, an empty-able column with `?`, and a link for each foreign key from its column to the column it names: a crow's foot at the many end, a bar at the one; one to one when the column is unique on its own or the whole primary key. Tables pointed at stand left. All tables, only the changes and what they link to, or one table and its links; a click opens a table whole below, with its notes, indexes, sample rows, and its checks. Export as SVG, Mermaid `erDiagram`, or Markdown.
- **The kit's checks**, said to the agent when it builds the page and shown on it: a table with no primary key, a foreign key column with no index, one that can be empty, a dropped table or column, a type that changes (SQLite rebuilds the table), a drop and an add that may be a rename, and a new link whose ON DELETE refuses the delete.
- **The template's questions**, each recommending what the model says, so the person changes only what is wrong: how each new or changed link relates (grid), what a delete of the row it points to does (grid), each table the change touches (grid), the spec's own questions, and the model as a whole. Comment on a table or a column from the diagram puts `table.column: ` in the model question's note, and the card then shows a mark; the note goes to the agent with the answers.
- **How the app reads it** (phase 3, decided with the rest): `queries`, each an id, the story it serves, what it reads in words, and its SQL. Read from migrations, each is explained by SQLite (EXPLAIN QUERY PLAN, which runs nothing) in the database as the change leaves it, and a query that reads a whole table, named by the table or by its alias, is a warning, and is recommended for a change on the page; a subquery's own scan is not a table's. With no plan, its tables come from its SQL, and nothing is recommended. "Show its tables" narrows the diagram to the tables it reads. One statement a query; one that names what is not there is the spec's to fix.
- **What a delete takes**: from each link's ON DELETE, the rows a table's delete takes with it, through cascades and theirs in turn, and the rows that unlink from, or refuse, any row the delete reaches; with `personal`, the columns holding personal data, and `kept`, how long each table is kept, in words. Personal data with nothing said of how long it is kept is said. The template asks whether each table's lifecycle is right, for the tables the change touches or that hold personal data or say how long they are kept.
- **At chunk end**, `npx wf ask model-check <id>`, or `--chunk <chunk>`, which `wf done chunk` runs: the migrations as they are now are run, and each difference from the approved model is a FAIL: a table or column approved but not made, made but not approved, approved as dropped but kept, or of another shape; every foreign key there or not, where it points, and its ON DELETE, against the person's answer where they gave one and the approved model elsewhere; and a link's one or many against the answer. A model not approved, or answered for another version of the page, fails too. A model that lists its tables has no migrations to check, and says so.

## Live pages

Phase 4 lets a page say more between builds. Each is a file the CLI writes and the page reads through the server (`features/ask/lib/life/live.mjs`), and each turns off. Phase 5 adds asking for more (`features/ask/lib/life/more.mjs`), whose asks the server writes.

| What | Written by | Kept in | Off |
| --- | --- | --- | --- |
| A live page's status: state, step, progress, log, blocks | `wf ask live` | `ask/<id>/live.json` | `live` |
| The agent's reply under a question | `wf ask reply` | `ask/<id>/replies.json` | `replies` |
| Every round of answers sent, with the page it answered | each send | `history/<id>/` | `history` |
| What changed since the page was last asked | `wf ask page` | the spec's `changes` | `changes` |
| Steps: one section at a time | the spec's `steps` | — | — |
| The waiting count in the tab, and a notification | the page | the browser | `tabcount`, `notify` |
| How long the agent has waited, in the header's pill | the agent's wait | — | `waiting` |
| The page's motion, which also follows the computer's reduced-motion setting | the page | the person's settings | `motion` |
| The person's asks for more on a question or the page, and options they propose | the server, from the page | `ask/<id>/asks.json` | `more` |
| The agent's more: blocks and added options, and which asks `wf ask wait` told | `wf ask more`, `wf ask wait` | `ask/<id>/more.json` | `more` |
| Details written at build, under a question or the page | the spec's `more` | the spec | — |

- **Asking again.** A reply, or more from the agent, asks again, as building does: answers count only when sent after the latest of the build, the last reply, and the last more. A changed page drops the asks and the more, which were about the page before, and keeps the agent's replies under the questions it still asks, with the person's reply to them, when it is for the same people (the same `for`) and replies are on.
- **Asking for more.** `wf ask wait` wakes the agent once for each ask, and marks it told. A reply answers the asks told; one that came after waits for its own. An option the agent adds keeps the page's hash, so the answers to it stay; the server checks an answer against the spec with them (`withMore`).
- **A note alone** answers a question (`inNote` in `features/ask/lib/browser/state.js`), unless a grid, a sort, edits, or a form has something placed.
- **The status template.** A page with no questions is a status page: nothing to answer, no footer, and Status in the inbox.
- **Polling.** A live page reads its status every 2.5 s, any other page its replies and more every 6 s, and the inbox every 5 s, as it did. While an ask waits, an agent waits on the page, and the page is in view, it reads every 1.5 s.
- **Notifications.** The person turns them on. An ask that starts waiting is told once across every tab, and the asks already waiting when they turn it on are not news. A page tells its own replies, and a live page finishing, only while the person is not looking at it.
- **Export.** `wf ask export` adds the rounds as Markdown and the status as JSON; the live card copies its status as Markdown and saves its log.

## Adding a part

A template, a question type, or a block lives in several places. `test/ask-parts.test.mjs` fails and names the place a new one was left out of.

- **A block.** Its check in `features/ask/lib/blocks.mjs`, its drawing in the page's `BLOCKS` record, its styles, its line in `features/ask/lib/fields.mjs`, its row in the skill's `reference/blocks.md`, and an example that uses it.
- **A question type.** Its check in `features/ask/lib/questions.mjs`, its drawing and answer rule in the page, its line in `fields.mjs`, its row in `reference/answer-types.md`, and an example that asks it.
- **A template.** Its entry in `TEMPLATES` with its items' fields, its example, its row in `reference/templates.md`, and its place in the skill's table.

## Not chosen, for later

Ken left these out of the first plan, on 2026-11-13; on 2026-11-14 he moved saying a page is waiting into phase 4.

- **Edit a table in place.** Change cells of test data or settings, and send the rows back.
- **Spread points.** Share 100 points across items.
- **A project colour theme.** The project's own colours in its config.
