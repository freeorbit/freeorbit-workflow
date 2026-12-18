# The whole kit on Windows

How `wf app`, `wf screens`, `wf try`, and `wf design` run on Windows, natively, with no WSL, and what else in the kit reads the machine there. Written on 2026-12-10 from a survey of the kit's code. Phase 2 of [existing-repos.md](existing-repos.md) brought the core in v1.45.0; this is phase 3, built in v1.48.0.

## Why

A team whose lead works on Windows builds a web app with the `stack-web` plugin, so frames, screen reviews, and running the app all have to work there. Phase 2 left these Linux and macOS only, and the survey found why:

- **The browser.** It is looked for on the PATH through `sh -c "command -v"`, under Linux names, and in macOS's Applications. Chrome and Edge on Windows are in neither.
- **ImageMagick.** It is called as a bare `magick`, which Windows looks for in the project's folder first.
- **Starting and stopping.** The process runner starts each unit as a process group, signals it with a negative pid, reads it with `ps`, and its watchdog is `sh -c "sleep; kill"`. Windows has none of these.
- **Commands.** A server's command, such as `npm run dev`, is spawned directly. On Windows `npm` is `npm.cmd`, which Node refuses to spawn without a shell.
- **Paths.** The app's state folder is `/tmp/<name>-agent`. The ask pages' diagram reader checks how it was run with a `file://` URL built by hand, so on Windows it never runs.
- **Locks.** A lock is taken by renaming a folder over an empty one, which Windows refuses.
- **Around the edges.** `wf disk` reads `pgrep` and `systemctl`, the system opener and the desktop notices know only Linux and macOS, and Claude Desktop's theme is looked for in their folders alone.

## Finding the browser

Chrome, Chromium, or Edge: each is Chromium, with the same flags and debugging protocol.

- **`design.browser` first.** A path is used as it is. A bare name is looked up on the PATH by its full path, never in the project's folder, as git is.
- **Then the PATH:** `chrome`, `msedge`, `chromium`.
- **Then where installers put them.** Chrome under `%ProgramFiles%`, `%ProgramFiles(x86)%`, and `%LOCALAPPDATA%` (`Google\Chrome\Application\chrome.exe`), then Chromium under `%LOCALAPPDATA%\Chromium\Application`, then Edge (`Microsoft\Edge\Application\msedge.exe`), which every Windows 10 and 11 has.
- **Then the registry.** The App Paths entries for `chrome.exe`, then `msedge.exe`, the user's then the machine's, read with System32's `reg.exe`.
- **Chrome before Edge**, since Chrome is what Linux and macOS run. A project that wants Edge names it in `design.browser`.

## ImageMagick

- **`magick.exe` only.** The kit calls ImageMagick 7's `magick`, as `magick montage` and `magick identify`, never `convert`, which on Windows is System32's disk converter.
- **Where.** On the PATH by its full path, else the newest `%ProgramFiles%\ImageMagick-*\magick.exe`, for an install that did not add itself to the PATH.
- **The labels' font** is Arial Bold, else Segoe UI Bold, from `%SystemRoot%\Fonts`, unless `design.font` names one.

## Starting and stopping

Windows runs the process runner, as macOS does. `app.runner: "systemd"` there is refused.

