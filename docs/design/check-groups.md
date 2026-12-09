# Check groups: fast, parallel pull-request checks

Why the check workflow splits into groups, what it does by default, and what was weighed and left out. Researched on 2026-12-03 from GitHub's documentation and the actions' own pages; no CI run was timed for it, so a time below is an estimate unless it says it was measured.

## What a project measured

One pull request touching 124 files ran every check step in one job: about 10 minutes, then 20 more in one step with no output. Split into four parallel jobs with an empty cache, the same pull request passed in 2 min 38 s. The slowest job installed document tools with apt, about 2 minutes.

## What the kit does

- **A job per group.** A step's `group` puts it in one job; a step with none runs in `rest`. A last job named `check` needs them all.
- **Untouched groups skip.** A first `changes` job lists what the pull request's merge commit changes against its base and names each group whose quick steps all have `paths` as touched or not. An untouched group skips before checkout and setup.
  - The list is read whole: `-c core.quotePath=false diff --name-only --no-renames -z`, since git quotes a name with a byte past ASCII, which no pattern then matches, and a move shows only its new path.
  - A change to the config, the check workflow, `package.json`, or a lockfile counts for every group, and `wf check` runs each step with `paths` for it too, from the same list, so the pull request that changes a group's setup runs that group's steps. A grep that fails, not one that finds nothing, and a missing base, run every group.
  - The globs become `grep -E` patterns, each escaped character written as a bracket expression, such as `[.]`, since GNU grep 3.8 warns of a stray backslash.
