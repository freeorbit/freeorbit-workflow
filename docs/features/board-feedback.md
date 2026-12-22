# More flexible board feedback

How the client's feedback on the monday.com board could be fetched by story or area, kept as more than questions, answered in full sentences, and told apart by client. Research and a proposal, 2026-12-22. Of the [build order](#build-order), step 1 is built in v2.24.0, step 2 in v2.25.0, step 3 in v2.26.0, and step 4 in v2.27.0; what follows says how it was before. How it works today is in [board-sync.md](board-sync.md#delivery-notes-and-client-questions).

**Recommendation:** widen the flow there is (option 1), and give it a small feedback log (a cut-down option 2). Build it in four steps, targeted fetching and a second look at handled comments first.

## What happens today

- **Fetching is all or nothing.** `wf board feedback` lists every comment with no bot reply after it. It takes no story, area, person, or date.
- **Almost everything becomes a question.** The reader's prompt says a request or an issue is a question. The other outcomes are a note, or an answer in a thread the bot opened.
- **The bot has fixed replies only:** logged as Q-012, noted, or thanks for the answer. Nobody can post a sentence of their own.
- **What is handled is closed.** A handled comment cannot be listed again, and its bot reply cannot be changed. One the client edits afterwards is listed on every run for good, and can only be fixed by hand. So is a top-level comment the bot has only replied to, since the kit read `updated_at`, which a reply moves too.
- **There are two sources, "guest" and "team".** `board.readFrom` is a flat list of emails, and a client who is a monday member is labelled `team`.

### One real run

A project ran it on 89 comments by three people, on 54 stories and work items.

| Measured | Result |
| --- | --- |
| Drafted as questions | 88 of 89, giving 146 open questions in one pull request |
| Questions starting with "Should" | 109 of 146: mostly requests, reworded as questions |
| Words | 11,568 in the comments, 2,868 in the questions |
| Comments naming an open question by its Q-ID | 8, and none was treated as an answer |
| Labelled `client` | 0: all three people are monday members, so all 89 say `team` |

Read again from the reader's one-line summaries, the 89 are roughly 68 change requests, 8 answers, 7 pieces of information, and 6 real questions. That sort is one reading of the summaries, not of the comments. Several people also asked for the same change in different comments, and nothing joins those up.

### A fault to fix first

One bot reply marks every earlier comment in its thread as handled, read or not. In that run, 47 of the 89 comments shared a thread with another, and 8 threads had more than one author. So a filter by person, date, or comment would silently drop the others. A filter by story or area is safe, since a thread sits on one item.

## What monday allows

Checked in monday's docs and its public API schema for 2026-10. Only `edited_at` was read on a live board.

| Want | What is there |
| --- | --- |
| Fetch one story or area | Yes. Items filter by column or group on the server. Filtering after the read is simpler, and misses nothing when a guest edits a column |
| Fetch by date | Partly. The date filter tests the first post, not its replies, and most feedback is replies. A reply names its item only from API 2027-01, current on 2027-01-15 |
| Post descriptive text | Yes. An update takes HTML, and sync already posts headings and lists. The fixed replies are the kit's own limit |
| See that a comment was edited | Yes. Updates and replies both carry `edited_at`, which only an edit moves, apart from `updated_at` |
| Change a reply already posted | Likely. `edit_update` rewrites an update in place, and sync uses it on its pinned comments. A reply in a thread needs a test |
| Tell clients apart | Yes. Each author has a user ID, an email, and a kind. Whether a guest's email always comes back needs a test |
| Keep one client's words from another | Not on one board. No private update was found, so assume every guest reads everything. Unrelated clients need a board each |
| Take email | Poorly. Mail to an item's address is credited to whoever copied the address, not to its sender |
| Be told of new comments | Unclear. No webhook event is listed for replies |

## The options

### 1. Widen the current flow

The same `/board-feedback`, with a scope, more types, written replies, and named clients.

- **For**
  - Clients change nothing: they keep commenting on the story.
  - It covers three of the four wants, and email in part.
  - The blind reader stays, so the client's words never reach a session that can run commands.
  - Each part is a small or medium change, in code that exists.
- **Against**
  - A change request or an idea still has nowhere to go in the repo, so it ends up as a question again.
  - No memory: "what did this client ask for this month?" has no answer.
  - Written replies can leak what canned ones cannot, so they need a stricter check.
- **Size:** medium.

### 2. A feedback log in the repo

Each piece of feedback is a row: who, which story, what type, what they asked, and what it led to. monday is one source, and an email file can be another.

