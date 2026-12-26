# Lua standards

The rules for this project's Lua, on its own or inside a program such as Neovim, beside the generic ones. Each rule sharpens a rule in [code-standards.md](../code-standards.md) or [performance-standards.md](../performance-standards.md), which it names, and a finding cites the Lua rule. It never loosens the rule it sharpens.

A rule about Neovim holds only where the code runs in Neovim. Its Lua is 5.1, in most builds LuaJIT, which adds some of 5.2; code that needs LuaJIT looks for `jit` first.

Each review pass reads only its own section here, and only for the files `review.languages.lua` matches.

## Structure

- **LUA-LINT.** Sharpens CS-FMT. The check runs one formatter, `stylua --check`, and one linter, such as `luacheck` or `selene`, with no finding left, and set for the Lua the code runs on. Its globals are listed once, such as `vim`. A line that turns a finding off names it and says why.
- **LUA-LOCAL.** Sharpens CS-STATE. Every variable and function is `local`: a name set without it is a global that any other file can change. State two files share is in the module that owns it, not in `_G`. A rockspec, which is globals by its format, is exempt.
- **LUA-MODULE.** Sharpens CS-MOD. A file loaded with `require` returns one table or one function, keeps the rest `local`, and does no work when it is loaded but to build that: `require` runs it once and keeps what it returned.
  - A file that is run is exempt: a script, a test, a rockspec, a config's own `init.lua`, and what is in Neovim's `plugin/`, `ftplugin/`, and `after/` folders.
- **LUA-TYPES.** Sharpens CS-TYPES. A module's public functions, and a table that crosses modules, have LuaLS annotations: `---@param`, `---@return`, and `---@class`. An option a caller gives is checked where it comes in, such as with `vim.validate`.
- **LUA-ERR.** Sharpens CS-ERR. A call that fails by returning `nil` and a message, such as `io.open`, is checked or wrapped in `assert`. A `pcall` looks at its first result, and passes on or reports an error it cannot handle.
  - In Lua 5.1 and most LuaJIT, `os.execute` returns a number, which is true in an `if` even on failure, so it is compared with `0`. Closing an `io.popen` there says nothing of how the command ended; Neovim's `vim.system` does.
- **LUA-TRUTH.** Sharpens CS-ERR. Only `nil` and `false` are false: `0`, `""`, and `vim.NIL`, a null from JSON, are true. So a Vim function that answers 0 or 1 is compared, `vim.fn.has("mac") == 1`, and output or an exit code is never compared with `true`.
- **LUA-TABLE.** Sharpens CS-ERR. A list has no `nil` inside it, since `#list` may then stop at any hole and `ipairs` stops at the first. An entry in the middle is taken out with `table.remove`, never set to `nil`, and never while `ipairs` walks the same list forward.
  - Setting the last entry to `nil` is fine. So is a queue that keeps its own first and last index, and never uses `#` or `ipairs`.
- **LUA-CALLBACK.** Sharpens CS-ERR. What takes a function gets the function, not the result of calling it: `vim.schedule(function() close(win) end)`, never `vim.schedule(close(win))`. `vim.schedule_wrap(close)` returns a function, and nothing runs until that is called.
- **LUA-EVENT.** Sharpens CS-STATE. A Neovim autocommand is in a group, made once with `clear = true` where the file loads, so reading the file again replaces it.
  - Code that runs once per buffer, such as on `LspAttach`, never makes the group again with `clear = true`, which removes every other buffer's. It names its buffer, and clears only that buffer's entries, with `nvim_clear_autocmds`.
  - A window or buffer kept for later is checked with `nvim_win_is_valid` or `nvim_buf_is_valid` before use.
- **LUA-OLD.** Sharpens CS-DEAD. No call that the oldest Neovim the project supports already lists as deprecated, such as `vim.loop` for `vim.uv` from 0.10 on, or `vim.highlight` for `vim.hl` from 0.11 on. A fallback for an older version names that version.
  - `:checkhealth vim.deprecated` names only some of those a session ran, and not `vim.loop`; `:help deprecated` lists them all.
