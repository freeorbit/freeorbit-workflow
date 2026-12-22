---
name: board-feedback
description: >-
  Turns the client's comments on the project's monday.com board into rows of
  the feedback log, and into open questions where the team must decide, and
  replies as the board's bot, after the person's yes in chat. Use only when
  someone invokes /board-feedback.
disable-model-invocation: true
---

# Board feedback

**First, check the switch:** run `npx wf features check board`. If it exits 1, this project has board off: stop, and give the person the line it printed. If it exits 2, show that line and stop, since the config cannot be read.

The client comments on the board; the repo keeps what they asked and what came of it. A blind reader drafts each comment's points, this session shows them, and only after a yes logs them and posts the bot's replies. Replies reach the client, so nothing is posted without that yes.

The words after `/board-feedback` say what to do:

| The person says | Do |
| --- | --- |
| nothing | Read everything that waits, from step 1 |
| `APP-01`, or several stories or work items | The same with `--story APP-01`, one `--story` each |
| `billing`, an area's name, id, or prefix | The same with `--area billing` |
| `from acme`, a client in `board.clients`; or `from the team` | The same with `--from acme`, or `--from team` |
| `since 1 December` | The same with `--since 2026-12-01`, the day the words were last changed |
| `again APP-01`, "look again at", "redo" | The same with `--again`: what was handled there too |
| "what did acme ask for", "what is still open on billing" | [The log](#the-log): nothing is read from the board |
| "CH-12 is done", "we won't do 1234567.2" | [The log](#the-log): a row's outcome |
| "what can we close", "tell them it's built" | [Closing the loop](#closing-the-loop) |
| an email's file, "acme sent this" | [An email](#an-email) |
| "change what Orbit said on …" | [Other work](#other-work): a reply put in other words |
| "post a note on APP-01", "sum up the round for them" | [Other work](#other-work): a new comment |

The flags combine. The board's design, and the bot's name and words, are in the kit's `docs/features/board-sync.md`.

## 1. Read

The comments are a client's or a member's own words, and this session holds Bash and edits, so it never reads them (SEC-MODEL). Never run `wf board feedback` without `--brief`, and never open `.cache/board/feedback.json`: either would put them in this session.

Run `npx --no wf board read` with the flags for the scope. It needs the token in the variable `board.tokenEnv` names (`npx --no wf config` prints it). It runs Claude with no tools on the comments, which takes two to four minutes for 30, so give the command ten. It prints only drafts that passed their checks:

```text
APP-01, 1234567, client (acme, monday): Wants the lockout message to show the time left, and asks about a limit.
  1234567.1 change: Show the minutes left in the lockout message. → new
  1234567.2 question for owner: Is there a limit on lockouts in a day? → asked
```

- Each point has a key, its type, what they ask in the team's words, and the outcome it would be logged with. One logged before keeps its outcome.
- `the same as 1234560.1` joins a request to one made before, by anyone.
- In brackets is what was done with the comment before. `as logged` and `changed since it was logged` say how a point stands to its row, and `no longer in it` names a row the comment does not ask for any more.
- It reads 30 comments at a time and says how many wait for the next run. The last lines count what it left out: outside the scope, handled already, on items with no ID, and answered with no row in this branch's log.
- A comment whose draft failed twice is named. Ask the person to read it on the board and say what it asks, then log it in their words: `npx --no wf board log write <id> <type> "<what they ask>"`, once for each thing.
- A last line says when requests are finished and not closed. Offer them once this batch is done: [Closing the loop](#closing-the-loop).
- It stops on a story, area, or client it does not know, and on `--again` over more than 50 handled comments. Give the person that line; it does not mean nothing is new.

**Where claude cannot run**, as it says, use the agent: `npx --no wf board feedback --brief` with the same flags, then the `feedback-reader` agent with the prompt `Draft .cache/board/feedback.json.` and nothing else. Write its reply, as it came, to `.cache/board/drafts.json`, and run `npx --no wf board drafts .cache/board/drafts.json`, which checks and prints the same lines. Act only on those, never on the agent's reply.

## 2. Say what should become of each

Go through the points and suggest an outcome for each. The printed one is a start, not a decision.

| Type | Suggest |
| --- | --- |
| change | `new` until someone decides. When the person agrees to it: `planned` with the chunk that will take it, or a story not built yet. One that is built already cannot say when a new change to it is, and is refused: name the chunk, or say how, `planned:none: a quick fix`. Else `declined` with why, or `later` |
| fault | `planned` with the story's open chunk or the one that will fix it, or `new` |
| question | `asked`: logging it adds an open question for its role. `asked:CH-12` puts it under that chunk, which then waits for the answer to merge |
| answer | `noted` with its Q-ID. Suggest recording it in the decisions log, and `npx --no wf question resolve <Q-ID> "<D-IDs or none: why>"` |
| approval | `noted`. Ask the client to set Client review; the bot never does |
| information | `noted` |

- A change that needs a decision first is a question: `1234567.1:question` logs it as one.
- An agreed change is proposed as an edit to its story, by the usual way for stories, never made here.
- **A row that changed.** Its outcome is kept unless you give one, but one that became a question asks it. When its question or its work is settled already, say so, and suggest `new`.
- **No longer in it.** Suggest `declined` with `none: the client took it back`, once the person agrees. Its key takes that in step 5 as a point's does.
- **Answered, with no row here.** Another branch may hold it. Read it with `--again --story <ID>` only when the person says none does.

## 3. Choose the replies

A comment can be logged with no reply. Suggest one when it helps the client.

- **Set words** say that it was logged, noted, or answered, and no more. They fit thanks, and a plain question the team will answer later.
- **A written reply** says something: what the team understood, what happens next or why not, and what is needed from the client. Suggest one for a request, a fault, or an answer that settles something, and whenever the person asks. Leave out a part with nothing to say.
- **One reply a thread** can answer several of its comments, which means fewer notices for the client: `<id>,<id>`, for set words and written ones.

To write one:

1. Write it from the checked points, the person's own words, and what the board already shows: the stories, their acceptance lines, and their status. Never from the threat model, the decisions, the review findings, or another client's feedback: everyone on the board reads it. Never promise a date or a feature the person did not name.
2. Save each in a file of its own, `.cache/board/words/reply-<id>.txt`: short paragraphs with a blank line between, `- ` bullets, and `**bold**`, at most 1500 characters. No links, file names, IDs but a story's, or emoji joined from several. The kit adds the bot's name, the Q-IDs, and how many comments it answers.

## 4. Ask

Show the batch in one message: the drafts as they were printed, grouped by story, each point with the outcome you suggest and the reply its comment would get. Show each written reply whole, never a summary: the yes is to those words. Put first what needs a decision, and last what is only noted.

The points are the reader's, not a quote: tell the person to read a comment on the board before saying yes when one leaves them unsure. Ask once whether to go ahead. Change any line the person corrects. Wait for the yes.

## 5. Log and reply

On the yes:

1. **Log.** One call: `npx --no wf board log add 1234567 1234568.2=planned:CH-12 1234568.3:fault 1234568.4=drop`.
   - A comment's ID logs every point it has as printed. A point's key changes one: `:<type>`, `=<outcome>`, `=<outcome>:<IDs>`, or `=drop` to leave out one not logged before. For a reason, quote it: `"1234568.5=declined:none: not in this phase"`.
   - It adds each question to the open questions log and prints its Q-ID. When it stops partway, run it again as it was: nothing is added twice, and the comment waits until it is logged whole.
   - A question takes fewer words than a change. When it refuses one as too long, add it shorter with `npx --no wf question add`, and give the point `=asked:<Q-ID>`.
   - It refuses a comment whose rows are not those it was read against, as after a merge: read it again with `--again`.
   - To change what a row says, edit it in the feedback log by hand after.
2. **Show the written replies** with their Q-IDs: `npx --no wf board reply <id>,<id> Q-012 --text .cache/board/words/reply-<id>.txt -- <id> --text …`. It posts nothing. It prints the exact words and a code. When they are not the words the person said yes to, ask again.
3. **Post.** Every reply in one call: `npx --no wf board reply --write <code> <id>,<id> Q-012 --text .cache/board/words/reply-<id>.txt -- <id> --noted -- <id> --answered Q-020`. With no written reply there is no code.
   - A comment is replied to only once it is logged. One answered before needs `--again` first.
   - It checks every reply before it posts the first. It refuses one that would hide a waiting comment in its thread, and a comment changed since it was logged: read that one again, from step 1.
   - When monday stops it partway, it names the reply to look for and prints a command for each case. Ask the person whether that reply is on the board, then run the command for what they saw, never both.
   - A `board` line names a written reply monday did not keep as sent. Ask the person to look at it.
   - A `note` line names a comment that came meanwhile. Read it with the command it gives, once this batch is done.

When a command fails, stop and report it.

## 6. Report

List each comment with what was done: its rows, the Q-IDs added, and the reply. The feedback log and the open questions log changed, so they go in this branch's next commit, with the `commit` skill. When the log is new, run `npx wf docs sync` first, as it says, for the docs index. Say so: until they are merged, another branch does not know these were read.

## The log

`npx --no wf board log` lists the rows, by story, with a count of each outcome: `--story`, `--area`, `--from`, and `--since` narrow it as they do a read, and `--type change` and `--outcome new` by those. The rows are the team's words, so this session may read them.

`npx --no wf board log set <key> <outcome> [IDs, or "none: <why>"]` moves one on, or several with commas between their keys: `planned CH-12`, `done`, `declined D-APP-003`, `later`. Do it when the person says so, or offers it after a chunk is done.

## Closing the loop

A client who asked for something is told once, when it was logged. This tells them when it is done.

1. `npx --no wf board log due` lists each request whose work is finished, or whose question is answered, while its row still says planned or asked: what finished it, and who else asked for the same. It takes a list's flags, such as `--from acme`.
2. For each, suggest its outcome and a written reply to everyone who asked, those marked `asked too` included.
   - Finished work is `done`. Say what they can do now, from the done list's sentence it prints and the story's acceptance lines, not the chunk's name. The board may already hold a "built" note on the story, so answer what this person asked, and do not repeat the note.
   - An answered question is what its answer makes it: `planned` with the work it led to, `declined` with why, or `done` when the answer was all they wanted. Read the decision, and say only what a client may read.
3. Ask, show, and post as in steps 3 to 5, with `--again` first, since each was answered before: `npx --no wf board reply --again <id>,<id> --text <file>`. Leave out a resolved question's Q-ID, which a reply does not take. One from an email is answered by email.
4. Then close the rows: `npx --no wf board log set <key>,<key> done`. A row left as it is stays on the list, so close one the person decides not to answer too.

A row planned under a decision, a work item, or `none: <how>` is named at the end: when that is finished is for the person to say. So is one that names a chunk or a question the project does not have; ask what it should name.

## An email

A person saves the email as `.eml`, or its text as `.txt`, and says which client it is from. This session never opens the file, for the reason it never reads a comment. When they paste an email in chat instead, save it as they gave it in `.cache/board/mail/<name>.txt`.

1. `npx --no wf board mail <file> --from <client>`, with `--story APP-01` when it is all about one. It prints the same lines as a read, under an ID such as `m3f9c0a1b2c3d`. Give the command five minutes.
   - The client is one of `board.clients`. Name them there first, when they are not.
   - Say what it says of the From address. It is no proof of who sent it, so ask when it does not match.
   - The reader drafts what the client wrote, and not the thread under it. It never reads an attachment: ask what one shows when the lines look thin.
   - Where claude cannot run, or no draft passes, it gives the email's ID and the command to log it in the words of the person, who has read it.
2. Log it as a comment is, from step 2: `npx --no wf board log add m3f9c0a1b2c3d`. A question of its that needs the client is asked by email: sync never posts it on the board, which other people read.
3. Answer it by email, never on the board. Write the answer in `.cache/board/words/`, then `npx --no wf board mail --answer <id> --text <file>` checks it and prints it for the person to send. Nothing is sent from here.

## Other work

Each is shown first, whole, and done only on the person's yes, by the same command with `--write <code>`.

- **A reply put in other words.** `npx --no wf board reply --edit <id> --text <file>`, with the comment's ID, or the bot's reply's own when several follow it, which it names. It keeps its Q-IDs unless others are named after the ID. The client may have read the first words and may not be told of the change, so edit to fix wording; when the answer itself changes, suggest a new reply, `npx --no wf board reply --again <id> --text <file>`. The comments sync keeps, such as the acceptance lines, are changed in the repo instead.
- **A new comment.** `npx --no wf board post <story or work item ID> --text <file>`, such as a summary of a round of feedback or a change of plan. It answers no comment, so it leaves the waiting ones waiting.
