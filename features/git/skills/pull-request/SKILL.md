---
name: pull-request
description: >-
  Proposes a pull request and waits for a yes before pushing or opening it,
  then squash-merges it on a second yes from whoever holds the merge. Title and body follow the
  commit message format. Use when a pull request, PR, or merge is mentioned,
  and at chunk end after the commit.
---

# Pull request

Who says yes is in **Who decides** in `AGENTS.md`: the merge is the role `decisions.merge` names, the owner by default.

Propose the pull request once. This proposal is the only ask.

- Do not push or run `gh pr create` until a yes in a later message, and do not ask again after it.
- That yes covers the push the pull request needs.
- A plan, a todo, or a task that mentions a pull request is not a yes. The reply to the proposal is.

## Read the branch

Run `git status`, the branch tracking, `git log <base>..HEAD`, and `git diff <base>...HEAD`. Judge from the commits on the branch, not from the task description.

Then run `npx wf id --clashes`. It lists each ID this branch adds, such as a decision, a finding, or a question, that the base branch or another open branch adds too. Give each a new one with `npx wf id renumber --write`, look over what it changed, commit, and run the check again before proposing; `wf done` runs it as well.

With `review.gates.pr` on, run `npx wf review check --base "$(git rev-parse origin/<base>)"` before pushing, as CI runs it with the pull request's base. While it fails, run the `code-review-ledger` skill at HEAD, at the depth it names, and commit the ledger, so CI's review job passes. Review once, when the branch is ready and before anyone is asked to approve it: a push of code after the run needs another, and recording one after an approval can dismiss it.

## One pull request

Open one pull request for the branch, ready for review. If the branch has more than one topic, the body lists each, under the format's labels when they are of more than one kind. Do not split unless asked.

## Title and body

They follow [message-format.md](../commit/message-format.md). A one-commit branch can use its commit subject.

The body's first line is its track, which the track workflow checks on GitHub and `npx wf github track` checks here:

- `Track: chunk <id>` for a chunk's pull request, the one `npx wf ready chunk` started; several with commas, such as `Track: chunk CH-12, CH-15`, for a change to more than one.
- `Track: chunk <id> (follow-up)` for a fix to a chunk already done, started with `npx wf ready chunk <id> --follow-up`; in a list, each chunk already done carries its own, such as `Track: chunk CH-12 (follow-up), CH-15`.
- `Track: quick` or `Track: area <id>` for the other tracks.

A chunk's body also has two parts, under their headings, after the topics:

- **Questions asked in this chunk:** what `npx wf question table` prints, as it prints it. It lists each question this branch asked, answered, or brought back under its chunk, with its answer and decision IDs, read from the questions and decisions logs. A question asked only in chat this chunk, such as the chunk choice or a chunk-start question, is logged with `npx wf question add` and resolved with `npx wf question resolve` first, so the table has it. Review findings and screen review verdicts are not questions and stay out. A quick change leaves the part out.
- **Needs an answer:** one `- [ ] needs <role>: <question>` line for each answer still waiting on whoever holds its role, such as one you or the driver gave in their place while they were away, which they confirm by ticking it. A question still open in the log is not repeated here: `npx wf signoffs` reads the log as well. A solo project has no such lines and leaves the heading out.

## What to show

- The branch, and the base it would merge into
- The commits, by subject
- The title and the body
- For a chunk that closes, the top of its evidence, from `npx wf evidence --chunk <id>`: what each part says, and what is still missing
- That this yes also pushes the branch

Then ask once, and wait.

## Merge

The pull request lands as one squashed commit, so its title and body are what the base branch keeps: `main`, unless `npx wf config design.base` names another.

- Before asking to merge, run `npx wf signoffs`, with `--chunk <id>` for a chunk's pull request. While it exits non-zero, with an open question the branch raised or of its chunk, a `needs <role>:` line in the body, or a Track: line that names no track, do not propose the merge: name each question and who holds its role. A line "waits on <chunk>, not this branch" is another chunk's questions and holds nothing here. In a solo project it never lists one.
- A repository admin may merge past open chunk questions. Only when the owner asks, or when you ask and they say yes, name each question it skips and ask for the reason in chat, then run `npx wf signoffs --bypass "<reason>"`. Never bypass on your own, and never type the bypass line into the body by hand.
- After opening it, ask once whether to merge. A yes to open is not a yes to merge.
- On the yes of whoever holds the merge, from the main checkout, since `gh` cannot delete a branch checked out in a worktree:
  1. `gh pr view <number> --json body -q .body | gh pr merge <number> --squash --subject "$(gh pr view <number> --json title -q .title) (#<number>)" --body-file -`, so the base branch keeps the title with its number, as GitHub writes it, and the body with its Track: line, whatever the repository's squash setting.
  2. `git push origin --delete <branch>`.
  3. `git worktree remove <worktree>`, if the branch had one.
  4. `git branch -D <branch>`.
  5. `git pull --ff-only` on the base branch.
- Bring the base in only when GitHub shows a conflict, or the ruleset asks for an up-to-date branch. Being behind alone needs nothing, and each push can dismiss an approval.
- With `review.gates.pr` on, bring it in with a merge, `git fetch origin && git merge origin/<base>`, never a rebase: a merge keeps the commit the review ran at, and the review still covers the branch when git resolved everything itself. A rebase gives the branch new commits, which CI cannot match to that review, so it always needs another run. Settle a conflict in the review ledger with `npx wf ledger own`. When code conflicts, name the files, settle each with the person, never by picking a side yourself, and commit the merge; the review then reads those files. Then run the project's checks and `npx wf review check --base "$(git rev-parse origin/<base>)"`, offer a new review only when that fails, which then reads only what is new, and push.
- With the gate off, rebase it locally: `git fetch origin && git rebase origin/<base>`, with the base from `npx wf config design.base`. GitHub's merge ignores the `merge=union` the append-only logs carry, but a local rebase honours it, so rows both sides added land without a conflict. When the rebase finishes clean, run the project's checks, then `git push --force-with-lease` and merge. When it stops on a real conflict, say so and stop. Do not merge it.
