---
name: disk-check
description: >-
  Cleans only this project's leftovers, each time it runs: test output, then
  build output untouched for a week, then, only when space is short,
  incremental build data. Nothing needs downloading again. Use before
  downloading a model or other large file, when a build fails with "No space
  left on device", or when the user mentions disk space or cleaning up.
---

# Disk check

**First, check the switch:** run `npx wf features check app`. If it exits 1, this project has app off: stop, and give the person the line it printed. If it exits 2, show that line and stop, since the config cannot be read.

Run it. It cleans each time, then prints the free space. Incremental build data goes only when space is short, so a run does not slow the next build.

```bash
npx wf disk              # clean now
npx wf disk 25           # clean only while under 25 GB free, stopping once that much is
npx wf disk --dry-run    # say what it would do
```

`disk.minimumGb` in `.workflow/config.json` is 0 by default, which cleans each time; a number there cleans only below it, and stops once that much is free, as the argument does. The paths are `disk` in the config; `npx wf config` prints them.

| Step | Removes | Cost |
| --- | --- | --- |
| 1 | `disk.leftovers`, but the ask pages they hold, which go only once done with and untouched for `ask.keep` days; and the app driver's state folder, `/tmp/<app.name>-agent` (on Windows `%TEMP%\<app.name>-agent`), when the test app is stopped | None |
| 2 | Build output untouched for `disk.stale.days`: whole unit folders matching `disk.stale.units`, and loose files in `disk.stale.files` | Cargo rebuilds what it still needs |
| 3 | `disk.incremental`, only when space is short: under the minimum, or with none, under `disk.incrementalBelowGb` (10 GB) | The next build is slower |

Step 2 removes a build unit whole, once no file in it has been read or written for `disk.stale.days`, so no unit keeps a fingerprint without its outputs, and a dependency a build still reads stays. Cargo 1.100 keeps each unit in `target/<profile>/build/<crate>/<hash>/`, which the default `units` match; `files` covers `target/<profile>/deps`, where cargo kept them before. A project on another layout sets either: a path inside the project whose segments may hold `*` and `?`, starting with a folder git ignores.

Steps 2 and 3 wait while a process in `disk.busy` runs. An exit code of 1 means a build was running, or, with a minimum, the disk is still short.

It never removes a path git tracks or does not ignore, so `node_modules`, `~/.cargo`, the package store, and the user's data stay, and no step needs a download.

If it ends still short, tell the owner what is largest and ask. Do not run `cargo clean` or delete anything else to get past it.