- **A server's command runs in the kit's sh**, Git for Windows', as a project's check steps do. So `npm run dev` finds npm's own script, and nothing goes through `cmd.exe`. A program named by its full path, such as the browser, runs as it is.
  - **Its arguments arrive as written.** Git for Windows' sh reads its own command line its own way, expanding a `*` and taking `'` as a quote, so the arguments reach it in an environment variable, split at a control character with globbing off. `MSYS_NO_PATHCONV` stops it turning one that starts with `/` into a Windows path.
  - **A missing program is said at once.** The kit looks first where sh would: on the PATH, as named or ending `.exe`. A tool that is only a `.cmd` is not one sh runs.
- **A supervisor holds each unit.** A small Node script of the kit's, started detached with no window, starts the unit as its child, so it outlives `wf app start`, as a process group does elsewhere. While it holds the unit's process, Windows does not hand its pid to another program.
  - It writes the pid file, its own pid and the unit's, and removes it when the unit exits, then exits too. A pid file written before the computer last started is stale.
  - **The time limit.** It stops the unit's tree after `app.runtimeMaxSec`, in steps for a limit longer than Node's longest delay.
- **Stopping a unit stops its tree.** `taskkill /T /F` on the supervisor stops it, the unit, and everything the unit started, by parent. First, `tasklist` must say the supervisor's pid runs the kit's Node, and the process table that the unit is its child, so no other program is ever stopped.
- **No memory cap,** as on macOS. `wf app mem` and `status` add up the tree's memory from PowerShell's process list.
- **`wf try`** stops what it started the same way on Ctrl-C or when the window closes. It asks its questions in Windows Terminal or PowerShell; Git Bash's own mintty window gives Node no terminal, so there `wf try` lists the scenarios, and `winpty npx wf try` asks. A `wf try` killed outright may leave a server's children running, as it may leave a process group elsewhere.
- **A headed start** needs no `DISPLAY` on Windows: a signed-in session has a desktop.
- **System programs by full path.** `tasklist`, `taskkill`, `reg`, `rundll32`, and PowerShell run from `%SystemRoot%\System32`. `psql` and `sqlite3` are found on the PATH by their full path. Node is the kit's own, `process.execPath`, on every platform, so a `node.exe` in the project is never run in its place.

## Screen runs

- **A web app's run is headless,** by `auto`, several apps at once, on Windows as elsewhere. It needs no display.
- **`virtual` stays KWin's.** On Windows, as without `kwin_wayland` on Linux, a run set to `virtual` shows on the person's screen, one app at a time, and says why. Only an app with a window, the tauri kind, uses it.
- **The tauri kind is not on Windows yet,** below.

## Paths, URLs, and line endings

- **The state folder** is `%TEMP%\<name>-agent` on Windows, the user's own temporary folder, and `/tmp/<name>-agent` elsewhere, as today. Windows has no owner check the kit can make, so a `TEMP` outside the user's profile, such as `C:\Windows\Temp` when it is unset, which other accounts share, gives way to the profile's own `AppData\Local\Temp`. `wf disk` reads the same.
- **`file://` URLs** come from `pathToFileURL`, which writes a drive and `\` as a URL does.
- **What a run writes.** The screens' JSON and lists are written with `\n`, pictures as bytes, and paths in the platform's own form, which `wf app run` takes inside quotes.
- **Locks.** Windows cannot rename a folder over another, so there a lock's token is written into the empty folder that claims it, and a taker that then finds another's token there lets go, as a rename would have failed. A waiter reads an empty folder as a claim, as it does elsewhere.

## Around the edges

- **The ask pages' diagram reader** checks how it was run with `pathToFileURL`.
- **The system opener** on Windows is `rundll32 url.dll,FileProtocolHandler`, which opens the address in the default browser.
- **Desktop notices** are a toast, shown through PowerShell under PowerShell's own app name. The title and text go in as single-quoted PowerShell strings, with every kind of single quote doubled, in an encoded command, so no text can change what runs.
- **The kit's own state folder**, the ask-pages server's registry and token, is `%USERPROFILE%\.local\state\freeorbit-workflow` there, kept to the user by the profile's permissions, since Windows ignores the folder modes the kit sets.
- **Claude Desktop's theme** is read from `%LOCALAPPDATA%\AnthropicClaude\app-*\resources`, the newest, and its config from `%APPDATA%\Claude`.
- **`wf disk`** looks for a running build with `tasklist`, and asks the app's runner whether the app runs, so it never removes the state folder under a running app. This also fixes macOS, where the check asked systemd only.

## The CI

- **The `windows` check** passes when its jobs do: the tests, every file `npm run test:windows` runs, in three parts side by side, the core's and those of `wf app`, `screens`, `try`, and `design`, with Chrome and Edge from the runner's image, and ImageMagick from Chocolatey; and the Python suites and the smoke run beside them.
- **The smoke run** runs there too: `wf init`, the hooks, the web driver against a small page served by Node, and `wf try`.

## Later: the tauri kind on Windows

`wf app`, `screens`, and `try` refuse a tauri app on Windows, and say so. What it would take, to come back to:

- **The page.** Tauri on Windows draws with WebView2, not WebKitGTK, so its inspector is Chromium's: `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>`, and the web kind's driver.
- **The throwaway data.** `XDG_DATA_HOME` means nothing there. The app keeps its data under `%APPDATA%` and `%LOCALAPPDATA%`, by its bundle ID, so a start would point those at the throwaway folder, and `wf try` would too.
- **A second instance** sees the first's data path through a systemd mount on Linux. Windows has no such mount for a user, so each instance would keep its own path.

## Weighed and left out

- **Job objects.** Each unit in a job object would stop a tree whose root has exited, and could hold a memory cap. Node cannot make one, so it would take a native helper or a PowerShell that compiles C# at each start, about two seconds, and keeps running to hold the job. The supervisor keeps a unit's root alive, so `taskkill /T` reaches the tree.
- **A pid and its program's name alone.** A pid file left behind, such as after the time limit, would let `taskkill` stop whatever Chrome or Node took that pid later. The supervisor removes it, and a stop checks parentage too.
- **Creation times.** Reading a process's start time takes PowerShell, about a second a start, and `wf screens` starts the app for each screen.
- **WSL.** The kit would run, but the person's browser, editor, and files are on Windows, and a project's paths would differ between the two.
- **An off-screen desktop for `virtual`.** Windows can make a second desktop, but a window on one that is not shown is not painted, which is what `virtual` is for.
