# Questions left for later

A question marked "Later" on an ask page keeps the options, reasons, and recommendation it was asked with, and the people who answer it see where it came from. Questions deferred together stay together. Research, 2026-12-19, from a report by the Rumblings project. Step 1 of the recommendation is built in v2.3.0, step 2 in v2.4.0, and step 3 in v2.5.0.

## What happens today

When a question on an ask page is marked "Later" (`decide: later`), `wf ask record` adds a row to the open-questions log. With a team server, it also publishes one `oq-<q-id>` page per question (`features/team/lib/questions.mjs`). The comment on `publishQuestion` promises "the question, with the options it was asked with and the asker's note". The code keeps less than that. Nothing in the code or docs says the loss is intended: the simpler route was taken.

| Of the source question | `record` publishes | `wf question publish <Q-ID>` publishes |
| --- | --- | --- |
| Type: one, many, rank, scale, grid | Always `text` | Always `text` |
| Options, each option's `why` | Flattened into `detail`, clipped to 300 characters | Dropped: `options: []` |
| `recommended` and its reason | Dropped | Dropped |
| The note left with Later | In `detail`, cut first when the options are long | Dropped: `note: ""` |
| `more`, pictures, compare, `look` | Dropped | Dropped |
| A `showIf` follow-up's parent question and answer | Dropped | Dropped |
| `chunk`, `from` | Not in the spec; "From <page title>." in `detail` | "From developer." |
| The source page, its intro, the questions answered beside it, the replies under "More asked" | Dropped | Dropped |
| Branch, commit, pull request (`asker`, origin) | Dropped: no `asker`, no `root` | Dropped |

The page in the Rumblings report (`options: []`, "From developer.") came from `wf question publish`, not from `record`.

### Other problems found on the way

1. **A republish loses answers.** `wf question publish` builds a new spec, so its hash changes, and the server deletes the answers already sent (`features/team/lib/publish.mjs`). It also sets `pulled` back to null, and everyone with notifications on is told again.
2. **`record` run twice records the questions twice.** Nothing ties a Q-ID to its source page and question, so a second run gives new Q-IDs and new pages (`features/ask/test/ask.test.mjs` shows the second ID).
3. **A missing token means nothing gets recorded.** `teamOf()` throws before `recordAnswers()` runs. The comment just below it says a question that fails to publish is reported and its row is kept.
4. **A question resolved in chat stays in the inbox.** `wf question resolve` never tells the server, so the `oq-` page waits for that role forever.
5. **Only the clone that published a question can pull its answer.** `.cache/view/team-questions.json` belongs to one clone or worktree.
6. **`pull` drops some of the answer.** When the answer has both text and a note, the note is lost. A second "Later, for designer" loses the `for`.
7. **The notification is wrong.** It says "An agent is waiting on this ask." for an open question. It also fires for every waiting item, including those not `forYou`.
8. **The inbox can't group these pages.** An `oq-` page has no asker, so it groups under "No branch", and it has no chunk or "blocks" field.
9. **`wf signoffs` blocks more than the docs say.** `blockingRows()` counts every row under any chunk heading, whatever the branch's chunk. `sync/workflow/overview.md` and `branches.md` say "a question under the chunk's heading": the branch's own chunk. A question deferred to a later chunk therefore blocks this branch. Once merged, it blocks every branch.
10. **A long question can't be recorded.** A question cell over `docs.cellWords` (30) words fails with "not recorded", and nothing shortens it.

## How others do it

- **Deferring is a status, not a new item.** Python PEPs mark a PEP "Deferred" and keep the whole document. MADR records keep their options, pros and cons, and outcome whatever the status. *Copy:* the deferred question keeps its full shape; only its status changes.
- **A batch with one notice, each item resolved on its own.** A GitHub pull request review sends its comments as one review, with one notification. Each thread is resolved on its own, and a thread is marked "Outdated" when the line it was on changes. *Copy:* one page per deferral, each question answered and pulled on its own, and "Outdated" when its log row changes.
- **An open question blocks a named gate, not everything.** Rust RFCs merge with their unresolved questions open; those block stabilization. Kubernetes KEPs tie theirs to a milestone. Linear's "Blocked by" flag clears itself when the blocker is done. *Copy:* a question blocks its own chunk's merge, and the inbox says "blocks CH-35".
- **Status is computed.** Confluence's Decisions blueprint types status by hand, and users report that it drifts. *Copy:* compute waiting, answered, pulled, and resolved from the data.
- **A parked item needs an owner and a trigger.** NN/g on parking lots: without them, the lot becomes a graveyard. The Last Responsible Moment needs a point where it is reached. *Copy:* each Later says when to ask again: a chunk start, a date, or before a merge.