- **For**
  - A home for changes, faults, and ideas, so a question is logged only when someone must decide.
  - Several comments can lead to one change, and one comment to several.
  - Each comment is handled on its own, and a run that failed halfway can go on.
  - It makes the second reply possible: "you asked for this, and it is now built".
- **Against**
  - It reverses the design's rule that no feedback state is kept in the repo.
  - A row on an unmerged branch is not seen from another.
  - Clients' requests, in our words, stay in git history, which matters in a public repo.
  - Alone, the client notices nothing.
- **Size:** large in full, medium cut down to one table.

### 3. A feedback board on monday

Each piece of feedback is its own item, with a type, a client, and a status, by form or by hand.

- **For**
  - Clients see the state of each request.
  - Type, client, and status filter on the server.
  - A form lets in people with no monday account.
- **Against**
  - Clients must leave the story, where they comment now, or the team copies each comment over.
  - It is a second source of truth, which anyone on the board can edit.
  - A second board to set up, share, and sync in every project.
- **Size:** large.

### 4. Give the agent monday directly

The session uses monday's MCP server or API with no kit commands.

- **For**
  - The most fluid: ask for anything, today.
  - Almost nothing to build.
- **Against**
  - Untrusted comments, a shell, and the power to post meet in one session. That breaks the kit's rule (SEC-MODEL).
  - A personal token reaches everything its owner can, not only this board.
  - No record of what was handled, and no steady voice.
- **Size:** small to start, then close watching on every run.

### 5. A live service

A hosted endpoint takes comments and email as they arrive.

- **For**
  - Feedback is sorted before anyone asks for it.
  - The only option that takes email with no manual step.
- **Against**
  - Hosting, secrets, and mailbox sign-ins, for a flow a person runs now and then.
  - monday may not announce replies, which most feedback is.
  - Every reply still waits for a person's yes, so little is gained.
- **Size:** very large, and it never ends.

### Side by side

| | Types | Targeted | Written replies | Clients and email | Safe | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 1. Widen | Part | Yes | Yes | Clients only | Yes | Medium |
| 2. Log | Yes | Yes | No | Both | Yes | Medium to large |
| 3. Board | Yes | Yes | Part | Part | Part | Large |
| 4. Direct | Yes | Yes | Yes | Part | No | Small |
| 5. Live | Part | No | No | Both | Part | Very large |
| **1 with a small 2** | Yes | Yes | Yes | Both | Yes | Medium to large, in steps |

## What it would look like

The commands and shapes here are a sketch to react to.

**Ask for a slice.** `/board-feedback APP-01`, or `/board-feedback billing from acme`. With no scope it starts with counts by area and client, and asks which. Each run says what it left out: "6 comments shown, 31 outside this scope". An unknown story or area is an error, never "nothing new".

**Points, not questions.** The reader returns one or more points for each comment, each of a type:

| Type | Where it goes |
| --- | --- |
| Change, an idea included | A feedback row. Accepted, it is proposed as an edit to the story |
| Fault | A feedback row, then the story's open chunk or a follow-up |
| Question | An open question, as now |
| Answer | The question it names, in any thread |
| Approval | A feedback row. The client is asked to set Client review; the bot never does |
| Information | A feedback row, or only a "noted" |

**One review.** The points come grouped by outcome, about 10 to 15 threads at a time, with each written reply in full. The person corrects the exceptions and says yes once.

**A reply that says something.** One for each thread, covering all its comments:

> 🤖 Orbit: thanks, this covers your two comments about the lockout message.
>
> **What we understood:** people phone support because the message does not say how long to wait.
>
> **What happens next:** the message will show the minutes left. It is planned with the next sign-in work.
>
> **What we need from you:** should it show a support number too?

`wf board post APP-01` puts a new comment on a story in the same way, such as a summary of a round of feedback.

**Look again at what was handled.** `/board-feedback again APP-01`, or an area, a comment, or, from step 3, a client or a date. It lists the handled comments with what was done with each: its open questions or feedback rows, and the bot's reply. Three cases:

| Case | What happens |
| --- | --- |
| The client edited a comment | It shows up by itself on the next run, with what changed. Once dealt with, it stops showing until the next edit |
| We want to change the bot's reply | `wf board reply <id> --edit` shows the old words and the new, and rewrites the reply in place on a yes |
| We want a story or area done over | The reader drafts each comment afresh, beside what was logged before. Only the differences are shown |

- **Nothing is logged twice.** A comment done over updates the row it led to. When that question is already resolved, or its change is built, a new row is added that names the old one.
- **Nothing is posted by looking.** Doing a story over changes the repo's rows alone, and posts only the replies the person picks.
- **Edit, or reply again.** Edit in place to fix wording. When the answer itself changes, post a new reply, since the client may have read the first and may not be told of an edit. The person chooses, and the kit suggests one.
- **It finds what was missed.** A comment hidden by the fault above is listed here as handled, with no row of its own.