- **LUA-TEST.** Sharpens CS-TEST. The project uses one test runner, such as busted or mini.test. Cases of one shape are one loop over rows that each name what they show.
  - A Neovim plugin's test runs headless with `--clean`, and data, state, and cache folders of its own.
  - A config's check starts without `--clean`, which would skip the config, and with `XDG_CONFIG_HOME` set to it. Neovim exits with 0 after an error at its start, so the check looks at `v:errmsg` and ends with `:cquit`.

## Security

- **LUA-CMD.** Sharpens SEC-INJECT. A process starts from a list of arguments, such as `vim.system({ "rm", "--", name })`, never a string built from outside text. `os.execute`, `io.popen`, and `vim.fn.system` with a string run a shell.
  - Where `--` does not end the options, as for a git revision, a value that starts with `-` is refused: `git show` with `--output=x` writes a file.
  - Plain Lua has only the shell's calls, so it takes outside text through a library that starts a process from a list, such as luaposix, or not at all.
- **LUA-EXCMD.** Sharpens SEC-INJECT. A file's name, a branch, or other outside text is never joined into a `vim.cmd` string, a mapping, or a `statusline`, where `|` and `%{}` run code.
  - `vim.cmd.edit(name)` is not enough: a name with backticks, or one that starts with `+`, still runs a command. A file is opened with `vim.fn.bufadd` and `nvim_buf_call`, as `:help open-file` shows, or its name goes through `vim.fn.fnameescape`.
  - `vim.fn.expand`, `glob`, and `globpath` run backticks too, and `vim.fn.substitute` runs a replacement that starts with `\=`, so none is given outside text there.
- **LUA-LOAD.** Sharpens SEC-TRUST. `load`, `loadstring`, `loadfile`, `dofile`, and `require` run what they read, so none is given a downloaded, restored, or imported file. Data is JSON or another format with a parser, never a Lua table to run.
  - A `load` with an `env` of its own is no sandbox: one call can still use all the time or memory there is, and LuaJIT skips the hook meant to stop it. Code from outside that must run does so in a process of its own, with the system's limits.
- **LUA-FOLDER.** Sharpens SEC-TRUST. Neovim and `lua` look for modules in the current folder too, `./?.lua`, so an optional `pcall(require, "name")` can run a file in a cloned repo. Code that starts in any folder takes the `./` entries out of `package.path` and `package.cpath`.
  - A setting read from the folder being worked in goes through `vim.secure.read`, which asks the user first.
- **LUA-PATTERN.** Sharpens SEC-INJECT. Outside text looked for in a string is found with `find(text, 1, true)`, and a whole value is compared with `==`, not with a pattern built from it. Where a pattern must hold it, its magic characters are escaped with `%`, and text with a NUL is refused.
  - In the replacement of a `gsub`, a `%` is doubled.
- **LUA-PATH.** Sharpens SEC-PATH. A path built from input and its base folder are both resolved, links included, with `vim.uv.fs_realpath`, then compared with `vim.fs.relpath` or up to a separator. `vim.fs.normalize` follows no link, so it checks nothing alone.
  - For a file still to be made, its parent folder is resolved and checked. Its own name is not `..`, has no separator, and is not already a link, by `fs_lstat`. `fs_realpath` also fails on a link that leads nowhere, so its failure never means the path is free.
  - Plain Lua cannot resolve a link: it takes a name with no separator, or uses a library that can, such as luaposix.
- **LUA-TEMP.** Sharpens SEC-STORE. A temp file is named by `vim.fn.tempname()`, which is in a folder only the user can read, or by `os.tmpname()`, never by hand in `/tmp`, and is removed when its work ends.
- **LUA-SECRET.** Sharpens SEC-SECRET. A secret is read from the system's secret store when it is needed, or asked for with `vim.fn.inputsecret`, never `vim.fn.input`, whose history is saved to disk.
  - It is never in a config file, a global such as `vim.g`, a message, or a command's arguments, which any local user can read: it goes to a command on stdin.
- **LUA-TLS.** Sharpens SEC-NET. A request through LuaSec's `ssl.https` sets `verify = "peer"` and a `cafile` or `capath`, and checks the host's name: its default is `verify = "none"`. No `-k` or `--insecure` is passed to curl.
- **LUA-PIN.** Sharpens SEC-SUPPLY. Plugins and rocks come from a committed lockfile, such as `lazy-lock.json`, `nvim-pack-lock.json`, or `luarocks.lock`, and a new machine installs from it, as `:Lazy restore` does. The plugin manager's own first clone checks out a named commit, not a branch or a tag, which can move.
  - A tool a plugin or a build step downloads, such as a language server, has a version named, and is checked against a hash or signature.

