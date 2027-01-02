# A chunk's plans, its runs, and its evidence

How a chunk gets a plan when it needs one, how a run of the real thing is recorded, and how everything that shows the chunk works is gathered on one page. Design, 2026-12-31, built in v2.41.0.

The owner's calls on 2026-12-31:

- a setting has the agent plan a chunk: off, suggest, or mandatory;
- a plan's steps have IDs with no board set up, and can be put on monday;
- the evidence is put together at the end;
- all three parts below ship together;
- a chunk may have several plans and several runbooks, and so may anything else the page gathers.

## What was found first

A look at three projects on the kit, 117 done chunks, and at what others measured.

- **Risky work was planned already.** Each done chunk that moved a live system had a plan or a runbook, with nothing in the kit asking for one. No chunk that only built stories had one. The owner said on 2027-01-02 that they had asked for those plans by hand, so this says what work wants a plan, and not that an agent thinks of one.
- **No drop in rework was seen from a plan.** The planned chunks were the bigger and riskier ones, so it is no fair test. Outside, a written plan helped large changes and did nothing for small ones.
- **The records were what went missing.** 5 of 14 runbooks held a run anyone could use later, and one move's timing tables were still blank.
- **What found the faults early was trying the riskiest thing for real, small,** before the rest was built.
- **A gate on everything makes filler,** which the kit's own past shows, and a warning with no choice in it is not read.

So the plan is offered where it helps, the run has one shape, and the page says first what is missing.

## 1. The plan: `tracks.plan`

| Value | At `wf ready chunk` | At `wf done chunk` |
| --- | --- | --- |
| `off` | Nothing | Nothing |
| `suggest`, the default | With no plan and no reason, an ASK to offer one | With a plan or a runbook, an ASK whether its steps and runs are written up; with no plan and no reason, an ASK to say which it is |
| `mandatory` | FAIL with neither a plan nor a reason for none | The same FAIL, and the ASK |

- **When one helps.** The chunk changes a live system, moves data, needs someone else's hands, does what cannot easily be undone, or takes several pull requests. Its stories stay in the build order.
- **A reason passes `mandatory`.** A chunk that only builds stories needs no plan, and one line says so. The gate holds that the question was answered, not that a doc exists.
- **Only a chunk answers in writing.** A quick change and a follow-up, whose chunk is done, are asked at `wf ready`, and answer in their pull request. Never the area track.
- **The offer is made before `wf ready`,** with the chunk's other questions, so the owner is asked once.

**Where it is said.** The chunk's note, `### <chunk>` in any file beside the build order, or its row's Detail, which a chunk of no area has too. A `Plan:` and a `Runbook:` line each name one doc or several, or one a bullet; `Plan: none, <why>` says why there is none. A finished chunk's note is cut to one line and keeps these.

**Read with care.** One line may hold links, paths, or both, and may wrap; what names no doc is said, never dropped. A plan still in the template's words is no plan. A line over 2,000 characters is not read.

**Found by name.** A doc named `ch-12-<words>.md`, or `ch-12-13-<words>.md`, is a plan when its first line is `# <Title>: plan`, and a runbook when its name or first line says so. These add to the lines, and never replace them, so naming one plan hides no other. On one project this found the plans of all nine chunks that had one, and no wrong doc.

A plan `board.workItems.plans` does not list is read for its shape as a warning, and only while its chunk is open, so an upgrade fails no project.

### What changed in v2.48.0

Three chunks had met the offer by 2027-01-02. One wrote a plan, one a reason, and one nothing, with three changes to a live server, and nothing said so. The owner's calls that day:

- **Asked again at the end.** Under `suggest`, `wf done chunk` asks when nothing was written. It comes too late to plan, so the question at the start also says to write the answer before building, and that only the owner skips a plan.
- **Asked of small work too.** One project changed a live server five times in 25 on a quick change or a follow-up. Another puts each new image on its dev system by a quick change, which one runbook answers.
- **Decisions are a plan.** Six chunks had theirs approved on an ask page, which git does not hold and a clean-up removes. Its answers are logged as decisions, so a `Plan:` line may name them, one by one or as `D-APP-012 to D-APP-015`. The page's own steps are not kept, so work that needs them has a doc.
- **One place, and no setting.** Plans go in the area's `plans/`, or `docs/plans/`, and runbooks in `docs/runbooks/`. No project had wanted another place, a doc elsewhere is found as before, and half of one project's runbooks are known as runbooks only by that folder's name.
- **`suggest` stays the default.** The owner called `mandatory` too much for most work.

