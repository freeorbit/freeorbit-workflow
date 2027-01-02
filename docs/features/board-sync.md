# Board sync design

How the kit shows a project's stories on a monday.com board for its client: the design `wf board` was built from, from v0.32.0, kept current with it. The kit's developers read it; the steps to turn it on are under Token and where sync runs, below.

## Direction

The repo is the source of truth, and the board only shows it.

- **One way.** `wf board sync` pushes stories to the board. Nothing on the board edits a story, a chunk, or a status.
- **Client comments come back as feedback.** Each thing a comment asks becomes a row of [the feedback log](#the-feedback-log), and an open question where the team must decide, `From` `client (monday)`. It never edits the story.
- **Nothing is deleted.** A story marked Removed in its story file moves to a "Retired" group, with its item kept.
- **A removed line is left out.** An acceptance line marked Removed keeps its place in the story file, so no line's ID moves, and the pinned comment shows only the lines still promised.

## The board

One item per story, grouped the way the story file groups them.

- **Item.** Named `<ID> · <title>`, such as `APP-01 · Sign in with work email and password`.
- **Group.** The area and the story file's `##` heading, such as `App · Sign in`. Retired items sit in "Retired".
- **Views.** Two, which `wf board setup --create` makes, each a table grouped by its column: Build and Client review. monday's API makes no Kanban, so a Kanban of each is added by hand once. The product is monday Work Management, so there are no native sprints; the chunk column stands in for one.

| Column | Type | From |
| --- | --- | --- |
| Story ID | Text | The story heading's ID; how sync finds the item |
| Area | Text | The area's id |
| Build | Status | The build order, below; its last step is Built, not Done |
| Chunk | Text | The chunk rows that list the story, such as `CH-01-fe, CH-01-be` |
| Story | Long text | The "As a…" sentence only, so it reads on the Kanban card |
| PR | Link | The pull request of the story's lane finished last, as in [PR links](#pr-links) |
| Owner | People | Assigned by hand on the board. `wf board setup` makes it, and sync never reads or writes it on a story. On a work item it is sync's, as in [Work items](#work-items) |
| Client review | Status | The client's and the team's say, as in [Client review](#client-review). `wf board setup` makes it once, and sync never reads or writes it |
| Frames | File | Every frame picture whose screen-list row names the story, in order, as in [Frames](#frames). Sync owns it, while `board.show.frames` is on |
| Built screens | File | The built app's picture of each screen-list row naming the story, once its Build is Built, as in [Built screens](#built-screens). Sync owns it, while `board.show.screenshots` is on |

### Client review

Build says what the repo knows: whether a story is built. Whether the client accepts it is theirs to say, so it has a column of its own.

- **Made once.** `wf board setup --create` makes it with starter labels, `board.reviewLabels`: Not ready, Ready for review, Approved (marked done), and Changes requested.
- **Then the people's.** Setup checks only that it is there and is a status column. The team and the client add labels as they need, and setup never checks them.
- **Never synced.** Sync never reads or writes it, not even a starting value, and a missing one never stops a sync, as with Owner.

### Acceptance comment

The acceptance lines go in the item's first comment, pinned, where a list reads better than a text column.

- **Shape.** The bot's line to readers in a quote block starting with 🤖, a bold "Acceptance criteria" heading, the "As a…" sentence, then one bullet per acceptance line, as written; with `board.proof` on, each line is laid out as in [How each line was checked](#how-each-line-was-checked).
  - The owner chose the quote block from three styles tried on the test board on 2026-11-11.
  - Sync compares the comment's words and its tags, without their attributes, so a new layout with the same words still reaches the board.
  - Its words are monday's `text_body`, plain text that holds `<type>` literally, against our HTML with its tags gone and then its entities decoded, so an escaped `&lt;type&gt;` compares equal.
  - Code in a story goes as its plain words: monday keeps `<strong>`, `<b>`, `<em>`, nested lists, `<pre>`, and the quote block, and drops `<code>`, keeping its words (Atlas NX's board and a probe, 2026-11-20). Sent with `<code>`, the six INF stories with a backtick never matched, and were planned for an edit on every run.
  - monday ignores an edit that leaves what it keeps unchanged, with no error and no new `edited_at`. So once every change is written, sync reads back each comment it posted or edited, in batches, again while monday's reads catch up, and one monday did not keep as sent is a problem: sync exits 1 naming it and whether its words or its layout differ, instead of saying it synced.
- **The line to readers.** "I'm Orbit, and I keep this list matched to the project's records. Edits here get replaced, so for a question or a change, just reply below and the team will pick it up." The name is `board.bot.name`.
- **Pinned.** `pin_to_top` keeps it above every client comment.
- **Kept current.** Sync finds it as the bot's top-level comment with a line that is the heading, "Acceptance criteria" or the older "🤖 Acceptance criteria", and changes it with `edit_update` only when the lines differ, so a story change never posts a new comment.
- **Replies are feedback.** A guest's reply under it counts as a client comment, the same as one on the item.

### Pull requests

With `board.show.pullRequests` on, the pinned comment ends with every pull request of the story's chunks, so a reviewer or the client can reach all of its work: the build, the review's fixes, and the follow-ups after the chunk was done.

- **Shape.** A bold "Pull requests" heading, then a bullet per chunk, each number a link, and the one that closed the chunk marked "(closed it)": `CH-12: #101, #104, #107 (closed it)`. Each lane has its own line. A chunk with none is left out.
- **From the Track: line.** Each squash commit on the checked-out branch's first-parent history whose body says `Track: chunk <id>` adds its number to each chunk it names, read in one `git log`. A merged branch's own commits are not read. The pull-request skill merges with the body, so the line reaches `main` ([branches.md](../../sync/workflow/branches.md)).
- **Older ones, by branch name.** A pull request merged up to the first Track: commit's day is found by its branch's name, at its start or after a slash, then a hyphen or its end:
  - `chunk-<id>` or the id itself, such as `chunk-ch-35` or `ch-35`;
  - for a CH- chunk, `chunk-<number>` too, so `app/chunk-21-scan` is CH-21 and never CH-2;
  - a bare number, such as 36, only as `chunk-36`.
- **One search.** Sync asks GitHub through `gh`, oldest first, at most ten pages of a hundred and a minute in all.
  - In CI the board-sync workflow gives `gh` the job's own token, with `pull-requests: read`, while the switch is on.
  - Under `branches.pattern`, a branch need not name its chunk, so none is read this way.
- **When the older ones cannot be read**, the list says so: "Older pull requests are listed only by the one that closed each chunk." Plan prints why.
  - No `gh`, no sign-in, a search that fails or runs long, or more than a thousand: a comment already on the board keeps its list, so it does not flip back and forth with `gh`.
  - A repository not on github.com, or `branches.pattern`: no run can read them, so each list carries the line.
- **Edits.** A pull request merged for one of a story's chunks, open or done, edits its pinned comment on the next sync. The links go as `<a>`, compared by their tags without attributes; monday keeping them is not yet tried on a board, so sync's read-back says so if it changes them.

### How each line was checked

With `board.proof` on, the pinned comment says under each of the story's acceptance lines how it was checked, from the proof files `wf done chunk` commits for its chunks ([story-proof.md](story-proof.md)).

- **Shape.** The criteria as a plain list, just as with `board.proof` off, so they copy out clean. Then a bold "How it was checked: 5 of 6", counting the lines checked by a test or by hand, and a list of each line again: its mark, its words in bold, and how it was checked as its points. The count says no more than that, since each line says where it stands.
  - Before v2.43.0 it was one list, with how as each line's last point, and the two blended together. The owner chose this on 2027-01-01, from samples on a private test board.
  - `board.proofLayout` picks another: `"list"` is one list, each line once, in bold, with its sub-points and then how; `"quoted"` is that with how in a quote block, which monday shows grey and italic.
  - `board.proofMarks` picks the marks: `"color"`, thin, as below; `"plain"`, the thin ones as the text is; or `"none"`. Each goes with each layout.
  - A change to either edits each pinned comment it changes on the next sync.
  - monday kept every pairing as sent on that board, a `<span>`'s colour too, and it drops `<font>`. A colour it dropped would not be noticed: attributes are not compared.
  - With `board.proof` off, or while no file names one of the story's lines, the criteria stay a plain list.
  - Green ✓ "Automated test: We used a code twice. The second time, it was refused.", with `"steps"`; else "Checked by an automated test."; or "Sam, the owner, checked this by hand on 20 Dec.", for a walk
  - Green ✓ "Covered by an automated test." in a chunk whose full check was bypassed, with no sentence, so the client is not told it passed
  - Amber … "Not checked yet: planned for a later part of the work.", while the chunk its proof was left to is open; or "Waiting for someone to check it by hand."
  - Red ↻ "Being looked at again: a check and the line disagree.", or an objection on the sign-off page, said with who objected.
  - – "No separate check for this one. We focus our checks on the points with the most risk.", for a line the proof file says was not checked, since nobody marked it high-risk, once every chunk of the story is done. It never says "low risk", which nobody decided.
  - ○ "Not checked on its own.", for a line no file names, since nobody chose anything; "Not checked yet." for one nothing proved, as warn mode lets through, one left to a chunk no longer open, one marked high-risk after its chunk was done, or one not checked so far while another chunk of the story is open.
- **`"summary"` or `"steps"`.** Steps adds the sentence written for the client on what the line's tests tried, from the file whose row counts, and the walk's note. A test's name never goes: it is the team's.
- **A live check,** with `"steps"`, is one more point under the line: "Tried on a test system on 31 Dec 2026: We asked for a code with a real email. It arrived, and signed us in.", or "on the live system", or "in a practice run" ([story-proof.md](story-proof.md#7-a-live-check)). It shows a line's newest across its chunks' files, and none while the line is disputed. It changes no mark and no count, so above one, "Not checked yet." reads "Not fully checked yet.", and a line with no check by choice reads "No separate check for this one, but we have tried it.", and one waiting for a walk reads "Not fully checked yet: someone still has to check it by hand and sign it off."
- **Only plain words.** A sentence, a live check, a walk's note, and a walker's name each pass the same check as a work item's text, no ID, link, backtick, or path, and hold no code (a tag, a call, a brace, camelCase, PascalCase, snake_case, or `auth.login`, since the proof file turned backticks into quotes), lane, email address, or phone number; one that fails is left out, so the line reads "Checked by an automated test." or "Checked by hand". A sentence marked `REREAD:`, or written before its line was reworded, is left out too. A walker's name goes only when `people` lists them; else the role alone, such as "the designer".
- **With no test-data spec,** or testdata off, since v2.44.0, the files are written by the plain rules ([story-proof.md](story-proof.md#8-with-no-test-data-spec)), and three things differ here.
  - A line's latest sign-off counts in whichever chunk of the story it was given: a done one over any row but a test's, and an objection over every row.
  - A line nothing shows reads "Not checked on its own." once every chunk of the story is done, unless it is high-risk. No one chose to leave it out, and a finished story full of "Not checked yet." would say that work is still to come.
  - A row that shows nothing gives way to a test that names the line in the code now, as when two lanes are built side by side. It takes back no walk, and no line left to a chunk other than its own. The file of a chunk the line was left to speaks for it too. The evidence page reads both the same way (`features/proof/lib/files.mjs`).
- **From committed files.** Only a proof file git tracks is read. The story's done lanes are read in the done list's order, then its open ones, so a later lane's row for a line replaces an earlier one's. A story no file names shows no part, and `wf board plan` and `sync` print one line naming the built ones, a file with only walks counting as none.
- **Walks.** A line's latest walk counts for its row when it is in the same lane's file or a later one; a row that says the line was walked takes it from any. It counts over a row that says not checked, as when the line had no `walk` row in the proof table. An objection that late stands over a test too.
- **Who walked it.** A walker `people` lists shows by name and first role, "Sam, the owner", or by name alone with no role; one it does not list, by the role alone when the walk keeps one.
- **The delivery note** adds "The pinned comment says whether each point was checked, and how." before its last line.
- **Edits.** A chunk's proof file changes the comments of its stories on the next sync, as a pull request's merge does.

## Trial

A run on 2026-11-10 against a throwaway board, as the owner's own token, at API version `2026-10`, the current one.

| Question | Finding |
| --- | --- |
| Plan tier | `pro`, from `account { tier }`<br>• `account { plan }` is null for a non-admin, so read `tier` |
| Guest access | Works on this account: `users(kind: guests)` lists two, each with `kind` `guest`<br>• Guests reach only a shareable board (`board_kind` `share`); the test board is `public` |
| Long text | 2,000 characters, counted as code points<br>• Longer text is cut to 2,000 with no error<br>• APP-01, the longest story, is 1,581 and came back exact, line breaks kept |
| Columns | `create_column` made each with a chosen id: `story_id`, `area`, `chunk`, `story`, `pr`, `wf_status`<br>• Status labels come from `defaults` |
| Item | `create_item` with all columns at once, then `change_multiple_column_values` to update |
| Find by Story ID | `items_page_by_column_values` on `story_id` found the item, with its group and columns |
| Replies | `create_update` with `parent_id` posts a reply; `updates { creator { kind } replies { … } }` reads them back |
| Acceptance comment | An HTML `create_update` shows a bold heading and a real bulleted list<br>• `pin_to_top` pinned it, and `edit_update` changed it in place<br>• APP-01's came to 1,800 bytes; a comment's own limit was not found |
| Rate limits | `ratelimit` and `ratelimit-policy` headers: 3,335 requests a minute, 200 at once, 10,000,000 complexity a minute<br>• The `complexity` field gives each query's cost |

- **The bot is the owner.** With a personal token, the bot's reply has the owner as creator, `kind` `member`. Feedback cannot tell the bot by its creator, so a comment is handled when a reply under it starts with the 🤖 marker.
- **A client comment is a guest's.** `creator { kind }` is `guest` for a client and `member` for the team, so the team's own comments are never logged as client questions, with three exceptions:
  - A member's reply in a thread where the bot asked one of the team's questions is the answer to it. The owner often holds the answer (Atlas NX, 2026-11-16).
  - A member's comment that starts with the bot's name and a colon or a comma, in any case, such as `Orbit: the client said on the call…` or `Orbit, please add…`, is for the repo: a client's words relayed from a call or an email, or a client's founder who is a member writing to it. Not `@Orbit`, which opens monday's mentions, and the bot is no monday user. A comma counts from v2.20.0: founders wrote `Orbit,` and every such comment was skipped.
  - Every comment of a person whose email `board.readFrom` lists, whatever it starts with. A client's founder may be a member, not a guest, and write to the bot without its name. The match is on `creator { email }`, which the read asks monday for only by `wf board feedback` and `reply`, and only while the list names someone; never on the name, which a person sets. The email is not passed on to the brief or the lines.
- **An unknown label fails loudly.** With `create_labels_if_missing: false`, a label the column lacks is a `ColumnValueException` listing the labels it has. Sync always sends that flag, so the board's labels stay the config's.
- **Errors come back as HTTP 200.** A failed call has a 200 status and an `errors` list, so the client checks the body, not the status.
- **A column update is costly.** Each `change_multiple_column_values` cost about 30,000 complexity, so a minute holds about 330. A project's stories fit, but sync sends only the items that changed.
- **No Kanban from the API.** `create_view` offers table, form, dashboard, and app views (checked again 2026-11-11). `create_view_table` takes `settings.group_by.conditions`, so setup makes the Build and Client review views as tables grouped by their columns, and a Kanban is made by hand once. `wf board setup` only checks it is there.
- **The done label.** A new status column marks label 1 as done (`done_colors`). `wf board setup` marks each status column's last label done: `board.statuses.done` (Built) on Build, and `board.reviewDone` on Client review. A board set up before v0.35.0 has Done there, renamed in place.

## Status

A story's status comes from the build order: once any of its lanes has started, it is In progress until every lane is done.

| Status | When |
| --- | --- |
| Drafting | The area's Stories step in the Areas table is not Done |
| Backlog | No chunk row, open or done, lists the story |
| Planned | Every row that lists it is Not started |
| In progress | A row has started or finished, and another is In progress or Not started |
| Checking | Every row is Waiting or done, and one is Waiting |
| Built | Every row that lists it is in `chunks-done.md`. Whether the client approves is Client review's, not this |

- **Started means In progress.** A story in `CH-01-fe` (done) and `CH-01-be` (Not started) is In progress, since work on it is under way.
- **Planned means no lane has started.** A story moves out of Planned when its first lane does.
- **The reader.** `chunkRows()` and `areaRows()` in `features/docs/lib/shape.mjs` already read these tables. A new story reader adds each story's title, `##` group, text, and Removed note, which nothing reads today.

## Commands

All in the core plugin, beside `wf question` and `wf decision`.

| Command | What it does |
| --- | --- |
| `wf board plan` | A dry run: each item it would create, change, or retire, with the fields that differ, and each acceptance comment, delivery note, restyled note, and client question it would post or edit. Needs the token to read the board, never to write |
| `wf board sync` | Finds each item by its Story ID column and writes only the fields that changed. Runs in CI on every merge to `main` |
| `wf board setup [--create]` | Checks the board's columns and status labels against the config; with `--create`, it creates what is missing |
| `wf board read` | Drafts the comments that wait with the blind reader, run with no tools, and prints the points that pass their checks, as in [The feedback log](#the-feedback-log) |
| `wf board log` | Lists the log's rows, by story, area, client, day, type, or outcome. Reads no board |
| `wf board log add <id> …` | Logs the points `read` printed, and adds each question to the open questions log |
| `wf board log write <id> <type> "<what they ask>"` | Logs a point in the words of a person who read the comment on the board, for one the reader could not draft |
| `wf board log set <id>.<n> <outcome>` | Sets what came of a row |
| `wf board log due` | Lists the requests that are finished or answered and not closed, as in [Closing the loop](#closing-the-loop) |
| `wf board mail <file> --from <client>` | Drafts a client's email from its file, as in [Email](#email). `--story` names its story, and `--again` reads one logged before |
| `wf board mail --answer <id> --text <file>` | Checks an answer's words and prints them, for a person to send |
| `wf board feedback [--json]` | Lists the client's comments that wait, and apart, those edited after they were logged |
| `--story <ID> --area <id> --from <client> --since <day>` | On `read`, `feedback`, and `log`: only the stories, work items, areas, and clients named, each as often as needed, and words changed on that day or after, with a count of what is left out. A name the config or the board lacks is an error |
| `wf board read --again` | Reads the comments already handled too, with a story, an area, a client, or a day named: the Q-IDs, the day, and whether one may have been missed |
| `wf board feedback --brief` | Writes the same comments, with the config's role names and the board's story IDs, to `.cache/board/feedback.json` for the blind `feedback-reader` agent, and prints only what is not their words: IDs, stories, whether a guest or the team wrote each, and the counts. No item's name is printed, since a guest can change it |
| `wf board drafts <file>` | Checks the reader's drafts against their shapes and prints each as a line, or every problem. Reads no board |
| `wf board reply <id> <Q-ID ...>` | Posts the bot's reply naming the open questions a comment was logged as, in its thread. Refuses a Q-ID not in the open questions log |
| `wf board reply <id> --noted` | Posts the bot's "noted" reply to a comment that needs no question, so it stops showing as new |
| `wf board reply <id> --answered <Q-ID>` | Posts the bot's thanks to a client's answer to one of the team's questions |
| `wf board reply <id> … -- <id> …` | Several replies in one batch, each checked before the first is posted |
| `wf board reply --again <id> …` | The same, for a comment already handled too |
| `wf board reply <id>,<id> …` | One reply to several comments of one thread |
| `wf board reply <id> [Q-ID …] --text <file>` | Shows a reply in words of its own, and posts it when run again with `--write <code>`, as in [Written words](#written-words) |
| `wf board reply --edit <id> --text <file>` | The same, for a reply the bot already gave, changed in place |
| `wf board post <ID> --text <file>` | The same, for a new comment on a story or a work item |

- **One batch, one full reply an item.** monday's reads lag its writes, so separate calls could each give an item the full first reply. A batch knows what it posted, and gives the rest on that item the short form.

- **The `board-feedback` skill.** Run only as `/board-feedback`, since it posts to the client.
  - The session that runs it holds Bash and edits, so it never reads the comments (SB-3, SEC-MODEL). The board feature's `feedback-reader` agent (`features/board/agents/`) does: it reads only `.cache/board/feedback.json`, the guard refuses it every other file and tool, and it returns one draft a comment as JSON.
  - From v2.26.0 `wf board read` runs the same prompt itself, so the reader's reply never passes through the session either. The agent stays for a computer where `claude` cannot be run.
  - Each comment is drafted as points, checked against their shape, the config's roles, the board's story IDs, and the open questions, before anything is logged or posted (`features/board/lib/points.mjs`).
  - It shows the whole batch in chat, and on a yes runs one `wf board log add`, then one `wf board reply` with every reply.
- **Finding feedback.** A comment, or a reply under the acceptance comment, is a client's when its creator's `kind` is `guest`, as the trial showed. A member's counts on the three exceptions above, marked `from: team`, and gets the bot's team wording: "logged as", "noted", or "noted as the team's answer to".
  - monday's threads are one level deep, so a comment is handled when a bot reply sits in its thread after it. A later guest comment there is new again.
  - A comment whose `edited_at` is after the last bot reply in its thread is listed as edited, with the Q-IDs its replies named, until a reply follows the edit. It is never logged twice. Not `updated_at`, which monday moves for a reply under the comment too: on a live board, all 65 comments with replies had it at or after their last reply, so a comment read as edited once the bot answered it (2026-12-22).
- **One reply handles the thread's comments before it.** So `wf board reply` refuses a batch that leaves out a waiting comment in a thread it replies in, and one never shown by `wf board feedback` in this checkout or changed since: `.cache/board/read.json` keeps each comment's ID and version, none of its words. When monday stops a batch partway, it names the reply to look for and the command for either case, with `--again`, since their thread may read as handled. After a batch, stopped or not, it reads those items once more, and names a comment that came meanwhile.
- **A client or a day splits a thread.** A story or an area takes whole threads, since a thread sits on one item. A client or a day may take part of one, and the reply to that part would hide the rest; with the feedback log the rest goes on waiting, since each comment has a row of its own, or the reply is refused. The whole board is read and narrowed after (`features/board/lib/scope.mjs`), since a guest can edit the Area column and a work item has none.
- **Looking again.** A comment with rows in the log is shown with them. For one from before the log, what was done is read from the thread: the bot replies from the first after the comment up to the next comment. Comments that share those replies share their Q-IDs, and fewer replies than comments is marked `missed`. Q-IDs named further down are listed apart, since a second reply always lands at the end. A second reply makes the count come right, so one to an edited comment must name each `missed` comment in its thread too, and one to a handled comment names them in a note: it may be the missed one's first.
  - Over several stories one run lists 50 handled comments at most, about what the reader takes in one read, and past that names each story with its count.

### Frames

Each story's item holds the design frames that show it, so the client sees the screens beside the story.

- **Which.** Every row of a screens.md table headed Frame whose Stories name the story, in screen-list order. A table headed Screen has no picture.
- **The picture.** `<design.review>/<area>/<section>/<frame>.png`, found under its area. Only a .png inside `design.review` is read, never through a link, and one over `board.frameMaxBytes` is skipped with a note.
- **Kept in step.** Each upload is named `<frame>.<sha8>.png`, from the picture's sha256. When the names on the item differ from the wanted ones, in set, order, or content, sync clears the column and uploads the set again.
- **In plan.** `frames  APP-01 3 to upload (sign-in, sign-in-wait, home)`, `frames  APP-02 clear` when no frame names it any more, and a `skip` note for a frame with no picture.
- **Cost.** An upload took 2 to 3 seconds and about 100,000 complexity on 2026-11-11, so about 100 a minute; a clear, 30,000. monday removes cleared files from the item.

### Built screens

Once a story is Built, its item also holds the built app's screens that show it, so the client sees what was made beside what was drawn.

- **Which.** Every screen-list row whose Stories name the story, Frame and Screen rows, in screen-list order. `board.screenshots.rows` `"framed"` keeps Frame rows only, if a story's count grows too long.
- **When.** Only while the story's Build is Built. A story not Built shows none, and one that held some, such as a reopened chunk's, is cleared.
- **The picture.** `<design.built>/<area>/<screen>.png`, committed, so CI's board sync can upload it. Only a .png inside `design.built` is read, never through a link, and `board.frameMaxBytes` applies.
- **Where it comes from.** `wf screens --accept` copies each screen's Default picture from that run, `<screen>-wide-default.png`, while the board shows screenshots.
  - Only screens shot in that run are copied, so the others keep their last accepted picture.
  - A screen no longer on the screen list, or no longer picked by `rows`, has its picture removed.
  - The pictures show synthetic test data only, as every screen run does.
- **Kept in step.** As with frames: `<screen>.<sha8>.png` names, and clear-and-upload on any difference. Plan says `screenshots APP-01 3 to upload (sign-in, home, deep-link)`, `screenshots APP-02 clear`, and a `skip` note for a row with no picture.

### Delivery notes and client questions

Sync speaks for the team on two more things, each on its `board.show` switch.

- **Delivery notes.** When a story's Build first reaches Built, sync posts a note on its item with the For the client sentences of its done chunks, deduped, in order.
  - Each chunk's sentence is the done list's "For the client" cell, written at chunk end. An empty cell, as on chunks done before v0.36.0, announces nothing.
  - The note ends with its chunks, such as "(CH-01)", so each is announced once, and a story a later chunk builds again gets a note for that chunk alone.
- **Client questions.** An open question whose Needs is `client` is asked once on each story its Story cell names, found again by its Q-ID. One with Story `none` is not posted; plan says so.
  - A guest's reply in that thread is listed by `wf board feedback` as the answer to its Q-ID, and the skill suggests resolving the question, not a new row.
  - A client question never holds a merge: `wf signoffs` skips it.
- **In plan.** `note    APP-01 delivered (CH-01)` and `ask     APP-02 Q-012`, then sync posts them after each item's own changes.

### The bot

The bot posts with the owner's token, so it signs as a helper of its own, friendly, in the background, and polite.

- **Its name.** `board.bot.name`, "Orbit" by default, in every reply and the pinned comment's line.
- **Logged.** "🤖 Hi, I'm Orbit. Thanks for raising this! I've added it to the project's list as Q-012, and someone from the team will reply here soon."
- **Noted.** "🤖 Orbit here. Thanks, the team has seen this. Nothing to add to the list for this one, but every comment gets read."
- **Built.** "🤖 Hi, I'm Orbit. Good news: this story is built." Then the story's For the client sentences, "Have a look, and set Client review when you're ready.", and its chunks, such as "(CH-01)".
- **Asking.** "🤖 Hi, I'm Orbit. The team has a question for you (Q-012): <question> Just reply here."
- **Thanks for an answer.** "🤖 Orbit: thanks! Your answer to Q-012 is with the team."
- **Short after the first.** Those are its first word on an item. Once the item holds anything from Orbit but the pinned comment, a reply, a note, or a question, later ones there are short, so a busy item is not flooded:
  - Logged: "🤖 Orbit: thanks! Logged as Q-013, the team will reply here."
  - Noted: "🤖 Orbit: thanks, the team has seen this."
  - Built: "🤖 Orbit: built!" Then the sentences, "Set Client review when you're ready.", and the chunks.
  - Asking: "🤖 Orbit: a question from the team (Q-012): <question> Just reply here."
  - It is worked out from the board each run, with no state in the repo, and a second item's first word is full again.
- **Quiet.** Its replies and delivery notes sit in a quote block, which monday shows grey and italic, like the pinned comment's line. Only a question to the client is plain, so it stands out and gets answered.
  - A delivery note posted plain, before v0.36.1, is edited into the quote in place, its words kept, found by its chunks; plan shows `note    APP-01 restyle delivered (CH-01)`.
- **One place.** All of its words are in the kit's `features/board/lib/voice.mjs`, with tests, but for how a line was checked, which a chunk's evidence page says too: `features/proof/lib/said.mjs`.
- **Found by its marker, not its words.** A bot reply is one by the token's user that starts with 🤖, and the pinned comment is the bot's comment with the heading line. So the wording can change without breaking either.
- **Testing.** Each command takes an injected `fetch`, as `wf doctor` takes an injected `gh`, so tests run on fixture Markdown and recorded responses, never the network.

### The feedback log

One real run turned 88 of 89 comments into open questions, most of them requests for a change reworded as "Should…?" (2026-12-21). So from v2.26.0 each thing a comment asks is a row of its own in `logs.feedback`, under its story:

```markdown
| Source | Said | From | Type | What they ask | Outcome | Led to |
| --- | --- | --- | --- | --- | --- | --- |
| monday 1234567.1 | 2026-12-22T10:05:12Z | client (acme, monday) | change | Show the minutes left in the lockout message. | planned | CH-12 |
```

- **Source** is the comment's ID, or an email's, and the point's number, which is all the ID a row needs: no other branch makes the same one for another comment.
- **Type** is change, fault, question, answer, approval, information, or note, for a comment that asks for nothing.
- **Outcome** is new, asked, planned, done, declined, later, noted, or same. `Led to` names what it led to, and doc:check holds what each outcome must name.
- **What they ask** is in the reader's words, at most 40, since later sessions read this file (SEC-MODEL). The check refuses twenty of the comment's words in a row, its author's full name, links, and addresses. A shorter phrase of the client's, or a first name, can pass.
- **A question still goes in the open questions log,** which blocks chunks and asks roles; its row here holds the Q-ID.

It is also what says a comment was read.

- **Said** is when the comment's words were last changed. A comment with newer words than its row waits again, as edited, whatever its thread holds.
- **Kept since,** at the top, is when the log began. A comment the bot answered before then is handled, as its thread says. One answered since with no row waits still when its thread has fewer replies than comments; when it has enough, another branch may hold its row, so it is counted by story and not read as new. An edit made since then waits until it is logged, whatever reply follows.
- **Logged, then answered.** `wf board reply` refuses a comment with no row, or with newer words than its row. It weighs how each waiting comment in the thread would stand after the batch, and refuses one that would hide any.
- **Logged whole.** A question's ID takes seconds and may fail, so a comment's rows are marked unfinished until its last one is written, and it waits till then. Running the same command again adds nothing twice.
- **Read against its rows.** A draft holds the rows its comment had when it was read, and `log add` refuses it when the log now holds others, as after a merge.
- **A project that never logs** keeps the thread rules alone, as before.
- **Not merged by union.** A row's outcome is edited in place, so two branches that change one row conflict, as they should. Rows are under their story, so new ones seldom do.

The blind reader was tried on 53 comments of a live board, with writes blocked. Every draft passed its checks. One area's 20 comments, which had become questions before, gave 88 points: 71 changes, 11 repeats of another request, 3 answers, and 3 pieces of information (2026-12-22).

### Closing the loop

The bot tells a client their comment was logged. Nothing told them when what they asked for was built.

- **Worked out, not kept.** A row says what it led to, so `wf board log due` lists each that is still planned or asked while all of that is finished: a chunk once every lane is in the done list, a story once every chunk that lists it is, and a question once it is in the resolved log (`features/board/lib/due.mjs`). A chunk that was split waits for its parts too.
- **Agreed on what is built.** Most feedback is on built stories, and a change planned under one would read as finished at once. So `log add` and `log set` refuse to plan a row under work that is all done, and ask for the chunk that will take it.
- **Closing is the outcome.** Setting the row to `done`, or to what the answer made of it, takes it off the list. There is no second mark for "told", so a row is closed after its reply, and one nobody will answer is closed too.
- **Everyone who asked.** The rows marked the same as it are listed with it, since each came from a person who has not been told.
- **What cannot say when.** A decision and a work item do not say when what they led to is built, so a row planned under those alone, or under `none: <how>`, is named for a person to judge. One that names a story, a chunk, or a question the project does not have is named too.
- **Not the delivery note.** Sync's note says a story is built, to everyone. This answers one person's request, in words a person approved.
- `wf board read` ends with how many there are.

### Email

A client's email is feedback too, and other clients must not see it on the board.

- **A file, not a mailbox.** A person saves the email as `.eml`, or its text as `.txt`, and says whose it is. The kit signs in to no mailbox and sends no mail.
- **The same reader.** `wf board mail` hands its text to the blind reader, with the stories' titles, since an email seldom names one. Its points are checked and logged as a comment's are, as `client (acme, email)`, with `mail` and an ID made from the email's own, so the same email saved twice is one.
- **Whose it is.** Anyone can write a From line, so it proves nothing. The command says whether the address is one of that client's in `board.clients`, and never prints it. The address is read before the name is decoded, so one written inside a name is not taken for it.
- **What is read** (`features/board/lib/mail.mjs`). Its readable text, plain before HTML, the thread under it too. Which words are the client's is the blind reader's to say: each mail program marks a thread its own way, in its own language, and rules that cut it lost the client's words in one and kept the team's in another. Attachments are counted, not read. Each pass over the text is linear, and a header, the depth, and the parts are bounded, since the file is a stranger's.
- **Which email it is.** Its ID is made from the client, the email's own ID, its sender, and its day, so the same email saved twice is one, and no email takes another client's place. One with no ID of its own goes by its words and its story.
- **Kept from other clients.** `wf board reply` refuses its ID, since everyone on the board reads a reply, and sync never asks a question it raised there. The reader is not given one client's emailed rows for another's draft, nor for the board's.
- **Answered by email.** `--answer` checks the words as a post's are, and prints them.
- **No comment edits.** An email does not change, so `--again` reads one afresh only when asked.

### Named clients

`board.clients` tells one client's people from another's, whether they are guests or members:

```json
"clients": { "acme": ["12345678", "jo@acme.example", "@acme.example"], "beta": ["sam@beta.example"] }
```

- **By what monday gives,** a user ID or an email, never the display name, which a person sets. An ID wins over an email, and an email over its domain.
- **Every comment of theirs is read,** and logged as `client (acme, monday)`. A client who is a member is answered as a client, not a teammate.
- **Emails are asked for only when one is listed.** User IDs alone keep every email out of the config and the read.
- **It does not keep clients apart.** Everyone on a board reads everything on it, so unrelated clients need a board each, and `board.boardId` holds one.

### Written words

The bot's set words say that a comment was logged or noted. What was understood, what happens next, or why not needs words of its own, so a person or an agent writes them in a file, and `features/board/lib/words.mjs` checks and lays them out.

- **Shown, then posted.** The first run prints the exact words and a code, and posts nothing. The same command with `--write <code>` posts them. The code comes from the words and the comments they answer, so neither can change after the yes.
  - The Q-IDs are not in it: a question is logged, and gets its ID, only after the yes. They go in a last line, "Reference: Q-012."
  - The opening is not in it either: it is short once the bot has spoken on the item. Set replies in the batch are short beside a written one, so it opens as it was shown.
  - It ties the post to the showing. It does not prove a person said yes; the skill asks for that.
- **What is refused.** What has the shape of a link, a web address, a file name, or a path of two folders; an `@`, a backslash, a backtick, a character that does not show, and any ID but a story's, which is on the board as its item's name. So is a line sync finds its own comments by. The words are checked as written and again as the board shows them, since a joined line can make a heading.
  - A file is read only from `.cache/board/words/`, and not when it or its folder is a link, so no other file is shown or posted by a slip. The client's comments are kept in the folder above, which the session must not read.
- **What no check catches.** "The threat model says tokens are weak" passes, and so does `src/app`. The person reading the words is the check for what they mean.
- **Plain, not quiet.** The set replies sit in a grey quote. Written words are there to be read, so they do not.
- **One reply for several comments.** It ends "This answers 2 comments here.", which is how a later read knows none of them was missed.
- **Edited in place.** `--edit` keeps the Q-IDs and that count. It refuses the comments sync keeps: the pinned one, the delivery notes, and the questions to the client. A client who edited their comment still shows as edited, since only a reply answers an edit.
- **A top-level comment's old words are not printed.** Mail to an item's address is posted under the name of whoever copied the address, so what looks like the bot's may be a stranger's.
- **Read back.** monday drops some markup, and ignores some edits, with no error, so each written comment is read again and one not kept as sent fails the run. Whether monday lets a reply in a thread be edited was not tried on a live board (2026-12-22); if it does not, this says so.

## Work items

Weeks of work can come before any story of an area can be built: profiling documents, rounds of questions with a domain expert, a trial, the architecture. Work items show that work to the client, so they see the complexity behind a short list of stories, and a step that waits on them has an item to reply on. Built in v1.8.0; Atlas NX's document-analysis area asked for it (2026-11-20).

- **One kind each.** A piece of work is on the board once, as a story or as a work item.
  - A **story** is a promise someone can check by using the product. It is unchanged.
  - A **work item** leaves behind knowledge, a decision, or a tool. It comes from the area's plan doc, never from a stories file.
- **Off by default.** A work item exists only for an area listed in `board.workItems.plans`. With none listed, nothing here runs and no query changes.
- **Why not by hand.** A trial on Atlas NX's board, a group with an item per phase and a pinned comment listing its steps, failed twice over.
  - The status sat in three places, the plan doc, the label, and the comment, kept in step by hand.
  - Three phases were "build these stories", so that work showed once as a phase and again as stories.

### The plan doc

A Markdown file, defined in the workflow's [writing-docs.md](../../sync/workflow/writing-docs.md#plan-docs), with a template in `features/docs/templates/plan.md`. It holds only work that is not a story, and ends where the build order takes over.

- **One or several per area.** An area lists its one plan by path, or several by a short key each, such as `aws` and `obs`, when each piece of work that is not a story has a plan of its own (Rumblings' safe area, 2026-12-14). The client sees each plan as its own block of work, not one long list of phases.
- **Its title.** A plan listed by key, or one whose group's title names `{plan}`, starts with a `# <Title>: plan` heading, which names its group on the board. Only the first line counts, after any comment, so a `#` line in a comment or a code block never does. It is the team's own words, so it may name chunks and decisions: plans are read by technical people too (the owner's call, 2026-12-14). It holds no angle bracket, is at most 80 characters, and is not another plan's in the same area.

- **A phase.** A `## Phase N. Title` heading, a one-sentence lead, and one or more tables with one row per step. Text after the steps, and any other table, stays with the team, and so does anything in a comment or a code block. `wf board plan` names each such table. Other `##` sections, such as "Where we are", are the team's and never read.
- **A step row.** `ID`, `Step`, `Who`, and `Status`, with `Leaves behind` and `Unblocks` optional, in any order after `ID`. Any other column, and what `Unblocks` names that is no story, is left off the board, and `wf board plan` notes it.
  - `Step` is its number and text, such as `1.7 Get four sets of documents`, its number under the phase's.
  - `Status` starts with a status word, then, after a comma or colon, anything the client should read, such as `Later: after 1.7`.
- **The status words.** Done, Now (in hand), Next (can start once someone picks it up), Later (waits on an earlier step), and Waiting, always `Waiting on <name>`, for a step that waits on a person outside the work, such as the client.
- **Checked.** `wf doc:check` checks each listed plan doc's shape, and `wf board plan` refuses to write while any check fails. A plan that is not listed is held to less, and needs at most new words once it is, and its notes moved after the steps, as [chunk-evidence.md](chunk-evidence.md#what-changed-in-v2490) says.
  - The client reads the lead, the step text, Who, and Status, so none may hold an ID, a link, a backtick, a tag, or a file path: no decision or question IDs, no paths, no code names.
  - A story ID in a step's text fails too: a step that builds a story belongs to the build order, and one it unblocks names it under `Unblocks`. This is the one scripted check of "only work that is not a story"; it raises an alarm only where an ID would leak anyway.

### IDs

A step's ID is its own, `W-<prefix>-<nn>` (the owner's call, 2026-11-20), in the row's first cell, so `wf id` finds where it is defined, and unique across the app, whichever plan holds it. A phase's is `W-<prefix>-P<n>`, from its heading's number; in a plan listed by key it is `W-<prefix>-<KEY>-P<n>`, such as `W-SAFE-AWS-P1`, so each plan's phases start at Phase 1 and no two clash (the owner's call, 2026-12-14).

- **A key** is 1 to 12 lowercase letters and digits, starting with a letter, and not `p` and a number, which would read as a phase's.
- **Only where listed by key.** A keyed phase ID is a work item's only in an area that lists its plans by key. An area listed by one path keeps the shape it had, so a guest's `W-APP-TODO-P1` there is no key: never moved, retired, or read by feedback.
- **Changing form.** An area that moves from one path to its plans by key, or back, changes its phase IDs. `wf board plan` finds each phase item of the form left behind, of the same number, that holds every one of the phase's steps on a multi-level board, or sits in their group on a flat one, and writes its new Work ID in place: `update  W-SAFE-AWS-P1  was W-SAFE-P1, as the area's plans changed form`. Its steps, replies, and lead stay. On a multi-level board the other way would stop the sync: monday cannot move a subitem under a new phase.
  - A phase whose steps moved to another number, or to another plan, is not carried over: it is made new, and on a multi-level board each moved step needs a new ID, as a step moved to another phase does.

- **Kept when renumbered.** A step renumbered from 1.7 to 1.8 keeps its ID, so its item is renamed in place and the client's replies on it stay. An ID is never reused.
- **A phase keeps its number.** A new phase goes last.
- **Moving to another phase needs a new ID** on a multi-level board: monday's API at `2026-10` cannot move a subitem under another parent. `wf board plan` says so, and the old ID retires.

### On the board

- **One group per plan.** Titled by `board.workItems.group`, "<Area> · Behind the scenes", where `<Area>` is the name the area's stories' groups use. `{plan}` in it is the plan's title. A plan listed by key uses it when it names `{plan}`, else "<Area> · <plan's title>", so each plan has a group: "Safe · AWS move".
- **Multi-level board.** Each phase is an item, and its steps are its subitems, made with `create_subitem`. Atlas NX's board is multi-level.
- **Flat board.** One group per phase, `<group> · Phase N. Title`, such as "Safe · AWS move · Phase 1. Ready to move", with the phase's item first and each step an item beside it.
- **A phase's item.** Named `Phase 1. Understand the documents`. Its Work status is worked out from its steps: Done when all are, else Waiting, Now, or Next when any step is, else Later.
- **The lead.** In the phase item's pinned comment, written by sync as the acceptance comment is: the bot's line to readers in a quote block, a bold "About this phase" heading, and the lead. Found by that heading, edited when it differs, pinned again when it is not.
- **A step's item.** Named by its `Step` cell. Its own columns:

| Column | Type | From |
| --- | --- | --- |
| Work ID | Text | The step's ID; how sync finds the item. Never the Story ID column |
| Work status | Status | The step's status word, as `board.workStatuses` labels it. Build stays for stories |
| Who | Text | The `Who` cell, as written |
| Status note | Text | The whole `Status` cell when it says more than its word, such as "Waiting on Glen: asked 2026-11-20" |
| Unblocks | Text | The `Unblocks` cell's story IDs, such as "ANL-03, ANL-04" |
| Owner | People | While the step is Waiting on someone in `board.workItems.people`, that person, so monday tells them. Otherwise empty |

- **Not shown.** `Leaves behind` is the team's: it names files and decisions (the owner's call, 2026-11-20).
- **Owner.** With `board.workItems.people` set, Owner on a work item is sync's: it puts in the waited-on person and takes them out when the step stops waiting, sending `null` to clear. Owner on a story stays the team's, never written.
- **Unblocks** names live stories only; `wf board plan` refuses one that is not (the owner's call, 2026-11-20).
- **Setup.** `wf board setup` checks and `--create` makes the Work ID, Work status, Who, Status note, and Unblocks columns while a plan is listed, with Work status's labels and Done marked done, and its rollup off on a multi-level board, as for Build.

### Sync

`wf board plan` and `sync` read each listed plan doc and treat its phases and steps as they treat stories.

- **Found by Work ID.** Across the board's items and, on a multi-level board, the subitems of every item with no Story ID, read 25 parents at a time with `items(ids:)`; a retired step is never a parent. Two items with one Work ID are a problem.
  - Only a Work ID of a listed area's shape counts, and feedback takes a Story ID or Work ID only in the kit's own shape. A guest can type into either column, and that text would otherwise move an item or reach a `wf question add` line.
  - A plan line shows board text cut to 60 characters, with control characters replaced, as a story's does.
- **The story sync cannot reach them.** It finds items by Story ID and skips one without, so its retire rule never moves a work item, and the work sync never touches an item with a Story ID.
- **Idempotent.** Only what differs is written: the name, each column, the group, the pinned lead.
- **Nothing written while a problem stands.** A plan doc that fails its checks, an Unblocks that names no live story, or a step moved under another phase stops the whole sync, stories too.
- **A run cut short** is finished by the next: each phase, step, and lead is found again by its Work ID or its heading.
  - A phase item left with no Work ID is still found by its steps' IDs, and its ID is set again.
- **Retired, never deleted.** A phase or step no longer in its plan doc moves to `board.retiredGroup`. A retired phase takes its steps with it.
  - On a multi-level board a retired step leaves its phase and becomes an item of its own in that group, as monday does with a subitem moved to another group. So a step put back in the doc needs a new ID, as one moved to another phase does.
- **In plan.** `create  W-ANL-07 1.7 Get four sets of documents  [under W-ANL-P1]`, `update  W-ANL-07  Work status: Now → Waiting`, `comment W-ANL-P1  add phase lead`, `retire  W-ANL-09  → Retired`, then a count of its own: `Work items: 3 to create, 1 to update, 1 lead comment, 0 to retire, 12 unchanged.` Each plan listed by key adds a line of its own changes under it, such as `  Safe · AWS move: 2 to create, 0 to update, 0 lead comments.`, with retires in the whole count only, since what retires is no longer in a plan; a project that lists its plans by path sees the count as before.
- **A plan taken out of the config** retires its phases and their steps, as a phase taken out of its doc does.

### Replies

- **Feedback.** `wf board feedback` reads a comment on a work item, a phase's or a step's, as it reads one on a story, so the client can answer a blocker where it sits. The entry's story is the Work ID.
- **Logged against it.** An open question's Story cell takes a Work ID, so `wf question add … W-ANL-07` logs the reply against its step.
- **Not yet.** A client question naming a work item is not posted there; that waits for a project to ask for it.

## Config

The `board` section, which every config has; with `board.boardId` empty, the `wf board` commands refuse to run.

| Key | Default | Meaning |
| --- | --- | --- |
| `board.provider` | `"monday"` | The only provider for now |
| `board.boardId` | `""` | The client's shareable board's number, from its address |
| `board.tokenEnv` | `"MONDAY_API_TOKEN"` | The environment variable holding the token, a name such as `MONDAY_API_TOKEN`, also read from a gitignored `.env` at the repo root. The token is never in config |
| `board.bot.name` | `"Orbit"` | The name the bot signs with |
| `board.readFrom` | `[]` | The emails of the team's people whose every comment feedback reads, not only one addressed to the bot |
| `board.clients` | `{}` | Each client's label with its people: monday user IDs, emails, or a whole domain, as in [Named clients](#named-clients) |
| `logs.feedback` | `"docs/log/feedback.md"` | The feedback log |
| `board.apiVersion` | `"2026-10"` | The monday API version every call sends |
| `board.branch` | `"main"` | The branch whose pushes run the board-sync workflow |
| `board.environment` | `"board"` | The GitHub Environment holding the token, limited to `board.branch` |
| `board.columns` | the story's ten and a work item's five | Each field's column id on the board, which `wf board setup` checks and never writes |
| `board.titles` | the titles above | Each column's title, which `wf board setup --create` gives it. A board from monday's project template already has a Status, so its own is titled another way, such as "Story status" |
| `board.statuses` | the six above | Each status's label text on the board. The last, `done`, is "Built" |
| `board.columns.clientReview`, `board.titles.clientReview` | `"client_review"`, `"Client review"` | The Client review column, never synced |
| `board.reviewLabels`, `board.reviewDone` | the four above, `"Approved"` | Client review's labels when setup makes it, and the one marked done |
| `board.show.deliveryNotes` | `true` | A note on each story's item when its Build first reaches Built, from the done list's For the client cells |
| `board.show.frames` | `true` | The Frames column and its pictures; off, sync neither checks the column nor uploads |
| `board.columns.frames`, `board.titles.frames`, `board.frameMaxBytes` | `"frames"`, `"Frames"`, 5,000,000 | The Frames column, and the largest frame or screen picture uploaded |
| `board.show.screenshots` | `true` | The Built screens column and its pictures; off, sync neither checks the column nor uploads, and `wf screens --accept` copies nothing |
| `board.columns.screenshots`, `board.titles.screenshots` | `"built_screens"`, `"Built screens"` | The Built screens column |
| `board.screenshots.rows` | `"all"` | The rows a Built story's screens come from: `"all"`, or `"framed"` for Frame rows only |
| `design.built` | `"docs/design/built"` | Where `wf screens --accept` keeps each screen's built picture, as `<area>/<screen>.png` |
| `board.show.clientQuestions` | `true` | Open questions the client answers, as updates on their stories |
| `board.show.pullRequests` | `false` | Every pull request of a story's chunks, in its pinned comment, as in [Pull requests](#pull-requests); on, the board-sync workflow may read pull requests |
| `board.proof` | `"off"` | How each acceptance line was checked, in the pinned comment, as in [How each line was checked](#how-each-line-was-checked): `"summary"`, or `"steps"` with a sentence on what each line's tests tried, a live check, and a walk's note |
| `board.proofLayout` | `"after"` | Where that goes, while `board.proof` is on: `"after"`, the criteria alone first, to copy; `"list"`, one list; or `"quoted"`, grey under each line |
| `board.proofMarks` | `"color"` | The mark by each line then: `"color"`, thin, in green, amber, and red; `"plain"`; or `"none"` |
| `board.workItems.plans` | `{}` | Each area with a plan doc, by its id, and the doc's path, such as `{ "document-analysis": "docs/areas/document-analysis/playbook.md" }`, or its plans by key, such as `{ "safe": { "aws": "docs/areas/safe/plans/aws-move.md", "obs": "docs/areas/safe/plans/observability.md" } }`. Empty turns work items off |
| `board.workItems.group` | `"{area} · Behind the scenes"` | The group title of an area's work items; `{area}` is the area's name as its stories' groups show it, and `{plan}` the plan's title. A plan listed by key uses `"{area} · {plan}"` while this names no `{plan}` |
| `board.workItems.people` | `{}` | Names a `Waiting on <name>` may give, each with their monday user id, so Owner tells them. Empty, and sync never writes Owner |
| `board.columns.workId` … `unblocks`, `board.titles.*` | `work_id` "Work ID", `work_status` "Work status", `work_who` "Who", `work_note` "Status note", `unblocks` "Unblocks" | The work item columns |
| `board.workStatuses` | Done, Now, Next, Later, Waiting | Each status word's label on Work status; `done` is marked done |

- **The client board.** Guests reach only a shareable board (`board_kind` `share`), and making one may need the account's admin.
  - For Atlas NX, the owner asks the restivegroup.monday.com admin for one and invites the client there as a guest; `boardId` points at it.
  - The throwaway test board stays for developing the commands.
- **Each extra can be switched off.** The `show` keys are separate so a client sees only what the owner chose.
- **`client` as a Needs value.** Open questions allow `client` in Needs, meaning the client answers on the board.
  - A client question never blocks a merge: `wf signoffs` skips rows whose Needs is `client`.
  - When one truly blocks a chunk, the team adds its own row, with the owner in Needs, to chase the answer.

## Token and where sync runs

- **The token.** The owner's personal monday API token, named by `board.tokenEnv`: locally an environment variable or a gitignored `.env`, and in CI a secret of the `board.environment` GitHub Environment, never a repository-wide secret.
  - Locally, `wf board` reads it from the environment, else from a `.env` at the repo root. In a linked worktree, which git gives no copy of an ignored `.env`, it reads the main checkout's `.env` when the worktree's own does not hold the name and the main checkout's config names the same `board.tokenEnv`. It reads a `.env` only when git ignores it and does not track it, and writes nothing to the environment.
- **Why an environment.** A repository secret is readable by a workflow on any branch a team member pushes. An environment whose deployment branches are only `board.branch` is not.
- **CI.** `wf github sync` writes `.github/workflows/board-sync.yml` while `board.boardId` is set, and removes it when it is emptied.
  - It runs `wf board sync` on each push to `board.branch`, and by hand.
  - It reads with `contents: read` only, and queues runs in one `concurrency` group, so two merges never sync at once.
  - The secret reaches only the sync step. With none, the step fails naming the environment to add it to.
- **No pull-request runs.** `wf board plan` runs locally, never in a pull request's checks, where a branch could change the workflow and print the token.
- **Never logged.** The token goes only into the Authorization header. No command prints it, and errors leave it out.

### PR links

The PR column links the pull request of the story's lane finished last, from git history.

- **From the done list's history.** A chunk's pull request is the squash commit that added its row to `chunks-done.md`, whose subject ends `(#N)`; a merge commit's `Merge pull request #N` counts too.
  - So `wf board plan` shows the same links locally, every past chunk has one, and CI needs no GitHub permission for them.
  - CI checks out the whole history (`fetch-depth: 0`) for it.
- **Which one.** Once any lane of a story is done, the link is that of its lane finished last, such as `#12` for Atlas's CH-01.
- **Never cleared.** A chunk merged by rebase has no number, and a run with no repository address finds none. Sync then leaves the cell as it is.
- **The address.** GitHub Actions' `GITHUB_SERVER_URL` and `GITHUB_REPOSITORY` in CI, else the `origin` remote.

### Turn it on

For a project on the kit, once its stories are ready for the client.

1. Ask the monday account's admin for a shareable board, and invite the client there as a guest.
2. Set `board.boardId` in `.workflow/config.json` to the board's number, from its address.
3. With the token in `MONDAY_API_TOKEN`, run `npx --no wf board setup --create`. A board command runs with the token set, so it is `npx --no wf`: when the kit is not installed it stops, and never fetches the unrelated package called `wf` from npm.
   - A column it says can't be set on items belongs to a portfolio, such as a project template's status. Point `board.columns` at an id of the project's own, with its title in `board.titles`, and run it again.
   - Then add a Kanban view grouped by Build, and one by Client review, on the board by hand, if cards suit better than the tables setup makes.
4. Run `npx --no wf board plan`, and check what it would write.
5. In GitHub, create the `board` environment, set its deployment branches to `main` only, and add `MONDAY_API_TOKEN` to it as a secret.
6. Run `npx wf github sync`, and merge the workflow it writes. The merge runs the first sync.

To show an area's work items too, once its stories are on the board:

1. Copy the kit's `features/docs/templates/plan.md` into the area's `plans/` folder, or bring its plan doc to that shape, and give each step an ID.
2. List it in `board.workItems.plans`, and run `npx wf doc:check` until it passes. For a second plan in the same area, list the area's plans by key, each with a `# <Title>: plan` heading.
3. To have Owner tell the person a step waits on, add them to `board.workItems.people` with their monday user id.
4. Run `npx --no wf board setup --create`, then `npx --no wf board plan`, and check what it would write. Items made by hand for the same work are not touched; delete them on the board.

`wf github` writes files only, so step 5 is by hand, or with `gh`:

```bash
gh api -X PUT repos/{owner}/{repo}/environments/board -F "deployment_branch_policy[protected_branches]=false" -F "deployment_branch_policy[custom_branch_policies]=true"
gh api -X POST repos/{owner}/{repo}/environments/board/deployment-branch-policies -f name=main -f type=branch
gh secret set MONDAY_API_TOKEN --env board
```

## What never goes on the board

The board shows stories and work items, not the project's internals.

- **On the board.** The "As a…" sentence and the acceptance lines as written, status, chunk, the pull request link, and the extras `show` turns on, such as every pull request's number and link. For a work item, its phase's lead and its step's text, Who, Status, and Unblocks, each checked to hold no ID, link, or path.
- **Never.** The threat model, review findings, SEC rules, decisions, test-data specs, and anything under `docs/research/`.

## Risks

- **Text over 2,000 characters.** monday cuts a long-text column with no error.
  - Only the "As a…" sentence goes there now, far under the limit; `wf board plan` and `sync` still fail one over it by name.
  - The acceptance comment's own limit is unknown. If a story's list ever exceeds it, the fallback is a Doc column.
- **A client edits the acceptance comment.** The next sync overwrites it, as the comment itself warns. `wf board plan` lists the edit first, so it is seen.
- **Multi-level boards.** A board from monday's project template has `hierarchy_type` `multi_level` (developer.monday.com/api-reference/docs/status).
  - Its status columns roll up child items (`calculated.function` `COUNT_KEYS`). monday then leaves the column out of every item's `column_values`, and accepts a write to it and drops it.
  - `wf board setup` reports the rollup, and `--create` clears it with `calculated: null`, the template's own Status and any status column it makes alike. Then the column reads and writes as a plain status.
  - Atlas NX's board showed it on 2026-11-11: with the rollup off, its `project_status` took and read back "Done".
- **monday's reads lag its writes.** Atlas NX's first sync failed "Update not found" pinning a comment it had just posted (2026-11-11).
  - Each call on a group, item, or comment made a moment ago retries after 0.5, 1, 2, and 4 seconds, then fails naming the wait.
  - A value monday leaves empty on create is sent again at once, and a comment left unpinned is pinned on the next run, which `wf board plan` shows as `pin acceptance`.
- **Edits may notify.** An `edit_update` may notify the item's followers. Stories change only in the repo, so edits are rare, but what monday sends is not checked. With `board.show.pullRequests` on, each pull request merged for a done chunk edits its stories' comments too. With `board.proof` on, so does each chunk's proof file.
- **Whole-board permissions.** A guest sees every item and column of a shareable board, and every update on it.
  - The client board holds stories only, as in "What never goes on the board", and the team talks about internals elsewhere.
  - Making a shareable board may need an admin; the owner is asking theirs, as in "The client board" under Config.
- **One person's token.** The bot acts as the owner, so every reply and change shows their name, and it stops when they leave. A service account would fix both, at the cost of a seat.
- **API versions.** monday retires a version about a year after it is current. `board.apiVersion` pins one, and `wf doctor` warns when monday lists it as deprecated.
- **A guest edits the board.** One way means sync overwrites a guest's change to a synced column on the next run. `wf board plan` lists each such change first, so it is seen, not lost silently.
- **Work items on a live board.** Tried on Atlas NX's board on 2026-11-20 with dummy items only, `ZZT-01` and `W-ZZT-*`, nothing else touched:
  - Setup made the five columns, and turned off the rollup monday gave the new Work status.
  - Create, a second plan with nothing to do, a renumbered step renamed in place, a status and the lead edited, and Owner set and cleared all held.
  - A subitem moved to the Retired group left its phase and became a top-level item there, so the next plan found nothing to retire. A retired phase kept its step.
  - monday kept a parent's values when its first subitem was made, and copied none to it.
  - A comment on a subitem posted, and feedback read it back.
  - Not tried: assigning a guest in a People column, which the docs list only for people and teams. The test assigned the token's own user.

## Build order

1. The trial against a test board, in this doc.
2. The story reader, and `wf board plan` and `sync`, tested with fixtures and a fake fetch. Built in v0.32.0, with `wf board setup`, and run against the test board.
3. The CI workflow, through `wf github`, and the PR column from git history. Built in v0.33.0; the workflow is checked by tests only until a project turns it on.
4. `wf board feedback`, `wf board reply`, and the `board-feedback` skill. Built in v0.34.0; the guest path is checked by tests, since the token's own user posts as a member.
5. Frames, then screenshots of the built screens. Frames built in v0.37.0, and built screens in v0.38.0.
6. Work items from a plan doc, in [Work items](#work-items). Built in v1.8.0, and tried on Atlas NX's board with dummy items, as under Risks.
