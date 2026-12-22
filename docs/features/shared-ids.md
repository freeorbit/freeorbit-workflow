# Shared IDs

How a new ID gets a number no other branch takes. Built in v2.21.0. What a project's people and agents do is in [ids.md](../../sync/workflow/ids.md#taking-a-new-one); this is why it works as it does.

## The problem

Every ID was the highest number in the checkout plus one, so branches made side by side took the same. `wf id --clashes` found it at the pull request, after the ID was in docs, code, commits, and the board.

One project of five people had about 20 clashes in 12 days. Two things ruled out the simpler fixes:

- An ID renumbered by hand clashed again with a third branch, so finding clashes earlier does not end them.
- About a quarter were one person's own branches, so a range or initials for each person does not either.

## What was weighed

| Way | Why not |
| --- | --- |
| A look at every branch before taking the next | Misses work not pushed, and two at the same moment. It is the fallback |
| Random IDs, such as `Q-482913` | Hard to say, and lose their order. No clash without a network, but every reader pays for it |
| A range or initials for each person | One person's own sessions still clash, and initials break the patterns |
| A stand-in until the merge | The ID is in code, commits, the board, and ask pages by then |

## How it works

The counter is a ref on `origin`, `refs/wf/ids`, whose commit holds `ids.json`: each series, an ID without its number, and the last number given.

1. Fetch the counter, and `origin`'s branches with it.
2. Take the highest of three: the counter's, any number defined on a branch or in a worktree ([seen.mjs](../../features/docs/lib/ids/seen.mjs)), and the caller's own. So the first run needs no migration, and a number an older kit took counts.
3. Push the next counter with `--force-with-lease`, naming the commit read. When another run got in first, git refuses, and this one starts again after a short random wait. It tries for a minute: at 10 seconds, one of three clones reserving at once on GitHub gave up and took a number another had.

Some of it is there for a reason that does not show:

- **A random word in each commit.** Two runs that take the same number in the same second otherwise write the same commit, and git tells both their push is in. It happened in the first trial, 1 time in 24.
- **Each commit is on top of the last.** Some git hosts refuse a ref that moves any other way.
- **The lease, not a lock.** A run that dies holds nothing.
- **Its own name for the ref it reads into**, so two runs in one clone do not wait on each other.
- **No pre-push hook.** A project's hook checks a branch, often for minutes, and the counter is none.

## Rules on branches

Tried on GitHub on 2026-12-22, on a repository with rulesets on every branch and every tag, and protection on `main` for admins too. A push to `main`, a new branch, and a new tag were each refused. The counter was created and moved.

Not tried: a push ruleset, which can refuse files by path or size, and a cloud session that may push only its own branch. Either would be a refused push, below.

## When it cannot be reached

The command never stops for it. After a refused push, no network, or a minute of others going first, the ID is the next past everything in sight and past the last counter this clone read. A line on stderr says it is not reserved, and `wf id --clashes` checks it as before.

It gives no ID at all when it cannot read which are taken and the caller knows none, since that one could be in this very checkout. `origin` pushed to a fork counts as out of reach: the fork's counter is no one else's.

A counter that does not read as one is refused, never guessed at. `git push origin :refs/wf/ids` deletes it, and the next run starts it again past everything in sight.

It never asks for a password, in the terminal or a window. A command that says it adds a decision should not open a dialog about git.

An origin that does not answer costs about 20 seconds once a command. One that answers, but has more new branches than 15 seconds bring, gets 90 more; past that the number is reserved with a warning that a hand-taken one may be missed.

## What it costs

About three seconds a reservation, on GitHub. So `wf ask record` and `wf ledger add` reserve all they need at once, and `wf testdata budget` a run for the designer, who can reach no counter.

A reserved number that is not used is skipped.