**Named clients.** `board.clients` takes over from `board.readFrom`, which keeps working:

```json
"clients": {
  "acme": ["12345678", "jo@acme.example", "@acme.example"],
  "beta": ["sam@beta.example"]
}
```

Each entry is a monday user ID, an email, or a whole domain. A comment is then logged as `client (acme, monday)`, a form the questions log already takes, and a client who is a monday member counts as a client. In a public repo, use the IDs, so no email is committed.

**Email.** A person saves the message and gives only its path: `wf board mail mail.eml --from acme --story APP-01`. It goes through the same blind reader. The kit drafts an answer for the person to send, never posts it on the board, and never says the sender is verified.

## Kept safe

- **The reader stays blind.** The session writes a reply from the checked points and the repo. The reader never writes text that is posted.
- **The person approves the exact words,** not a summary, and only those are posted.
- **The kit checks each reply:** no links, no hidden characters, no internal IDs or paths, no other client's name. It adds the 🤖 mark itself, since that is how a bot reply is found again.
- **The log is in our words,** with the comment's ID, never the client's text. A later session would read it.

## Build order

Each step is useful alone, and the work can stop after any of them.

1. **Targeted fetching, and looking again. Built in v2.24.0.** `--story` and `--area`, the counts, and what was left out. `wf board reply` refuses a batch that would hide a waiting comment in its thread, and names it. Item and author names are no longer printed to the session. `again` lists the handled comments of a story or area, and an edited comment stops showing once it is dealt with.
2. **Written replies and posts. Built in v2.25.0.** The text check, a preview of the final words, `wf board reply` with text from a file, `--edit` for a reply already posted, and `wf board post`.
3. **Types, the log, and named clients. Built in v2.26.0.** Together, since a new type needs somewhere to go. Handling becomes one comment at a time, so `--from` and `--since` are safe. Each row keeps which version of a comment was read, so a story done over shows only what differs. The reader is run by a `wf` command, as `dev/issues.mjs` runs the issue reader, so its raw reply never passes through the session. First try the types on comments sorted by hand.
4. **Closing the loop, and email. Built in v2.27.0.** Each run ends with the requests now built, and a reply drafted for each. Email files, if they are wanted.

## To decide

1. **What "different emails" means.** People who comment on monday from different addresses need only step 3. Feedback that arrives as email needs step 4 too.
2. **Whether the clients are unrelated.** Several people from one client can share a board. Separate companies need a board each, and `board.boardId` holds one, so that is a project of its own.
3. **Whether feedback may be kept in the repo.** Step 3 needs it. A project with a public repo may want the log kept out of git.

## Not settled

- Whether monday returns every guest's email, how it shows links and hidden characters in an update, whether a bot reply in a thread can be edited, and whether the client is told of the edit. A test board would answer all of them.
- Whether more types make the drafts truer. On 20 comments that had all become questions, the new reader gave 71 changes, 3 answers, 3 pieces of information, and 11 repeats of another request. No one has checked them against the comments.
- The bot posts with one person's token. Longer replies will read as that person's words, and changing the token today makes every past bot reply unrecognised.

## Sources

- monday's API: [items_page](https://developer.monday.com/api-reference/reference/items-page), [updates](https://developer.monday.com/api-reference/reference/updates), [replies](https://developer.monday.com/api-reference/reference/replies), [users](https://developer.monday.com/api-reference/reference/users), and the [release notes](https://developer.monday.com/api-reference/docs/release-notes) for 2027-01.
- monday's help, read through search extracts since the pages refuse automated reads: [email to a board](https://support.monday.com/hc/en-us/articles/115005339645-Email-to-board), [guest pricing](https://support.monday.com/hc/en-us/articles/360000305419-Pricing-for-guests).
- How others do it:
  - [Linear's customer requests](https://linear.app/docs/customer-requests) and [Jira Product Discovery's insights](https://support.atlassian.com/jira-product-discovery/docs/what-are-insights) keep the feedback apart from the work it leads to.
  - [Conventional Comments](https://conventionalcomments.org/) keeps a suggestion, an issue, and a question apart.
  - [Canny](https://help.canny.io/en/articles/1291127-status-change-emails) sends a written message when a request's status changes.
- Agents reading untrusted text: [design patterns against prompt injection](https://arxiv.org/abs/2506.08837), and [Meta's Rule of Two](https://ai.meta.com/blog/practical-ai-agent-security/).
