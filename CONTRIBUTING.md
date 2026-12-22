# Contributing to the Freeorbit workflow

Thank you for helping. The kit is the agent workflow behind Freeorbit: one Claude Code plugin, `wf`, also shared with OpenCode, and the `wf` scripts it runs. Bug reports, fixes, rubrics, and docs are all welcome.

## Before you start

- **A bug.** Open an issue with the bug form, and say which kit version, which agent, what you did, and what you saw.
- **A security problem.** Do not open an issue. Follow [SECURITY.md](SECURITY.md).
- **A question.** Ask in [Discussions](https://github.com/freeorbit/freeorbit-workflow/discussions).
- **A feature or a bigger change.** Open an issue first, so we can agree on the approach before you spend time on code. What the kit means to build next is in [ROADMAP.md](ROADMAP.md).
- **Conduct.** Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).

## What happens to your issue

A new issue gets `needs-triage`, and a first reply within a week.

- **Triage.** It gets an area label, such as `area: core` or `area: stack`, for the part it concerns, and a status. An issue that holds a bug and a feature is split into sub-issues, so each moves on its own.
- **A bug** gets `needs-repro`, then `confirmed` once a test fails on `main` because of it, beside the code it tests: `features/<id>/test/`, `shared/test/` for shared code, or `test/` for the kit's own scripts. When it does not reproduce, or a fix needs more, it gets `needs-info` and a comment saying what is missing. One with no reply for 30 days is closed; reply there with the answer and it is reopened.
- **A feature** gets `needs-decision`, then `accepted` when it will be built, in a coming version or on the [roadmap](ROADMAP.md), or `wontfix` with the reason. A large one may get a design doc first.
- **The fix** lands in a pull request that says `Fixes #<n>`, so the merge closes the issue. Once the version that holds it is tagged, the issue gets a comment naming that version, which is the one to pin.
- **A duplicate** gets `duplicate` and a link to the issue it repeats; **a question** gets `question` and a pointer to Discussions.

## Build and test

The kit needs Node 24 or later and Python 3, and has no packages to install. The design and screen tests also need ImageMagick and Chrome, and skip without them, so install both before you trust a passing run.

```sh
npm test                       # the Node and Python tests
node dev/smoke.mjs             # a new project's first hour, end to end: the CLI and the hooks
claude plugin validate .       # the marketplace and the wf plugin
npm run map                    # MAP.md, after adding, moving, or removing a file, or changing its first line
node dev/lint.mjs              # the lint and type check: tsc, ESLint, ruff, and pyright
```

On each pull request, CI runs the tests and the smoke run on Linux, macOS, and Windows, and validates the plugin, and runs the lint and type check, on Linux. The lint's tools are for CI and a contributor who wants them, never `npm test`: on its first run `node dev/lint.mjs` installs them into `dev/lint/`, at the versions its lockfile and `requirements.txt` pin, with npm and a Python venv, and runs no install script. Its configs there say why each rule they turn off is off. A finding fails the check, and so does a tool that cannot be installed or run. A false positive at one place is silenced on its line, with a comment saying why; a rule is turned off, or a tsc code added to `TSC_SKIPPED` in `dev/lint.mjs`, only for a pattern the kit uses on purpose, with the reason beside it. [docs/platforms/windows.md](docs/platforms/windows.md) says what Windows needs.

- **No real data.** Tests and fixtures use made-up projects, people, and tokens. Never put a real token, mailbox, or a project's private code in an issue, a test, or a screenshot.
- **Where things go.** [AGENTS.md](AGENTS.md) says where a new file goes and what it may import, and a test fails an import from one feature into another it does not require, and [MAP.md](MAP.md) lists every file with what it is for; run `npm run map` after adding, moving, or removing one, or changing its first line.
- **Code** follows [code-standards.md](sync/workflow/code-standards.md), and docs follow [writing-docs.md](sync/workflow/writing-docs.md). In a kit doc a project receives, a line only one feature needs carries a `wf:feature` marker, as [featureblocks.mjs](features/docs/lib/sync/featureblocks.mjs) says, so sync drops it when that feature is off.
- **To try a change in a project**, run the local kit from inside it: `node <path-to-this-clone>/bin/wf.mjs <command>`.

## Pull requests

- Work on a branch named `<scope>/<slug>`, such as `workflow/terraform-rubric`, and open a pull request against `main`. Pull requests are squash-merged.
- The title is the commit subject, `<scope>: <what changed>`, where the scope is the part it touches most: `workflow` for the kit as a whole, a part such as `core`, `review`, `design`, or `testdata`, a feature such as `ask` or `screens`, or `repo` for the repository itself.
- The body groups its bullets under fixed labels, as [message-format.md](features/git/skills/commit/message-format.md) says.
- Keep one change to one pull request.
- **A change a project sees** is a release: its entry goes at the top of [CHANGELOG.md](CHANGELOG.md), with what a project does to upgrade, and `npm run bump <version> "<title>"` sets the version everywhere, as the README's Develop section says. The maintainer tags it after the merge.

## Sign your work (DCO)

The kit uses the [Developer Certificate of Origin](https://developercertificate.org/), and there is no CLA. By adding a `Signed-off-by` line to a commit, you certify the following for that commit:

> Developer Certificate of Origin, Version 1.1
>
> By making a contribution to this project, I certify that:
>
> (a) The contribution was created in whole or in part by me and I have the right to submit it under the open source license indicated in the file; or
>
> (b) The contribution is based upon previous work that, to the best of my knowledge, is covered under an appropriate open source license and I have the right under that license to submit that work with modifications, whether created in whole or in part by me, under the same open source license (unless I am permitted to submit under a different license), as indicated in the file; or
>
> (c) The contribution was provided directly to me by some other person who certified (a), (b) or (c) and I have not modified it.
>
> (d) I understand and agree that this project and the contribution are public and that a record of the contribution (including all personal information I submit with it, including my sign-off) is maintained indefinitely and may be redistributed consistent with this project or the open source license(s) involved.

Sign each commit with `-s`:

```bash
git commit -s -m "review: a Terraform rubric for the code review"
```

That adds a line with the name and email from your git config:

```
Signed-off-by: Your Name <you@example.com>
```

The line must match the commit's author. GitHub's noreply address works if you would rather not publish your email. A check on each pull request from a fork looks for the line. To sign commits you already made, run `git rebase --signoff main` and force-push the branch.

## Licence of your contribution

Your contribution is licensed under the [MIT licence](LICENSE), as the rest of the kit is. You keep the copyright in your work.