Left out: **a list of live paths** to ask by, which would ask of each routine deploy. **"The approach is not settled"** as a condition, since [asking.md](../../sync/workflow/asking.md#when-to-ask) already takes that to the owner. **"The chunk has no story",** since 94 of one project's 209 done chunks had none, and most were restyles.

### What changed in v2.49.0

One chunk of a live server had its plan written in the wrong folder, with no phase, step, or ID, and was built from it. `wf ready chunk` had named the folder and the section to read. The agent copied the place and the shape of the chunk before, and nothing said so after: `wf plan` ended well, and `wf doc:check` was silent.

- **A plan is looked at once it is there.** `wf ready chunk` runs before the plan is written, so its words alone cannot hold it. `wf plan`, `wf ready chunk`, `wf done chunk`, and `wf doc:check` now say when an open chunk's plan is outside a `plans/` folder, or has no steps.
- **A warning, under `mandatory` too.** `suggest` stays the default, and the gate still holds only that the question was answered. `wf plan` alone ends with 1, as it does for any fault in a plan.
- **Any area's `plans/`, or `docs/plans/`, will do,** since a plan may be of several areas. One `board.workItems.plans` lists is where the project chose.
- **Never a finished chunk's,** so an upgrade asks for no move. `wf done chunk` still says it of the chunk it closes, whose row may be in the done list by then. A doc a `Plan:` line names that is neither titled as a plan nor named after the chunk, such as a design, is left alone.
- **The shape is held only where it is needed.** No ID, link, backtick, or path in a step, a lead of one sentence, and no column of its own are rules for what a client reads, and were asked of every plan: one that no client saw had 20 warnings, nearly all for these. They now hold for a plan the board lists, and for `--paste`. Any other is held to its phases, and its steps' ID, number, Who, and Status.
- **Any plan can go on the board later.** The owner's call on 2027-01-02: a plan no client sees may have to be shown once a board is set up. So both are read the same way: every table of steps in a phase, which the board read only the first of, with the team's own columns, and a step or a chunk under Unblocks, left off the board and noted. Two things are left to change: notes that stand before a phase's steps move after them, and words a client should not read are said another way. A script does neither, since a step with its command taken out would say nothing. `wf plan` counts them from the start, and `--paste` lists them. One real plan went from 17 faults on the board to 8, all of them words.
- **What a page hides stays hidden.** The board's reader now takes in all of a phase, so what is in a comment or a code block is not read, and one that never ends is a fault. What could hide in another way, such as in a tag, is refused in the client's words, never sent. A phase ends at the next heading of its level or above, however it is written.
- **One paragraph before the steps, for the client.** A plan could have sent its first paragraph and left the rest to the team, and was built so at first. Which paragraph is the client's is then a guess, and a comment or a link's definition before the lead was sent in its place. So more than one is refused, as before, and the team's text goes after the steps.
- **No step is lost unsaid.** A table that is not read as steps is named, and so is any other row with a step ID that is no step of the plan, however its table is written.
- **A step ID is one plan's, before the board too.** Two plans with the same IDs could not both be listed later, and a plan begun as a copy of another has them. An open chunk's plan is warned of it.
- **The template shows its free sections.** It had none but "Where we are", so it read as if a plan were only its steps. What was found, how it works, risks, and what is left out are the ones real plans had added.

## 2. IDs, and monday, with no board set up

A step's `W-` ID never needed the board: `wf id next work <area>` reserves one, and `wf id` finds it. What was missing was a way to see a plan, and to take its steps elsewhere, without one.

`wf plan <chunk or path>` prints a plan's steps, where each stands, and what is wrong in its shape. With `--paste` it prints rows, Step, ID, Status, and Who, with a tab between.

- **Only what a client may read,** and nothing while a cell holds what the board refuses, a hidden character, or a formula.
- **One plan at a time,** since each numbers its steps from 1.1 and is a group of its own.
- **Never a plan the board sync writes,** or the client would see each step twice.

## 3. A run's record

One table, in a runbook or a plan, under `## Runs`:

| Date | Where | Tried | What happened | Differed |
| --- | --- | --- | --- | --- |
| 2026-12-31 | drill | Restored last night's backup | Back in 14 minutes, every table there | Step 3 needed a second login |

- **Where** is `live`, `test`, or `drill`, as a live check's is.
- **A runbook several chunks follow** holds all their runs, so a row that names only another chunk is left to that one.
- **An older record in its own shape is left alone.** `wf doc:check` warns only in a table with these five columns, and the page links the other kind by its heading.

## 4. The page: `wf evidence --chunk <id>`

It writes `.cache/evidence/<chunk>.md`, which git ignores, and prints its top. It is built from the repository each time, so it cannot go out of date, and nothing reads it back. It is no gate.

Its top is for a person who is no developer: the chunk's sentence for the client, a plain sentence for each part, and what is still missing. The tables come after it, for the team.

| Part | From | Missing when |
| --- | --- | --- |
| Checks | The proof file: each line, walk, sentence, and bypass; with no test-data spec, the code too, as below | A line is unproven, disputed, or waits for a person; a done chunk's was never written |
| Runs | The chunk's runbooks and plans, rows elsewhere that name it, and live checks | A row has a blank; a done chunk's runbook has no run |
| Code review | The ledger files its pull requests added, and each finding's status now | A finding is open and not put off, or no review ran |
| Screens | The screen lists | No check opens a done chunk's frame |
| Plans | Each plan, with its own count | A step of a done or waiting chunk says Now, Next, or Waiting |
| Pull requests | The `Track:` lines on the base branch, as far as this branch has it | Never |
| Questions | The open log, and the tables in its merged pull requests | One is open |
| Client feedback | The feedback log | A point on its stories has no decision |

- **How much of each part,** since v2.46.0, by two lists. `tracks.evidence.full` names the parts with all their tables; any other is its sentence at the top. `tracks.evidence.leaveOut` names those not shown at all, and wins.
  - **The code review is a summary by default:** the reviews that ran, a count of the findings by severity, and each one still to settle. Most of a finished chunk's findings are low and put off, so their table was the longest on the page and said the least.
  - **What is left to do stays listed** under "Still missing" whatever they say. A part left out is named, with what is nobody's to do but may not go unsaid: a bypassed check, a pull request with no review, findings put off, and what is not known.
  - **Two lists, not a setting for each part.** Eight more settings would fill the settings page and the upgrade's message.
  - **Either list may be empty.** On the settings page an emptied setting goes back to its default, which here would bring back what the person just took out, so for these two none is a value of its own (`MAY_BE_EMPTY` in `features/config/lib/config.mjs`).
- **Plain words for every line,** since v2.45.0. The last column of the checks was filled from the client's sentences alone, so it was blank without a board and test data, and for a line signed off or left to a later chunk. Each line now says how it was checked in the words the client's board uses (`features/proof/lib/said.mjs`), whatever is on. It is headed "What the client reads" only while the board shows them. A chunk whose file was never written says "Not known", never that nothing checked it.
- **Checks with no test-data spec,** or with testdata off, since v2.44.0. Such a project's file is new, and its chunk end only warns, so the page does not rest on it alone.
  - An open chunk, and one closed on this branch, is read from the code as it is now. Where the file lacks a line or says otherwise, the page asks for `wf done chunk` again. A test that only moved asks for nothing.
  - A chunk closed on the base is read from its file. A line its file says nothing shows counts once a test in the code names it, or the file of another chunk of its story shows it, as on the board: lanes are merged one after the other, and nothing runs the first again. A line its file left to a walk, or to another chunk, gives way to one that shows it, or to the word of the chunk it was left to, and never to a file that shows nothing. A line its file says was shown, and nothing shows any more, is missing, as the follow-up's gate holds it; the count stays as the file has it. With no file it says "Not known", and nothing is missing for it.
- **Why the review is read at the merge.** A ledger file says its branch and not its chunk, and `wf ledger prune` folds old ones by the week. The commit that added the file has the chunk on its `Track:` line.
- **A practice is not a try.** The top counts `live`, `test`, and `drill` apart, and gives what differed in the last run in its own words, so a run that failed never reads as one that worked.
- **Not known is not missing.** Records began at different times. A chunk from before the `Track:` line says "Not known", never that nothing was done.
- **A chunk in lanes** gets a page for each lane, and one over them all.
- **Each feature gives its own part,** through the hook `evidence.mjs`, so a part is there while its feature is on. The always-on parts are built in `features/tracks/lib/evidence.mjs`, so a bypass shows with test data off. The reader of the `Track:` lines moved from the board to `features/git/lib/prs.mjs`.

## What is not built

- **No gate on a run's record.** The kit cannot tell that a chunk changed a live system, and a deploy often comes after the merge.
- **No commit of the page.** A copy goes stale the day after.
- **No word on a plan's quality.** The gate sees a doc, not whether it is any good.
- **No end-to-end test runs.** Their log names areas and journeys, not chunks; what they find is in the ledger, which the page has.
- **CI and deploy links, and `wf done chunk`'s own results,** come next.

After ten chunks with the setting on, compare them with the ten before, and drop the setting if nothing got better.