- **The same list in the group.** On a pull request, `wf check` compares the merge commit with its first parent, as the changes job does, so a group's job reads two commits, not the whole history.
- **Run lines quoted.** A group job's run lines are double-quoted YAML, so a setup line such as `'` cannot swallow the next line, and `a: b` stays a command.
- **The last job runs always.** A job whose needed job failed is skipped unless it says `if: always()`, and a skipped required check counts as passing, so a plain `needs:` would let a failing pull request merge.
  - It fails on any result but `success`, cancelled included, and on a skip unless the changes job passed and named that group untouched.
- **Time limits.** Each group's job stops after 20 minutes by default, where GitHub's own limit is six hours.
- **Pushes.** A newer push to the pull request cancels the run still going, keyed on the workflow and the pull request's number.
- **System packages.** `apt-get` runs as `sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=l`, with `--no-install-recommends`.
  - sudo resets the environment, so a workflow's `env:` never reaches apt.
  - On Ubuntu 24.04, needrestart restarts services after each install unless it is held off.
- **Output.** In CI, `wf check` shows each step's output as it runs, under the step's name, so a step that hangs names itself.
- **A Rust build cache.** `cache: ["cargo"]` on a group adds `Swatinem/rust-cache` after the group's packages and setup, so it keys on the toolchain the job uses, and before its steps.
  - It keys on the job's id by default, so each group's build is its own.
  - It keeps the crates' downloads and the dependencies' builds, and cleans the workspace's own out before saving. It is for a Cargo workspace at the project's root, its default; sync refuses the cache with no `Cargo.toml` there, since rust-cache would find nothing and say so only in its log.
  - `cache-bin: false`: the group's setup ran before the restore, so a tool it installed is not swapped for the base's.
  - It saves only on a push (`save-if`), and the workflow then runs on pushes to `design.base`. There the changes job names every group touched, and `wf check` runs every step with `paths`, so each cache is saved from a whole build.
  - A push's concurrency group is its commit, so no push to the base cancels another's run, nor waits for it; GitHub would cancel a run left waiting in a shared group.
  - A merge that changes no lockfile, toolchain, or `Cargo.toml` finds its key saved already and saves nothing; its run still checks the merged code. Running only the cached groups on a push was weighed and left: it would take a second rule for the last job's skips.
  - Measured on a Tauri project, 4-vCPU runner, no cache: its tests' job compiled for 3 min 15 s of 5 min 39 s, and 78% of a cold build's CPU time was third-party crates. A dependency cache leaves about the workspace's own share, roughly halving each Rust job.

### On a laptop: remembered passes and `--slow`

Chunk end ran the full check, then `wf done chunk` ran it again as its gate. Atlas NX paid about 6 minutes for each, and 21 seconds with a wrapper that did what follows (v1.46.0).

- **A remembered pass.** Outside CI, a step with `paths` that passed is not run again while a hash of its inputs holds: its command and paths, the kit's and Node's versions, the platform, and the bytes of each file its paths match or that sets every step. The hashes are in `.cache/check/passed.json`.
- **What the hash leaves out:** files git ignores, a database, and the environment. `--fresh`, or `WF_CHECK_FRESH=1`, runs each step anyway, and the release always does.
- **`--slow`** runs the slow steps but keeps the paths rule, for a chunk end that need not run what the branch never touched. `--all` still runs every step. In CI outside a pull request, `--slow` runs every step, as a deploy needs.
- **Not done:** groups in parallel on one computer. The kit cannot tell which groups share a database, as Atlas NX's api and analysis do.

## What was weighed

- **An apt cache.** Keeping the downloaded `.deb` files saves only the download; unpacking and install scripts still run. The runners' mirror is in the same cloud, so the download is likely under a quarter of the install. It is `aptCache: true` per group, off by default.
- **Where a cache is seen.** A cache saved by a pull request serves only that pull request's later runs, so its first run is cold unless `main` saved one. A cache worth keeping is saved on pushes to `main` and only restored on pull requests.
  - That also keeps a pull request from writing a build that another reads: only a push to the base saves one. The apt cache is saved by any run; a pull request's serves that pull request alone.
- **Rust settings measured and left as they are.** `CARGO_INCREMENTAL` is already off in CI, LLD is the default linker since Rust 1.90, and `debug = false` for dependencies saved about 6% of a cold build, not worth losing their line tables.
- **A pnpm store cache.** The one project measured installs its packages in 2 to 3 seconds, so `actions/setup-node`'s `cache: pnpm` would save little. It waits for a project where the install is slow.
- **A prebuilt image.** A job `container:` with the tools already in it is the one option likely to remove most of a 2-minute install. It needs a workflow that builds the image and a pin by digest, and inside it, `docker compose` paths and networks differ from the runner's.
- **Larger runners.** They help only a job held back by the CPU, and need a paid plan.
- **Self-hosted runners.** GitHub advises against them for public repositories and for pull requests from forks, since a pull request's code runs on them. Running one inside a cloud network needs a reviewer's yes.
- **Path filters.** `paths` on the workflow that reports the required check leaves that check pending, which blocks the merge. Skipping whole jobs safely needs a first job that lists the changed files and an `if:` on each group.

## Next

- **A pnpm store cache**, for a project whose install is slow, saved as the Rust build is.
- **Balanced groups.** `wf check` keeps each step's last time in `.cache/check/times.json`, and `--list-groups` adds them up; a suggestion of groups that balance could come from it.

## Sources

- GitHub on [dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching), [required status checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks), [workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax), [hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), and [self-hosted runner security](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions#hardening-for-self-hosted-runners).
- [Swatinem/rust-cache](https://github.com/Swatinem/rust-cache/blob/master/README.md), on its keys and what it keeps.
- [actions/cache's tips](https://github.com/actions/cache/blob/main/tips-and-workarounds.md), [actions/setup-node](https://github.com/actions/setup-node/blob/main/README.md), and the runner images' [apt settings](https://github.com/actions/runner-images/blob/main/images/ubuntu/scripts/build/configure-apt.sh).
- Ubuntu's [sudoers](https://git.launchpad.net/ubuntu/+source/sudo/plain/debian/etc/sudoers?h=ubuntu/noble) and [needrestart bug 2068543](https://bugs.launchpad.net/ubuntu/+source/needrestart/+bug/2068543).
