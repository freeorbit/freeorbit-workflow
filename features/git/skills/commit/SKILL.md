---
name: commit
description: >-
  Commits changes with a scope-first subject, or the project's ref-first one,
  and an ID-first body, grouped
  under the format's fixed labels, such as Decisions, Features, and Fixes,
  when it mixes kinds. Commits at
  once when a person asks and the git identity is theirs; otherwise proposes
  the message and waits for a yes. Use whenever a commit is mentioned or the
  agent is about to commit.
---

# Commit

Who may say yes, and each person's git identity, are in **Who decides** in `AGENTS.md`.

## When to ask

Read the identity with `git config user.name` and `git config user.email`.

- **A person asked.** They ran this skill, said in chat to commit, or said yes to a question that said it would commit. If the identity is theirs, commit without asking: their request is the yes. If either part differs, show both and ask once.
- **The agent wants to commit.** Nobody asked in this turn. Propose it and wait.
  - This covers a chunk start or end, a small doc-only edit, a plan step, a task that mentions committing, or a commit you think is due.
  - Do not run `git commit` until they agree in a later message, and do not ask again after they agree.
  - A plan or a todo is not a yes. Their reply to the proposal is.

## Check the branch

Run `git branch --show-current`. Never commit on the base branch, `main` unless `npx wf config design.base` names another, or on a `release/X.Y` line, even when asked.

- Start a branch named as the project's branch rules say, `<scope>/<slug>` unless `npx wf config branches.pattern` prints another form, and commit there. Say the branch name with the message.
- Rename a branch that breaks the naming rule, such as `claude/…`, with `git branch -m` before committing.

## Read the diff

Run `git status`, `git diff` (staged and unstaged), and `git log -5 --oneline`. Judge from the diff, not from the task description.

## The code review

While `npx wf features check review` passes, read `npx wf config review.gates.commit` once a session. While it is `light` or `deep`, each code commit gets a code review: a model run of two to four passes, as a chunk end's is, so check the usage limit before a deep one. A commit that changes only the ledger, or only what `review.diffExclude` leaves out, `docs/**` by default, needs none; one that changes a file `review.depFiles` names, such as a lockfile, needs one.

1. **Before proposing**, run `npx wf review check --depth <it>`. While it fails, earlier commits were not reviewed; say so in the proposal. The review after this commit covers them too, since a run starts from the ledger's last review.
2. **Commit** the change, as this skill says.
3. **Review the new commit** with the `code-review-ledger` skill at that depth, with no choice page; at a chunk end, at the deeper of this and `review.gates.chunk`.
   - A light run starts from `Last reviewed`, and a deep run from `Deep reviewed`, as `npx wf ledger summary` prints them, or from `Last reviewed` while that is none. With no `Last reviewed` yet, the run is a full one.
   - Ask the reviewer about its findings as that skill does.
4. **Commit the ledger** alone, by its paths, the branch's own new file in `logs.ledgerReviews` too, as `review: the review of <short hash>`, so nothing else staged goes with it. The yes to the commit covers this one commit and no other.
   - A fix the reviewer accepts is new work: its commit needs its own yes, as **When to ask** says, and is reviewed the same way.

## The message

Write it as [message-format.md](message-format.md) says. A commit may hold more than one topic; do not stop to split it.

## What to show in chat

Show only the message, never the files, paths, or a count of them.

- **Proposal:** the branch and the message, then ask once and wait. Add the author and email only when they are not the expected identity.
- **After committing:** the short hash and the message.