## Performance

- **LUA-START.** Sharpens PERF-START. A start file loads what the first screen needs, and the rest on the command, key, file type, or event that uses it. A `require` for a callback's work is inside the callback.
  - Nothing waits on a process or the network while the editor starts, but for the plugin manager's own first clone, once on a new machine.
- **LUA-BLOCK.** Sharpens PERF-BLOCK. Nothing holds up the editor's one thread: a process runs through `vim.system` with a callback, not `:wait()`, `vim.fn.system`, or `io.popen`, and slow file or network work through the asynchronous form of `vim.uv`. A headless script or test may wait.
  - A callback of `vim.system` or `vim.uv` calls the editor's API through `vim.schedule`, but for what `:help api-fast` allows.
- **LUA-LIMIT.** Sharpens PERF-BOUND. A process has a `timeout`, which `vim.system` takes, and its callback handles running out of it. `vim.net.request` has none, so a timer closes it, or `curl --max-time` runs through `vim.system`.
  - A large file is never read whole: outside an editor it is read with `io.lines`, and in Neovim in pieces, with the asynchronous `vim.uv.fs_read`.
  - A cache keyed by buffer drops its entry when the buffer goes.
- **LUA-OFTEN.** Sharpens PERF-INPUT. What runs on an event that fires often, such as `CursorMoved`, `TextChangedI`, or a scroll, only reads what is already worked out. Real work waits for a pause, on one timer that each event starts again.
  - So does what is run on each draw, such as a `statusline`, and most of all for each line, such as a `foldexpr` or a `statuscolumn`.
- **LUA-CLOSE.** Sharpens PERF-LIFECYCLE. A file, timer, pipe, or watcher is closed on every path, errors included, with `<close>` from Lua 5.4 on. A `vim.uv` timer that is only stopped is never freed. A second `close()` is an error, so where two paths can reach it, `is_closing()` is asked first.
- **LUA-GROW.** Sharpens CS-LIST. Over data that grows, text is put together as a list and one `table.concat`, not `..` onto what is there, which copies it all each time.
  - No `table.remove(list, 1)` or `table.insert(list, 1, x)` for each item, which moves the rest: a queue keeps the index of its first entry, as LUA-TABLE allows.
- **LUA-BATCH.** Sharpens PERF-LOOP. Lines go into a buffer in one `nvim_buf_set_lines`, not one call for each line.
- **LUA-MATCH.** Sharpens PERF-BLOCK. A pattern run on long or outside text starts with `^`, since one that does not is tried again from every character: `a.-b` and `%s+$` too. After a `.-` or `.*`, no second repeat can take the same text, but for a `.*` at the very end.
  - Where neither can be had, the text is cut to a length before it is matched.

## This project's

Rules this project adds for its Lua. One here never repeats a kit rule's ID.

<!-- wf:local lua -->

## Sources

- The Lua manuals for [5.1](https://www.lua.org/manual/5.1/manual.html) and [5.4](https://www.lua.org/manual/5.4/manual.html), [Programming in Lua](https://www.lua.org/pil/), its authors' [performance tips](https://www.lua.org/gems/sample.pdf), and [LuaJIT's extensions](https://luajit.org/extensions.html).
- Neovim on [Lua](https://neovim.io/doc/user/lua.html), [writing plugins](https://neovim.io/doc/user/lua-plugin.html), [its API](https://neovim.io/doc/user/api.html), and [what is deprecated](https://neovim.io/doc/user/deprecated.html), and lazy.nvim on [its lockfile](https://lazy.folke.io/usage/lockfile) and [lazy loading](https://lazy.folke.io/spec/lazy_loading).
- [StyLua](https://github.com/JohnnyMorganz/StyLua), [Luacheck](https://luacheck.readthedocs.io/en/stable/), [selene](https://kampfkarren.github.io/selene/), [LuaLS's annotations](https://luals.github.io/wiki/annotations/), [busted](https://lunarmodules.github.io/busted/), LuaJIT on [sandboxes](https://luajit.org/faq.html), and [LuaSec's defaults](https://github.com/lunarmodules/luasec/blob/master/src/https.lua).