## The design

### Carry the question whole

`record` copies the source question into the new page as it was asked:
- its `type`, `options` with each `why`, `recommended` and its reason, `noPick`, `more`, `look`, pictures and compare;
- its `role`, set to Needs.

Three parts change:
- **`record`.** Left out. A pulled answer goes through the agent's decision, as it does now.
- **`showIf`.** Becomes a read-only line, "Asked after: <parent question>, answered <answer>".
- **The note left with Later.** Shown above the question as "Left for later by <name>: <note>". No length cap beyond the spec's own limits.

Where the question comes from, in order:
1. the source page's spec under `.cache/view` (on `record`);
2. the page already on the server (on `wf question publish`, which then changes only what the log row changed);
3. the log row alone, which the command says.

### One page per deferral

The questions one `record` run defers from one page become one page, `oq-<source-id>-<n>`. Each question on it has its Q-ID as its id (`q-126`), so an answer maps to its row with no lookup. A page keeps its questions; a later `record` from the same page makes a new page, and the inbox groups the two under their source.

```json
{
  "id": "oq-w-safe-38-route-1",
  "title": "Left for later from Route for the safe walk (2)",
  "template": "decision",
  "for": ["owner", "developer"],
  "from": "developer",
  "chunk": "CH-35",
  "later": {
    "source": { "id": "w-safe-38-route", "title": "Route for the safe walk", "at": "2026-12-18", "by": "gimyong" },
    "questions": { "q-126": { "needs": "developer", "blocks": "CH-35", "revisit": "" },
                   "q-127": { "needs": "owner", "blocks": "CH-35", "revisit": "" } }
  },
  "sections": [
    { "title": "Where these came from", "blocks": [
      { "type": "text", "text": "<the source page's intro>" },
      { "type": "table", "title": "Answered beside them", "columns": ["Question", "Answer", "By"], "rows": [["…", "…", "…"]] },
      { "type": "text", "text": "[Open the source page](https://asks.example.com/rumblings/ask/w-safe-38-route/)" }
    ] },
    { "title": "Questions", "blocks": [{ "type": "questions" }] }
  ],
  "questions": [
    { "id": "q-126", "text": "…", "type": "one", "role": "developer",
      "options": [{ "id": "a", "label": "…", "why": "…" }, { "id": "b", "label": "…", "why": "…" }],
      "recommended": "a", "why": "…", "more": [ … ] },
    { "id": "q-127", "text": "…", "type": "one", "role": "owner", "options": [ … ], "recommended": "b", "why": "…" }
  ]
}
```

- **`later`.** A new top-level field. The kit sets it and a spec can't, as with `asker`. The server reads it for the inbox; the page reads it for each question's labels.
- **The replies under "More asked".** The source page's replies under these questions are carried over, read-only.
- **The branch, commit, and pull request.** Come from the source page's `asker`. The publish passes `root`, so the page shows the pull request.
- **Answering.** Each question is answered on its own: a "Send" carries the questions that have an answer, and the rest keep waiting. The server already keeps each person's latest answer for each question.

### Answers back to their rows

- **`pull`.** Finds the pages from the server, not the clone's file: every `oq-` page whose `later.questions` names a Q-ID that is open in this branch's log. Any clone or worktree can then pull. The kept file only remembers what was pulled.
- **Each answer.** Goes under its own row, with the choice's label, the other text, and the note, and with `by`. A "Later again, for designer" changes the row's Needs.
- **The pulled state.** The kit tells the server which questions it pulled (`POST /__team/api/<p>/<id>/pulled`), so the page shows that state.
- **`wf question resolve`.** Tells the server. When every question on a page is resolved, the page is archived there: out of the inbox, and kept with its answers and threads. The answers brought in go with the row to the resolved log (decided 2026-12-19).

### Staying in step with the log

`record` writes a line under each new row's detail bullet: `- From the ask page w-safe-38-route, question route-a.`
- **A second `record`.** Skips a question already recorded from that page and question, so a second run changes nothing.
- **The log.** Links back to the page even with no team server.

Each question on a page keeps the hash of its row, covering its text, Needs, and detail bullets.
- **`wf question pull`.** Pulls first. It then republishes a row that changed: the reworded text, as an "Outdated" mark with the new text, and a resolved row, which closes the question. Answers already sent are never lost, because they are pulled before the change.
- **`doc:check`.** Warns, without failing, when a published question's row has changed since it was published.

### The inbox

Each `oq-` line carries labels:
- **Left for later.**
- **Where it came from:** the source page and its date.
- **Its chunk.**
- **Who it is for:** a role or a name.
- **What it blocks:** "blocks CH-35" or "blocks nothing yet".
- **Its state:** waiting, answered, pulled, resolved, or outdated.

The inbox groups the lines under their source page. The notification says "2 questions left for later, for owner" and fires only for items that are `forYou`.

### Sign-offs

Sign-offs follow the rule the docs already state, as v2.7.0 has it:
- **A row the branch raised**, new on it, moved by it, or opened again, blocks the merge, and so does **a row under the branch's chunk**, the one `--chunk` names, which `wf done chunk` passes.
- **A row under another chunk**, raised before the branch, is listed as "waits on CH-40, not this branch" and blocks nothing.
- **A branch with no base to compare and no chunk named** counts every chunk's rows, with a line saying why.

### Revisit

"Later" on the page gains "Ask again", with three choices:
- at the chunk's start (the default when the question names a chunk);
- before CH-x merges;
- on a date.

`record` writes it as the row's `Revisit when:`. `wf doc:facts status` already lists the triggers.

### Moving existing pages

- **Old `oq-q-*` pages.** Keep working: `pull` reads a page with no `later` as before, from its single `answer`.
- **Republishing an old one.** `wf question publish <Q-ID>` turns it into a one-question page of the new shape, after pulling its answer.
- **No migration command is needed.**

## Trade-offs

- **One page per deferral, not one per question.** Questions decided together are read together. The cost is a group page with mixed states. The inbox says "1 of 2 answered", and each question shows its own state.
- **A new page for a second deferral, not a growing page.** Adding questions to a published page changes its hash, which drops sent answers. A new page drops nothing, and the inbox's grouping by source joins them again.
- **The server as the second source of the context.** The log stays Markdown and doesn't hold specs. A question published from a page that is gone, with no server copy, falls back to its row and says so.
- **Sign-offs by the branch's chunk.** This lets a branch merge while a later chunk's questions are open. That is what the docs promise, and what the Rust and KEP practice does. Since v2.7.0 a branch is held by the questions it raised and its chunk's alone, and `buildOrder.ref` is gone.

## Recommendation

Build it in three steps, each tested before the next:

1. **Fixes that change no design** (built in v2.3.0):
   - `record` records before it publishes;
   - `publish` pulls before it republishes, keeps the page it published (reading the server's copy is step 2), and never publishes over a page published there again since;
   - `resolve` and `pull` act only on the page this clone published, by its hash, since two branches can give the same Q-ID (a page id that cannot collide is step 2);
   - `pull` keeps the note and the `for`;
   - `resolve` closes the page;
   - the notification's words, and `forYou` only;
   - `asker` and `root` on the publish;
   - sign-offs by the branch's chunk.
2. **The question carried whole, and one page per deferral** (built in v2.4.0):
   - `later` on the spec, the labels, and the source section;
   - `pull` finding the pages from the server;
   - the "Asked on the ask page" line, and a mark beside the source page, so `record` leaves each question once;
   - a page id of the source page and six hex of the branch, the source, and the Q-IDs, so two branches never share one;
   - a client's questions on a page of their own, which shows none of the team's answers.

   Left to step 3, with "Outdated": a page's questions marked pulled or resolved there, and a reworded row sent again. Step 2 keeps a resolved question on its page while another on it is open, and `publish` leaves a reworded question on the server as it was.
3. **Staying in step and Revisit** (built in v2.5.0):
   - each question's words kept as a digest; `doc:check` and `pull` note a reworded row, and `publish` sends its page again with the new words, marked reworded, rather than `pull` doing it unasked;
   - each question's state on the page and in the inbox: brought in, or resolved;
   - "Ask again" on Later, on every ask page: when a chunk of the build order starts, or on a day, which `doc:check` notes once it has come;
   - on this machine, with no team server: `wf question ask <Q-ID> ...` asks open questions again on a page of their own, each as it was asked, and `wf ask record` on it notes each answer under its row.

Tests cover `record` → publish → answer → pull, for one question and for a pair deferred together.

## Decisions

Decided 2026-12-19, each as recommended:

1. **The unit of a page:** one page per `record` run and source page.
2. **Sign-offs:** only the branch's chunk's questions hold its merge (built in v2.3.0).
3. **A reworded row:** "Outdated" with the new text.
4. **Revisit on Later:** "Ask again", in step 3.
