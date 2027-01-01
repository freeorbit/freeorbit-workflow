# Map of the kit

Every file in the kit, by folder, with what it is for: a code file's first comment, a doc's lead, a skill's or an agent's description. `npm run map` writes it, and a kit test fails it when out of step. Where a new file goes is in [AGENTS.md](AGENTS.md).

## The root

- `.gitattributes`: Every text file checks out with \n line endings, on Windows too.
- `.gitignore`: The kit's working folders git leaves out.
- `.gitleaks.toml`: The secret scanner's rules for the kit's own repository.
- `AGENTS.md`: How to work on the kit: where a file goes, what it may import, and what to run before a pull request.
- `CHANGELOG.md`: What each kit version changed, newest first, and what a project does to upgrade to it.
- `CLAUDE.md`: Points Claude Code at AGENTS.md.
- `CODE_OF_CONDUCT.md`: The Freeorbit workflow adopts the [Contributor Covenant, version 2.1](https://www.contributor-covenant.org/version/2/1/code_of_conduct/), as its code of conduct, as Freeorbit does.
- `CONTRIBUTING.md`: How to report a bug, propose a change, build and test, and sign commits.
- `LICENSE`
- `README.md`: The Freeorbit agent workflow as one installable Claude Code plugin, `wf`, the scripts it runs, and the same skills for OpenCode.
- `ROADMAP.md`: What the kit means to build, with no dates.
- `SECURITY.md`: The kit runs inside your project as you: its scripts read your files, and its hooks can allow or block an agent's actions.
- `package-lock.json`: The lockfile, at the package's version; the package has no dependencies.
- `package.json`: The package: its wf command, the files it ships, and the kit's npm scripts.

## .claude-plugin/

- `marketplace.json`: The marketplace: its one plugin, wf, at the repository's root.
- `plugin.json`: The wf plugin's manifest: each skill folder, each agent, and the guard's hooks.

## .claude/skills/issues/

- `SKILL.md`: This repository's GitHub issue process: triage new issues (type, area, status, a templated comment), reproduce a bug as a failing test, take a fix through a pull request that closes the issue, and co…

## .github/

- `CODEOWNERS`
- `FUNDING.yml`
- `pull_request_template.md`: The pull request body's template, under the kit's fixed labels.

## .github/ISSUE_TEMPLATE/

- `bug_report.yml`
- `config.yml`
- `feature_request.yml`

## .github/workflows/

- `check.yml`
- `dco.yml`

## bin/

- `wf.mjs`: The kit's command line.

## dev/

- `bump.mjs`: `npm run bump <version> [title]`: the kit's version, written into every file that holds it: package.json, package-lock.json, the marketplace, and each plugin's plugin.json, which a test holds equal.
- `guard-timing.mjs`: Times the blind agents' guard hook on this computer, as Claude Code runs it: a new Node process per tool call, for the main session's call, a guarded agent's Read, a guarded agent's Grep over a folde…
- `hooks-timing.mjs`: Times the git hooks' path on this computer, as git runs it: a new Node process for `wf hooks pre-commit` on every commit and `wf hooks pre-push` on every push, each against Node's own start.
- `issue-reader.md`: You read the issues people opened on the freeorbit-workflow repository, and draft how each should be triaged.
- `issues.mjs`: This repository's own issue process, for the `issues` skill in .claude/skills.
- `lint.mjs`: The kit's lint and type check, as CI runs them: tsc and ESLint's promise rules on the JavaScript, ruff and pyright on the Python.
- `map.mjs`: `npm run map`: writes MAP.md, every tracked file of the kit by folder, each with what it is for, so a person or an agent finds the right file without opening many.
- `move.mjs`: `node dev/move.mjs <from> <to> [<from> <to> ...] [--write]`: moves kit files or folders with git mv, and rewrites every relative import, dynamic import, and `new URL("…", import.meta.url)` that point…
- `since.mjs`: Writes the version each setting arrived in, features/config/lib/since.json: `node dev/since.mjs` adds each setting it lacks, at package.json's version, and takes out each the kit no longer has.
- `smoke.mjs`: A new project's first hour on this computer, end to end, with the kit from this checkout: init, the docs check and the doctor, the branch hooks, the tracks, a question sheet, the web driver against a…

## dev/lint/

- `eslint.config.mjs`: ESLint's config for the kit's lint, which dev/lint.mjs runs: the recommended rules and typescript-eslint's promise rules.
- `package-lock.json`: The lint's tools' lockfile, which pins every package they need, with its hash.
- `package.json`: The lint's tools, for CI and dev/lint.mjs only: tsc, ESLint with typescript-eslint, and pyright, at pinned versions.
- `pyrightconfig.json`: pyright's config for the type check of the Python scripts.
- `requirements.txt`: ruff for the lint, pinned with the hash of each of its wheels.
- `ruff.toml`: ruff's config for the lint of the Python scripts: the rules it selects, and why each it leaves out is off.
- `tsconfig.json`: tsc's config for the type check of the JavaScript, and the program ESLint's promise rules read types from.

## docs/adoption/

- `existing-repos.md`: How a project that already has a repository, with its own branch names, commit subjects, hooks, and tracker, takes up the kit, and how its team works on Windows.

## docs/features/

- `ask-blocks.md`: How an ask page grows from a list of questions into a page made of parts: text, numbers, tables, diffs, charts, and the questions among them.
- `board-feedback.md`: How the client's feedback on the monday.com board could be fetched by story or area, kept as more than questions, answered in full sentences, and told apart by client.
- `board-sync.md`: How the kit shows a project's stories on a monday.com board for its client: the design `wf board` was built from, from v0.32.0, kept current with it.
- `check-groups.md`: Why the check workflow splits into groups, what it does by default, and what was weighed and left out.
- `chunk-evidence.md`: How a chunk gets a plan when it needs one, how a run of the real thing is recorded, and how everything that shows the chunk works is gathered on one page.
- `later-questions.md`: A question marked "Later" on an ask page keeps the options, reasons, and recommendation it was asked with, and the people who answer it see where it came from.
- `personal-settings.md`: Each person on an ask page or the team server keeps their own settings: how pages look and read, what their inbox shows, and what they are told.
- `review-gates.md`: How a project keeps its fixed review findings, holds a review before each commit and at each pull request, and shows a pull request what its review found and what was done.
- `review-ledger.md`: Why the review ledger is one file per pull request, and how its files are read as one.
- `screen-runs.md`: Two more runs for the chunk-end screen review, for when shared code reaches most screens.
- `settings-page.md`: One page to set the kit up in a new project and to change its settings later.
- `shared-ids.md`: How a new ID gets a number no other branch takes.
- `story-proof.md`: How a story's item on the board shows how the story was proven, and every pull request that built it.
- `team-server.md`: Ask pages, shared by a team working apart and by its client: one server everyone reaches over HTTPS, which keeps every page and answer on its own disk.

## docs/layout/

- `feature-switches.md`: Which features the kit has, which plugin ships each, what depends on what, and where turning one off breaks another.
- `project-structure.md`: A proposal: merge the kit's 8 plugins into one, and lay the repository out so each feature's parts sit in one folder.
- `restructure-plan.md`: Every step from today's kit to the one in [project-structure.md](project-structure.md), in order, with what each pull request holds and when it is done.

## docs/performance/

- `hot-paths.md`: Where the kit spends a person's time, how large the data it touches gets, and what each path may cost.

## docs/platforms/

- `windows.md`: How `wf app`, `wf screens`, `wf try`, and `wf design` run on Windows, natively, with no WSL, and what else in the kit reads the machine there.

## features/

- `index.mjs`: The feature registry: each feature a project can switch off, what it requires, and the parts it owns: its wf commands, kit docs, track gates, skills, agents, and config keys.

## features/app/

- `commands.mjs`: The wf commands the app feature adds: `wf app`, the app driver; `wf try`, a branch's app opened to try by hand; and `wf disk`, the disk check before a build.
- `feature.json`

## features/app/lib/

- `appsettings.mjs`: What `wf app` knows about the app before it starts anything: its settings from the config and the instance number, Chromium's arguments, the page among Chromium's targets, the psql and database paths…
- `disk.mjs`: `wf disk [--dry-run] [minimum GB]`: check free disk space, and clean only leftovers named in `disk` in the config, cheapest first.
- `driver.mjs`: `wf app`: drives the project's app for an agent.

## features/app/lib/page/

- `clickTarget.mjs`: What a click step names: `click Sage` or `click Sage in Scheme`, where the second names the group the element sits in, such as a form row's label.
- `input.mjs`: How `wf app` clicks and types: only what a person could.
- `inspector.mjs`: How `wf app` reaches the app's page: WebKit's remote inspector for the tauri kind, Chromium's debugging protocol for web, both through the one DevTools client in shared/browser/cdp.mjs.
- `keys.mjs`: `wf app press <keys>`: one key, or a combination, sent to whatever has the focus, as a person's keyboard sends it (#219):
- `page.mjs`: The scripts a driver runs in the app's page, as strings for Runtime.evaluate, and how a run step splits into words.
- `settle.mjs`: Waiting for a page that has rendered and stays, after an app starts: a debug build may rewrite generated code at launch, which makes the dev server reload the page once.
- `steps.mjs`: `wf app run`: several steps in one call, on one connection.
- `stitch.mjs`: `page <file>` for the tauri kind: WebKit shoots only the window, so the whole page is the window's tallest scrolling box, shot a window at a time and joined with ImageMagick, so what is below the fol…

## features/app/lib/try/

- `index.mjs`: `wf try`: open the project's app for a person, at a test-data scenario, in a throwaway data folder, so their real data is never touched.
- `open.mjs`: How `wf try` opens the app for a person, by `app.kind`, in the foreground, until they close it:
- `picker.mjs`: A live picker for `wf try`: arrow keys move, typing filters, Enter picks.

## features/app/lib/units/

- `beat.mjs`: The thread that beats for a lock's holder (holder.mjs), in a file of its own so it needs neither the process's environment nor its flags.
- `cause.mjs`: Why an app or a server stopped, in one line, from its log: the driver puts it first in a failed start's error, and wf screens reports it per screen, so a panic is named even under a long backtrace an…
- `holder.mjs`: A holder of one of the app's locks that is still working: it beats, and a waiter tells it from one that died.
- `runner.mjs`: How `wf app` starts the project's servers and the app, and stops them.
- `start.mjs`: How `wf app` starts the app safely: the web kind's shared servers and this instance's Chromium, or the tauri kind's shared Vite and debug binary, each as a unit under the memory cap and time limit, t…
- `supervisor.mjs`: What starts one unit for the Windows process runner (runner.mjs), and stays while it runs.

## features/app/skills/app-testing/

- `SKILL.md`: Runs, tests, and debugs the project's Tauri desktop app without the user, on Linux: runs the project's checks, launches the app on the user's screen under a memory cap, reads the window text and cons…

## features/app/skills/disk-check/

- `SKILL.md`: Cleans only this project's leftovers, each time it runs: test output, then build output untouched for a week, then, only when space is short, incremental build data.

## features/app/skills/web-app-testing/

- `SKILL.md`: Runs, tests, and debugs the project's web app without the user, on Linux, macOS, or Windows: runs the project's checks, starts its servers and a headless Chromium under a memory cap where the system…

## features/app/test/

- Tests: `app.test.mjs`, `console-browser.test.mjs`, `disk.test.mjs`, `driver.test.mjs`, `holder-blocked.test.mjs`, `holder-gone.test.mjs`, `holder-wait.test.mjs`, `keys.test.mjs`, `reachable.test.mjs`, `real-input-browser.test.mjs`, `runner.test.mjs`, `settle.test.mjs`, `stitch.test.mjs`, `try.test.mjs`

## features/app/test/fixtures/

- Fixtures: `holder.mjs`, `web-app.mjs`

## features/ask/

- `commands.mjs`: The wf commands of ask pages, always on: `wf ask`, an ask page built and its answers read; `wf view`, the ask-pages server; and `wf choose`, a choice page's spec for wf ask.

## features/ask/lib/

- `advice.mjs`: Advice on a page that builds but could ask better: grouping, the template it fits, its pictures, and the wording problems that stop it.
- `blocks.mjs`: An ask page's blocks: the parts a page shows around its questions, checked and made ready here so the page only draws data.
- `buildorder.mjs`: The chunks of the build order a question left for later may be asked again at: Later's "Ask again" offers them, and wf ask record takes one only when the build order still lists it.
- `claudetheme.mjs`: The Claude Desktop theme on this machine, so an ask page can look like the app beside it.
- `command.mjs`: `wf ask`: ask a person on a page beside the chat.
- `fieldnames.mjs`: Every field a spec may carry, by place, so a misspelt one is named and never silently dropped.
- `fields.mjs`: `wf ask fields <part>`: one template's, question type's, or block's fields and limits, so an agent reads a few lines in place of the whole skill.
- `markdown.mjs`: The Markdown an ask page draws, as the page parses it: the kit loads the page's own parser (features/ask/lib/browser/markdown.js), as rules.mjs loads its rules, so the checks and the tests read what…
- `page.mjs`: The ask page: one HTML file per spec, under .cache/view/ask/<id>/, with its pictures copied beside it.
- `placeholder.mjs`: A stand-in picture for the ask page examples, so `wf ask example <template>` builds as it is in a project that has none of the screens it names.
- `questions.mjs`: One question of a spec checked: its type, options, pictures, rows, fields, owners, and follow-up condition, with the sizes each keeps to.
- `rules.mjs`: The page's own rules, loaded from the file the page runs (features/ask/lib/browser/state.js and settingsrules.js): what an answer is, when a follow-up shows, whether a number is on a scale, and what…
- `sources.mjs`: The named sources a table block can show: logs the kit already keeps, read when the page is built.
- `spec.mjs`: An ask page's spec: what `wf ask page` reads.
- `styles.mjs`: The ask pages' and the inbox's styles: the parts in features/ask/lib/browser/style, joined in file order (10 the tokens, 20 the frame, 30 pictures, 40 the footer, popovers, receipt, and inbox, 50 blo…
- `templates.mjs`: The kit's ask-page templates, a launch page's runs and options, and a project's own templates kept as data: each expands its items into plain questions, so the page, the answers, and the record read…
- `topics.mjs`: The pages of a settings page: how its settings are laid out, apart from the rows its answers are kept by.

## features/ask/lib/browser/

- `find.js`: The search of a settings page, apart from the page so the kit's tests run it too: which of its entries a person's words mean, the likeliest first.
- `inbox.js`: The inbox page in the browser: every ask, waiting ones first, read from /__hub/inbox every few seconds, with the waiting count in the tab's title.
- `look.js`: The look of ask pages and the inbox, shared by both: a theme (the Claude Desktop theme, any palette it bundles, or one of the kit's), an accent colour over it, light or dark, density, text size, and…
- `markdown.js`: The Markdown an ask page draws: a text block, and the agent's replies when a person asks for more.
- `motion.js`: How ask pages and the inbox move, in one place: one rhythm of timings and one curve, and the few moves every part uses.
- `settingsrules.js`: The rules of a settings page: what a value must be, which settings are asked, what changes, what is missing or wrong, and what is recommended.
- `shared.js`: Small display helpers the ask pages and the inbox share, so a label reads the same in both.
- `state.js`: What an answer is, and every way the page changes one, in one place: a question's own controls, the bulk actions, and the send panel all call these, so they cannot drift apart.
- `themes.json`: The ask pages' colour themes.

## features/ask/lib/browser/page/

- `10-frame.js`: The ask page in the browser.
- `20-pictures.js`: One part of the ask page's script.
- `30-question.js`: One part of the ask page's script.
- `35-answers.js`: One part of the ask page's script.
- `36-settings.js`: One part of the ask page's script.
- `37-rows.js`: One part of the ask page's script.
- `38-suggest.js`: One part of the ask page's script.
- `39-pages.js`: One part of the ask page's script.
- `40-bulk.js`: One part of the ask page's script.
- `45-launch.js`: One part of the ask page's script.
- `50-navigation.js`: One part of the ask page's script.
- `60-send.js`: One part of the ask page's script.
- `70-asks.js`: One part of the ask page's script.
- `75-live.js`: One part of the ask page's script.
- `77-more.js`: One part of the ask page's script.
- `78-collab.js`: One part of the ask page's script.
- `79-origin.js`: One part of the ask page's script.
- `80-blocks.js`: One part of the ask page's script, joined in file order with the others inside a single function (see features/ask/lib/page.mjs); not a script on its own.
- `85-charts.js`: One part of the ask page's script.
- `86-erd.js`: One part of the ask page's script.
- `90-build.js`: One part of the ask page's script.

## features/ask/lib/browser/style/

- `10-tokens.css`
- `20-frame.css`
- `30-pictures.css`
- `40-chrome.css`
- `50-blocks.css`
- `60-answers.css`
- `62-settings.css`
- `70-charts.css`
- `72-erd.css`
- `80-live.css`
- `85-more.css`
- `88-collab.css`
- `89-origin.css`
- `95-own.css`

## features/ask/lib/choose/

- `chunk.mjs`: Chunk start's choice page: which chunk to start or carry on, or a quick fix outside any chunk, from the build order, the done list, and the open questions.
- `index.mjs`: `wf choose <point>`: a launch page's spec for one of the kit's choice points, written from the project's state, for `wf ask page -`.

## features/ask/lib/command/

- `answers.mjs`: `wf ask answers`, `import`, `export`, and `history`: the answers to a page, shown, brought back from an exported page, written out as one file, and every round kept.
- `build.mjs`: `wf ask templates`, `example`, `fields`, `page`, `open`, and `model-check`: what a page is built from, the page built and opened, and whether the migrations build the data model it approved.
- `context.mjs`: What every `wf ask` subcommand starts from: the project, its own templates and parts, the page asked about, and the team server it went to, if any.
- `record.mjs`: `wf ask record`, and `wf question ask`: the answers recorded to the logs, each question left for later sent to the team server, and the open questions asked again on a page of their own.
- `remove.mjs`: `wf ask remove` and `prune`: the pages done with, removed here and on the team server they went to.
- `talk.mjs`: `wf ask live`, `reply`, and `more`: what the agent says on a page still open, a live page's status, a reply under a question, and more where the person asked for it, each drawn in place.
- `wait.mjs`: `wf ask wait`: block until a page's answers are sent, or the person asks for more, telling them on the desktop that an agent waits.

## features/ask/lib/erd/

- `erd.mjs`: A data model for an ask page's erd block and its datamodel template: tables, their columns and keys, and the links between them, from tables the spec lists or from the project's SQLite migrations.
- `model-check.mjs`: `wf ask model-check <id> | --chunk <chunk>`: at chunk end, whether the project's migrations build the data model the person approved on a datamodel page, with the deletes and links they chose there.
- `sqlite-read.mjs`: Reading a project's SQLite migrations, for an ask page's data model (features/ask/lib/erd/erd.mjs): run in a process of its own, which schemaOf starts with the files on stdin and a time limit, so a m…

## features/ask/lib/life/

- `answers.mjs`: An ask page's answers: checked against the spec they answer, written as Markdown for the agent and the record, and turned into rows of the decisions and open-questions logs.
- `later.mjs`: The page of questions left for later: each question as it was asked, with its options, their reasons, the recommendation, its details and pictures, and the note left with it, under a section that say…
- `live.mjs`: What an ask page says between builds: a live page's status while a step runs, the agent's replies under questions, every round of answers sent, and what changed since the page was last asked.
- `more.mjs`: Asking the agent for more, on a page still open: the person asks for more on one question, or on the page, or proposes an option; the agent, woken by `wf ask wait`, answers in place with blocks (Mark…
- `prune.mjs`: Which ask pages a clean-up may remove: `wf ask prune` and `wf disk`.
- `store.mjs`: Where an ask page and its answers live on disk, under a project's .cache/view: the one place that knows the layout.

## features/ask/lib/view/

- `command.mjs`: `wf view`: the shared ask-pages server that serves every project's ask pages, and the commands around it.
- `desktop.mjs`: Desktop notifications from the ask-pages server.
- `harness.mjs`: Which agent harness runs this command, so an ask page opens where the person looks: Claude's desktop app has its own browser pane, Orca has a browser tab per worktree, and a plain terminal has the sy…
- `hub.mjs`: One ask-pages server for the whole machine, so several sessions, projects, and worktrees can ask at once.
- `inbox.mjs`: The inbox at the shared server's front page: every ask from every project and session, waiting ones first, so a person answers them in one place.
- `serve.mjs`: `wf view serve`: the ask-pages server, one for the machine.
- `settings.mjs`: The ask pages' settings, kept by the server for this user, so the look and the inbox's filters outlive a browser that forgets its storage, such as a new session's browser pane.
- `view.mjs`: Where question sheets and ask pages are served from, so they open in a browser pane beside the question: the `ask-pages` preview server in .claude/launch.json, `wf view serve`, serving .cache/view on…
- `waiting.mjs`: Whether an agent is waiting on an ask page right now, and telling the person so.

## features/ask/lib/view/serve/

- `archive.mjs`: Archiving an ask in the inbox, or taking it back: one ask, or the answered ones at once, from the server's own inbox with its token.
- `files.mjs`: What the ask-pages server serves from a project's .cache/view: a file the path names, inside the folder through no link; an ask page with its own token, the answers last sent to it, and the person's…
- `inbox-list.mjs`: The local hub's inbox: every ask page of the registered projects, each a line made from its files and kept until they change, waiting ones first; and the short list an open page polls.
- `writes.mjs`: The writes an ask page makes to the ask-pages server: its answers, an ask for more, a desktop notification, and the person's settings.

## features/ask/skills/ask-page/

- `SKILL.md`: Asks a person on a page beside the chat instead of the question tool: any number of questions, pictures with boxes and pins, frame-against-app compares, rankings, plan approvals, sign-offs, and test-…

## features/ask/skills/ask-page/answers/

- `release.json`

## features/ask/skills/ask-page/blocks/

- `charts.json`
- `release-checks.json`
- `review-findings.json`
- `status.json`
- `steps.json`

## features/ask/skills/ask-page/examples/

- `batch.json`
- `compare.json`
- `datamodel.json`
- `decision.json`
- `frame-review.json`
- `launch.json`
- `naming.json`
- `plan.json`
- `rank.json`
- `settings.json`
- `signoff.json`
- `status.json`
- `storyboard.json`
- `testdata.json`
- `triage.json`

## features/ask/skills/ask-page/project-template/

- `dependency-review.json`
- `dependency-review.spec.json`

## features/ask/skills/ask-page/reference/

- `answer-types.md`: The richer question types, follow-ups, owners, and boxes, for the `ask-page` skill.
- `blocks.md`: What a page can show around its questions, for the `ask-page` skill.
- `live.md`: Live pages, replies, history, changes, steps, and saying a page is waiting, for the `ask-page` skill.
- `many-sessions.md`: How one ask-pages server serves every project and session, for the `ask-page` skill.
- `project-templates.md`: A template kept as data in the project, for the `ask-page` skill.
- `team.md`: Ask pages shared by a team working apart, and its client, for the `ask-page` skill.
- `templates.md`: Each template's items field, and what each item becomes, for the `ask-page` skill.
- `the-page.md`: What the person sees and uses.

## features/ask/test/

- Tests: `answers.test.mjs`, `ask.test.mjs`, `blocks.test.mjs`, `choose.test.mjs`, `erd-life.test.mjs`, `erd.test.mjs`, `grouping.test.mjs`, `harness.test.mjs`, `later.test.mjs`, `limits.test.mjs`, `live-poll.test.mjs`, `live.test.mjs`, `markdown.test.mjs`, `more.test.mjs`, `motion.test.mjs`, `page-browser.test.mjs`, `page-more-browser.test.mjs`, `page-script.test.mjs`, `parts.test.mjs`, `prune.test.mjs`, `richer.test.mjs`, `settings-browser.test.mjs`, `settings-find.test.mjs`, `settings.test.mjs`, `setup-browser.test.mjs`, `topics.test.mjs`, `view-serve.test.mjs`, `wait-rebuild.test.mjs`, `waiting.test.mjs`, `walks.test.mjs`

## features/ask/test/fixtures/

- Fixtures: `ask.mjs`, `page-browser.mjs`

## features/board/

- `commands.mjs`: The wf commands the board feature adds: `wf board <setup | plan | sync | read | feedback | drafts | log | mail | reply | post>`, the client's board on monday.com.
- `docchecks.mjs`: What the board adds to doc:check: the feedback log's shape, and its settings, while a board is set, as the board-sync workflow and its shell step would carry them.
- `evidence.mjs`: The board's part of a chunk's evidence page: what the client and the team asked for on the chunk's stories, and what came of each, from the feedback log.
- `feature.json`
- `files.mjs`: The files the board writes into a project: the board-sync workflow, which `wf github sync` writes while a board is set and the board is on.
- `guard.json`

## features/board/agents/

- `feedback-reader.md`: Blind reader of the client's monday.com comments for board feedback.

## features/board/lib/

- `clients.mjs`: Who wrote a comment: a named client, from `board.clients`, a guest it does not name, or the team.
- `due.mjs`: `wf board log due`: the requests whose work is finished while their row still says planned or asked, so the client has not been told.
- `feedback.mjs`: `wf board feedback`: the client's comments on the board, read back as open questions (docs/features/board-sync.md).
- `frames.mjs`: The frame pictures on each story's item, while board.show.frames is on, and the built screens on a Built story's item, while board.show.screenshots is on (docs/features/board-sync.md).
- `index.mjs`: `wf board setup | plan | sync`: the project's stories, and the work items of any listed plan doc (work.mjs), shown on a monday.com board, one way (docs/features/board-sync.md).
- `items.mjs`: What the story sync (index.mjs) and the work sync (work.mjs) share: an item's column text, a diff line cut to fit, a pinned comment planned, written, compared with what monday kept, and checked after…
- `log.mjs`: The feedback log: each thing the client or the team asked for on the board, or a client in an email, one row a point, under its story's heading (docs/features/board-sync.md#the-feedback-log):
- `logcommand.mjs`: `wf board log`: the feedback log listed, points added to it from the checked drafts, and a row's outcome set.
- `mail.mjs`: An email file taken apart: who it says it is from, when, its subject, and its text, the thread under it too.
- `mailcommand.mjs`: `wf board mail`: a client's email, saved to a file by a person, drafted by the blind reader as a comment is, for `wf board log add`.
- `monday.mjs`: A small monday.com GraphQL client for `wf board`.
- `points.mjs`: The feedback reader's drafts: each comment's gist and its points, one for each thing it asks or says, checked against their shape before anything is logged or posted (SB-3).
- `proof.mjs`: How each acceptance line of a story was checked, for its pinned comment while board.proof is on: read from the proof file `wf done chunk` commits for each of its chunks (docs/lib/logs/proof.mjs), eac…
- `prs.mjs`: The pull requests of a story's chunks as the board shows them: the one that closed each, from git history (git/lib/prs.mjs), so `wf board plan` shows the same links locally as sync does in CI, every…
- `read.mjs`: `wf board read`: the comments in a scope drafted by the blind reader, run here with no tools, and checked.
- `reply.mjs`: `wf board reply` and `wf board post`: what the bot says to the client's comments, in its set words (voice.mjs) or in words a person approved (words.mjs), a reply it gave before put in other words, an…
- `scope.mjs`: Which of the board's comments one `wf board feedback` or `read` shows: the stories, areas, clients, and days its flags name, and with `--again` those already handled there.
- `settings.mjs`: Checks on the `board` config that the board commands, wf github, and doc:check share.
- `setup.mjs`: `wf board setup [--create]`: the board's columns, status labels, done labels, rollups, and grouped views against the config, and with --create, what is missing made and what differs fixed.
- `status.mjs`: A story's status for the board, from the build order (docs/features/board-sync.md#status):
- `voice.mjs`: Everything the board's bot says, in one place, but for how a line was checked (features/proof/lib/said.mjs).
- `wanted.mjs`: What the board should hold, from the repo: each story's values and its acceptance comment, and the client's open questions.
- `words.mjs`: Words a person or an agent writes for the bot to post on the board, as a reply or a new comment: read from a file, checked, laid out, and shown before they are posted (docs/features/board-sync.md#wri…
- `work.mjs`: Work items on the board: the work of an area that is not a story, from its plan doc (docs/features/board-sync.md#work-items).
- `workflow.mjs`: The board-sync workflow, which `wf github sync` writes through the board's files.mjs, and the steps that install a project's packages in it.

## features/board/skills/board-feedback/

- `SKILL.md`: Turns the client's comments on the project's monday.com board into rows of the feedback log, and into open questions where the team must decide, and replies as the board's bot, after the person's yes…

## features/board/test/

- Tests: `board.test.mjs`, `ci.test.mjs`, `feedback.test.mjs`, `frames.test.mjs`, `log.test.mjs`, `mail.test.mjs`, `multilevel.test.mjs`, `notes.test.mjs`, `pinned.test.mjs`, `proof.test.mjs`, `pulls.test.mjs`, `retry.test.mjs`, `review.test.mjs`, `work.test.mjs`, `written.test.mjs`

## features/board/test/fixtures/

- Fixtures: `build-order.md`, `chunks-done.md`, `monday-keeps.mjs`, `user-stories.md`

## features/checks/

- `commands.mjs`: The wf command of the checks, always on: `wf check [--all | --slow] [--fresh] [--group <name>] [--list-groups] [--stream]`, the project's check steps, in groups, with each step's pass remembered.

## features/checks/lib/

- `checkgroups.mjs`: The check's groups: the steps of `check.steps` split into parallel jobs of the check workflow, by each step's `group`.
- `checkpass.mjs`: A step's pass, remembered: when a step with `paths` passes on this computer, wf check keeps a hash of what it read, and the next run does not run it again while that hash holds.
- `checks.mjs`: `wf check [--all | --slow] [--fresh] [--group <name>] [--list-groups] [--stream]`: the project's checks from `check.steps`, in order, one line each.

## features/checks/test/

- Tests: `checks.test.mjs`, `groups.test.mjs`, `pass.test.mjs`

## features/config/

- `commands.mjs`: The wf commands of the config, always on: `wf config`, the project's settings over the kit's defaults, or one of them, with `set` and `unset` to change them, and the page of settings; `wf roles`, who…

## features/config/lib/

- `aftersync.mjs`: Brings a project in step with a config just written: its docs, its agent files, and its GitHub files, as `wf docs sync`, `wf ai:sync`, and `wf github sync` do; and says what no sync can do, such as t…
- `areas.mjs`: What an area's entry in the config must be: an id and a story prefix the kit's IDs and folders can carry, and a docs folder inside the project.
- `care.mjs`: What a person should read before a setting is changed: one that runs commands, loosens a protection, deletes files, sends pages elsewhere, or makes a check less.
- `config.mjs`: Loads a project's .workflow/config.json over the kit's defaults, and finds the project from where the agent or person runs, never from the kit's own location (K0: an installed kit lives elsewhere).
- `defaults.mjs`: The kit's defaults, each with the reason it has that value.
- `descriptions.mjs`: What each setting in .workflow/config.json does, one sentence a key.
- `doc.mjs`: The config's schema and its reference doc, both made from the defaults, the reasons, and the one-line descriptions in descriptions.mjs.
- `entries.mjs`: The settings that hold a list of entries, or a map of a project's own names, as the settings page edits them: each entry a card with a field for every key the kit reads (features/config/test/settings…
- `featurespage.mjs`: `wf features --ask`: an ask page with one choice per feature, auto, on, or off, each saying what it does now and what turning it off removes; and `wf features --from <ask id> [--write]`, which reads…
- `fresh.mjs`: The settings that are new to a project after it upgrades the kit: which version each setting arrived in (since.json, which dev/since.mjs writes), the line `wf docs sync` says when the schema it repla…
- `limits.mjs`: What each setting's value must be, for the settings page to say as it is typed: the numbers' least and most, the texts' shapes, the lists that may be empty or hold only words there are, and the ones…
- `lists.mjs`: The closed sets of words some settings take, as choices on the settings page, read from where the kit keeps them, so a rubric or a doc it gains is there to pick.
- `morewords.mjs`: The words of every setting that is not among a row's main ones (presentation.mjs), shown under More settings on the settings page, when an upgrade brings one, and when the agent suggests one: its lab…
- `pageanswers.mjs`: Reads what a person sent on an ask page of the config's: the features page's and the settings page's answers, only those to the page as it is now, so picks made over an older config are never applied.
- `pagerefusals.mjs`: Says why the config would refuse what a person sends on the settings page, by the same checks the writer runs, while the page is still open to put it right.
- `presentation.mjs`: The words of the settings page (wf config --ask): each row, a feature or a part that is always on, with its name and what it does, and its main settings, each with a label, what choosing it changes,…
- `recommend.mjs`: What the settings page recommends in this project, by a few plain rules over its config and its files, read here and nowhere else: each a value, why, and where that was seen.
- `refs.mjs`: A project's own names: its branch pattern, and how a commit subject starts.
- `roles.mjs`: Who decides what.
- `set.mjs`: `wf config set <key> <value> [<key> <value> ...]` and `wf config unset <key> ...`: change settings in .workflow/config.json without opening it.
- `settingsmap.mjs`: Where each setting stands on the settings page, which sets a project up too (wf config --ask, wf init --ask): twelve pages in four families, each with its groups, the words a person might search by,…
- `settingspage.mjs`: `wf config --ask [row]`: the settings page's spec, for `wf ask page -`: a row for each feature with its switch and its main settings, then the parts that are always on, each setting with what it is n…
- `since.json`
- `suggest.mjs`: What the agent recommends on an open settings page, `wf ask more settings <row> --recommend`, checked before the person sees it: each a real setting, a value it can hold, and a reason.
- `switches.mjs`: Which features are on in a project: its switches in .workflow/config.json, and under "auto" whether its .claude/settings.json enables the wf plugin.
- `types.mjs`: What kind of value each setting takes: text, a number, true or false, a list of one of them, or a group.
- `write.mjs`: The one writer of .workflow/config.json: a list of edits, { path, value } or { path, unset: true }, each path dotted, turned into the file's next text and everything that would be wrong with it, befo…

## features/config/skills/workflow-config/

- `SKILL.md`: Changes how this project uses the workflow kit, its features and settings in .workflow/config.json.

## features/config/test/

- Tests: `cli.test.mjs`, `config.test.mjs`, `descriptions.test.mjs`, `features.test.mjs`, `featurespage.test.mjs`, `featureswitch.test.mjs`, `fresh.test.mjs`, `refs.test.mjs`, `roles.test.mjs`, `set.test.mjs`, `settingsmap.test.mjs`, `settingspage.test.mjs`, `suggest.test.mjs`, `types.test.mjs`, `write.test.mjs`

## features/design/

- `asks.mjs`: What design adds to ask pages: each frame's picture, by the frame's name, for the chunk page's panel.
- `commands.mjs`: The wf commands the design feature adds: `wf design <render | check | storyboard | annotate>`, design frames, their pictures, and question sheets.
- `docchecks.mjs`: What design adds to doc:check and doc:facts: each frame and its screen-list row, and the storyboards; and the screens' status line.
- `feature.json`

## features/design/lib/

- `annotate.mjs`: `wf design annotate`: label pictures for a visual question to a person, mark where to look, and join them into one sheet.
- `check.mjs`: `wf design check`: open design frames at each window size in `design.check.sizes` and list what runs past the window or is cut off inside its box.
- `docchecks.mjs`: The design feature's own doc:check and doc:facts lines, for every project with screen lists: each frame has its row in its area's screen list and each row its frame, a frame sits in its section's fol…
- `frames.mjs`: Where each design frame and its picture live.
- `index.mjs`: `wf design <render | check | annotate | storyboard>`: the design module's commands, each reading the folders and sizes in `design` in the config.
- `render.mjs`: `wf design render`: each HTML frame to its PNG review copy, through headless Chromium's debugging protocol.
- `same-picture.mjs`: Whether a picture drawn again is the one already kept.
- `storyboard.mjs`: `wf design storyboard`: writes each area's storyboard, its review PNGs in the order its screen list gives them, under the screen list's headings, with the stories and the caption.

## features/design/skills/design-frames/

- `SKILL.md`: Draw, change, render, and read design frames.

## features/design/test/

- Tests: `design.test.mjs`, `docchecks.test.mjs`, `render.test.mjs`, `same-picture.test.mjs`

## features/docs/

- `commands.mjs`: The wf commands of the docs, always on: `wf doc:find`, `wf doc:facts`, and `wf doc:check`, the docs' entries, facts, and checks; `wf docs sync | languages`, the kit's docs kept in step; `wf id`, wher…

## features/docs/lib/

- `check.mjs`: Facts about the docs that nobody checks by hand: links that lead nowhere, a doc missing from the index, story IDs no story file defines, a chunk whose status does not match its place, an area's step…
- `chunkplan.mjs`: A chunk's plans and runbooks: the docs for its work that is not a story, or the reason it needs no plan.
- `extensions.mjs`: A project's own checks and facts, loaded from the modules its config lists under `extensions`, as paths from the project root.
- `facts.mjs`: Where the work stands, and how the docs are growing, as facts for a person or a model to judge.
- `lanes.mjs`: Lanes: one chunk split so a front-end and a back-end developer build at once, each in a worktree of their own.
- `languages.mjs`: The languages a project's files show, from its manifests and file names, as globs for review.languages: what wf docs languages suggests.
- `plan.mjs`: Reads an area's plan doc: the work before and around its stories that is not a story, in the shape writing-docs.md#plan-docs gives:
- `screens.mjs`: The one list of screens to check, read from every screens.md, and where a screen's built picture is kept.
- `shape.mjs`: Pure readers of a Markdown doc's shape: links, headings, blocks, and the table and log forms the workflow's logs keep.
- `stories.mjs`: Reads the stories out of a project's story files, in the shape writing-docs.md gives:
- `table.mjs`: The two things every Markdown table the kit writes or checks needs: a value made safe for one cell, and a cell's length in words.

## features/docs/lib/ids/

- `clash.mjs`: `wf id --clashes`: the IDs this branch defines that main, or another open branch, defines too, for something else.
- `find.mjs`: `wf id <ID> [--all]`: where an ID is defined, and every place that cites it, across the docs, the logs, the spec, and the code.
- `ids.mjs`: Every ID the workflow makes, in one place: its kind, its pattern, an example, what it names, and where it is defined, and the patterns that find one inside text.
- `next.mjs`: `wf id next <kind> [area] [--count <n>]`: reserve the next ID of a kind a person or an agent writes by hand, such as a story, a chunk, or a plan step, and print it.
- `renumber.mjs`: `wf id renumber [--write]`: give each ID of this branch that clashes (clash.mjs) a new, reserved one, wherever this branch wrote it.
- `reserve.mjs`: The shared ID counter: the last number each series was given, kept on origin in the ref refs/wf/ids, so branches made side by side never take the same one.
- `seen.mjs`: The highest number each run of IDs has reached anywhere this clone can see: every branch, origin's and its own, and every worktree's files, uncommitted ones included.

## features/docs/lib/logs/

- `chunkQuestions.mjs`: `wf question table`: the questions this branch asked, for its pull request's body, as one table:
- `decisions.mjs`: The decisions log: one file per area and per project-wide topic, under logs.decisions, each a short table, newest on top:
- `live.mjs`: What a live check in a chunk's proof file (proof.mjs) must be to go to the client: a dated try of the real thing, saying where it ran, in words that hold nothing of the team's.
- `proof.mjs`: A chunk's proof file, `<logs.proof>/<chunk>.md`: how each acceptance line of its stories was proven, which `wf done chunk` writes once every gate passed, and the walks the owner signed off on the sig…
- `questions.mjs`: The open questions log and the resolved questions beside it.
- `records.mjs`: The docs where a try of the real thing may be written up, for `wf proof sentences` to list and `wf evidence` to read: which files they are, whether one is named after a chunk, and a doc's lines with…
- `runs.mjs`: The record of a run: someone doing the real thing by a runbook or a plan, such as a restore, a deploy, or a trial.
- `union.mjs`: The append-only logs merge by union, so rows two branches add both land (audit W-13).

## features/docs/lib/sync/

- `featureblocks.mjs`: A kit doc's lines that belong to one feature, kept or dropped by the project's switches as wf docs sync writes the doc (docs/layout/feature-switches.md).
- `index.mjs`: The docs index's kit tables, written by `wf docs sync` between `<!-- wf:index name -->` and `<!-- /wf:index name -->` lines in docs.index:
- `sync.mjs`: The kit's generic docs, copied into a project with its own parts kept: the workflow docs into docs.workflow, and the root ones, such as AGENTS.md, into the project's root.

## features/docs/skills/doc-find/

- `SKILL.md`: Prints the doc entries that start with an ID, a date, or a heading: a section, a table row with its header, or a bullet with its lines.

## features/docs/templates/

- `data-model.md`: What this area keeps, how it is shaped, and what removes it.
- `plan.md`: The work for this area, or this chunk, that is not a story, in order, with where each step stands.
- `runbook.md`: When to follow this, and what is true once it is done.

## features/docs/test/

- Tests: `cells.test.mjs`, `check.test.mjs`, `chunk-questions.test.mjs`, `cli.test.mjs`, `data-model.test.mjs`, `decisions.test.mjs`, `docs-screens.test.mjs`, `extensions.test.mjs`, `featuredocs.test.mjs`, `idclash.test.mjs`, `ids.test.mjs`, `lanes.test.mjs`, `languages.test.mjs`, `questions.test.mjs`, `renumber.test.mjs`, `reserve.test.mjs`, `runs.test.mjs`, `shape-check.test.mjs`, `shape-facts.test.mjs`, `shape-find.test.mjs`, `stories.test.mjs`, `sync.test.mjs`, `union.test.mjs`

## features/docs/test/fixtures/questions/

- Fixtures: `old-open.md`, `open.md`, `resolved.md`

## features/e2e/

- `choose.mjs`: The end-to-end test's choice page: which area to walk, with each area's journeys counted from its test-data spec.
- `feature.json`
- `guard.json`

## features/e2e/agents/

- `e2e-tester.md`: Blind end-to-end tester for the app or one area.

## features/e2e/skills/e2e-test/

- `SKILL.md`: Tests the app or one area end to end, as a person would: a blind tester agent walks each test-data journey through the running app on its synthetic scenario, checks every story's acceptance lines on…

## features/e2e/test/

- Tests: `choose.test.mjs`

## features/git/

- `commands.mjs`: The wf commands of git, always on: `wf github <sync | check | track | ruleset | labels>`, the project's GitHub files and a pull request's track, and `wf hooks <install | pre-commit | pre-push>`, the…

## features/git/lib/

- `changes.mjs`: The files a branch changes from its base: its commits and untracked files on a computer, and on a pull request in CI the merge commit's, as the check workflow's changes job reads them.
- `github-issues.mjs`: The issue side of `wf github`: the story and bug forms and the issue chooser's config.yml, which `wf github sync` writes while github.issueTemplates is on, and the labels `wf github labels` compares…
- `github-text.mjs`: What every file wf github sync writes shares: the mark that tells the kit's files from the project's own, and how a value goes into YAML safely.
- `github-workflows.mjs`: What the generated workflows share, git's and each feature's: the pinned actions, the checkout and run steps, the kit a workflow installs at the lockfile's commit, and how a generated file stands aga…
- `github.mjs`: `wf github sync | check | track | ruleset | labels`: the project's GitHub files, from the `github` key in its config (audit W-12).
- `hooks.mjs`: The git hooks that hold branches.md: nothing is committed or pushed to a protected branch (the base, or a release line), and a pushed branch is named <scope>/<slug>, with its scope from `scopes` or a…
- `prs.mjs`: Each chunk's pull requests, from git history: the squash commit that added a chunk's row to the done list, whose subject ends with "(#N)", as GitHub writes it, or a merge commit's "Merge pull request…
- `remote.mjs`: The repository's web address, for a link to its pull requests and commits: from CI's own variables, else the origin remote, with any token in its URL left out.
- `track.mjs`: A pull request's track, from the `Track:` line of its body: `quick`, `area <id>`, or `chunk <id>`, several chunks with commas, and `(follow-up)` after each chunk already done.

## features/git/skills/commit/

- `SKILL.md`: Commits changes with a scope-first subject, or the project's ref-first one, and an ID-first body, grouped under the format's fixed labels, such as Decisions, Features, and Fixes, when it mixes kinds.
- `message-format.md`: How a commit message or a pull request's title and body are written.

## features/git/skills/handoff/

- `SKILL.md`: Writes a local handoff so another AI coding tool can continue the current task.

## features/git/skills/handoff-resume/

- `SKILL.md`: Reads the local agent handoff, reconciles it with the current repository, and continues the task.

## features/git/skills/pull-request/

- `SKILL.md`: Proposes a pull request and waits for a yes before pushing or opening it, then squash-merges it on a second yes from whoever holds the merge.

## features/git/test/

- Tests: `changes.test.mjs`, `cli.test.mjs`, `github.test.mjs`, `hooks.test.mjs`, `remote.test.mjs`, `track.test.mjs`, `workflow-changes.test.mjs`, `workflow-golden.test.mjs`

## features/git/test/fixtures/workflows/

- Fixtures: `board-npm.yml`, `board-own.yml`, `board-pnpm.yml`, `board-pulls.yml`, `check-groups.yml`, `check-plain.yml`, `review-both.yml`, `review-comment.yml`, `review-gate.yml`, `review-summary.yml`, `track.yml`

## features/guard/

- `guard.mjs`: The blind agents' guard (audit W-08), a PreToolUse hook.
- `hooks.json`: The guard's PreToolUse hook, for Claude Code.
- `policy.mjs`: The blind agents' policies, for the guard: each agent's from its feature's guard.json, with the project's config values put in where the policy names them.
- `program.mjs`: How the guard, and the kit's shell helpers, find git and any program on Windows: on PATH alone, by its full path.
- `rg-types.json`: The file names each ripgrep type reads, from ripgrep 16's type list, for a blind agent's Grep with a type.

## features/guard/test/

- Tests: `guard.test.mjs`, `unguarded.test.mjs`

## features/proof/

- `commands.mjs`: The wf commands of the proof, always on: `wf proof --chunk <id>`, how each acceptance line of a chunk already done was shown, written down when its chunk end did not, and `wf proof sentences --chunk…

## features/proof/lib/

- `cites.mjs`: Which tests name an ID: each test of a Rust, JavaScript, or Python file, with the comments above it, and every test file as a whole.
- `cli.mjs`: `wf proof --chunk <id>` and `wf proof sentences --chunk <id>`, for every project, whatever features are on.
- `files.mjs`: What the proof files of a project's chunks say of its acceptance lines, read together by the plain rules (rule.mjs): which file speaks for a line, each line's latest sign-off, the row that stands for…
- `gaps.mjs`: doc:check's look at the chunks a branch moves to the done list: whether each one's proof file says how every acceptance line of its stories was shown.
- `livechecks.mjs`: A chunk's live checks, the dated tries of the real thing its proof file may hold for the client (docs/lib/logs/live.mjs): where one may be written up, for `wf proof sentences` to list, and whether ea…
- `part.mjs`: A chunk's part of its proof file: how each acceptance line of its stories was proven, from the chunk trace (trace.mjs), each test by its name, and each walk as the owner signed it off; and the writin…
- `plain.mjs`: What the chunk end, the evidence page, and wf testdata say of a chunk's acceptance lines by the plain rules, which hold while testdata is off or no area has a test-data spec (rule.mjs): the gate, by…
- `rule.mjs`: The one rule for how a project's acceptance lines are proven: by its test-data spec while testdata is on and an area has one, else plainly (plain.mjs).
- `said.mjs`: The plain words for how an acceptance line was checked, for a reader who is no developer: under each line of a story on the client's board while board.proof is on (features/board/lib/proof.mjs), and…
- `sentencecheck.mjs`: doc:check's look at the plain sentences (sentences.mjs) of the chunks a branch closes or touches: one still to write, one whose tests or line changed since, and a live check not held to its source ye…
- `sentences.mjs`: `wf proof sentences --chunk <id>`: the sentence in plain words for each acceptance line a test shows, saying what the test tried and what happened.
- `spec.mjs`: The test-data spec a chunk's lines are judged by, for a caller that may not import testdata: { spec }, as the chunk trace takes it (trace.mjs), or {} for the plain rules.
- `trace.mjs`: How each acceptance line of a chunk's stories stands: shown by a test, signed off by hand, left to a later chunk, or shown by nothing.

## features/proof/test/

- Tests: `cites.test.mjs`, `gaps.test.mjs`, `plain.test.mjs`, `sentences.test.mjs`

## features/release/

- `choose.mjs`: The release's choice page: which version, from the tags, as `wf release next` lists them, with how this kind goes out.
- `commands.mjs`: The wf commands the release feature adds: `wf release <step> ...`, the project's release commands.
- `feature.json`

## features/release/lib/

- `release.mjs`: `wf release <step> ...`: the project's release commands, named in `release.commands` in its config, run with the rest of the arguments after them.

## features/release/skills/release/

- `SKILL.md`: Makes a pre-release or stable release, only when the person who holds the project's release role (decisions.release in .workflow/config.json, the owner unless the project names another) runs it.

## features/release/test/

- Tests: `choose.test.mjs`, `release.test.mjs`

## features/review/

- `asks.mjs`: What review gives ask pages: the review ledger's open findings, for a table block's ledger source, which finds this file through the registry's hook(), so it is empty while review is off.
- `choose.mjs`: The code review's choice page: light, deep, full, or defer, from the ledger's state and the changes since, with the performance and verify passes as options.
- `commands.mjs`: The wf commands the review feature adds: `wf scan`, the scans a code review reads, `wf ledger`, its findings ledger, and `wf review`, the pull request's review gate and comment and the ledger's summa…
- `docchecks.mjs`: What review adds to doc:check and doc:facts: its threat model and hot-paths doc, drafted once an area is past Step 3, and where the review ledger stands.
- `doctor.mjs`: What review adds to wf doctor: whether the review ledger is in its folder, which the doctor asks through the registry's hook() while review is on, and how many findings it holds open, which it asks t…
- `evidence.mjs`: Review's part of a chunk's evidence page: the code reviews of its pull requests, and what became of each finding.
- `feature.json`
- `files.mjs`: The files the review writes into a project: the review workflow, which `wf github sync` writes while review.gates.pr or review.prComment is on, the review summary's, while review.summaryPage is, and…
- `gates.mjs`: The track gates review adds, and the one question the screen review asks of it: whether the code review covers HEAD.
- `guard.json`

## features/review/agents/

- `code-reviewer.md`: Read-only code reviewer.

## features/review/lib/

- `changesdiff.mjs`: Writes changes.diff, the diff a light review run's reviewer starts from: the change since a commit, each text file's lines shown whatever .gitattributes says.
- `comment.mjs`: The pull request's review comment: what the code review found and what was done with it, its own findings first, read from the committed ledger at the head against the base's, as Markdown tables.
- `depsdiff.mjs`: Writes deps.diff, for the review's security pass: the change to each lockfile review.diffExclude leaves out of changes.diff, with what to look at first.
- `gate.mjs`: The review gates: whether a review run covers HEAD, read from the committed ledger, any of whose files may name it.
- `languages.mjs`: The languages a project's code is in, each with its own rubric: rules that sharpen the generic code, performance, and data standards for that language.
- `ledger.mjs`: Reads the review ledger's Markdown, as ledger.py writes it: its state lines, its Light runs table, and each finding's section or closed row.
- `ledgerfiles.mjs`: Which files hold the review ledger, and which of them is the branch's own: findings.md, which every branch shares, and one file per pull request in logs.ledgerReviews, which only its own branch adds…
- `ledgerfold.mjs`: Which pull request files of the review ledger `wf ledger prune` folds into one a week, for the prune to give ledger.py, which writes them, and for the summary to say how many wait; and which files a…
- `ledgerown.mjs`: `wf ledger own`: in the middle of a merge of the base, settles the ledger's conflicts: those of a branch that wrote in the shared ledger, as every branch did before v2.36.0, and those in the file of…
- `ledgerrun.mjs`: `wf ledger`: runs ledger.py on the config's ledger files, giving it the file of the branch at work, and moves a ledger still in its older layout with ledger_migrate.py; doctor asks here whether one w…
- `scan.mjs`: `wf scan`: runs the scanners a project lists in its config into .cache/review-scan, works out the files in scope, and writes the diff the reviewer starts from, each scan's errors beside its output.
- `start.mjs`: Where a review run starts, so it reads what no run has.
- `summary.mjs`: The review ledger's summary page: every finding of every file in one page, with where the reviews stand.
- `threatmodel.mjs`: Whether a project past Step 3 has drafted its threat model and its hot-paths doc, the two docs the code review reads: doc:check's line for each still missing or still the kit's empty template.
- `unread.mjs`: The code on the base branch that no run read.
- `workflow.mjs`: The review's two workflows, which `wf github sync` writes through the review's files.mjs: the review workflow, while review.gates.pr or review.prComment is on, with its two jobs, the gate's check and…

## features/review/scripts/

- `bundle-size.py`: Measure what a web build ships, and what changed since the last measure.
- `direct-outdated.py`: List direct deps of workspace crates that are behind the newest crates.io version.
- `ledger.py`: Edit the review ledger, so a finding's row and details stay in step, and two branches do not edit the same lines.
- `ledger_closed.py`: The review ledger's closed files, as ledger.py edits them: the closed summary, with a row per finding, and the details files, one per week or month the findings closed in; and the statuses, IDs, and…
- `ledger_files.py`: The review ledger's open files, as ledger.py edits them: findings.md and each branch's own, their state lines, light runs, and findings, and how a changed finding is put back.
- `ledger_fold.py`: What `ledger.py prune` does with pull request files a week after their last run: folds those of one week into that week's file, so the reviews folder stays short.
- `ledger_md.py`: The review ledger's Markdown, as ledger.py edits it: a finding's section and the rows of its detail table, a closed finding's summary row, a heading's section, a state line, and the next free number…
- `ledger_migrate.py`: Move a project's review ledger into the review folder, once.
- `ledger_old.py`: The review ledger as a kit before v2.36.0 wrote it, with summary tables in findings.md and every branch's words in it: the tables taken out, and what one branch wrote told apart from the base's.
- `ledger_own.py`: What `ledger.py own` does in a merge of the base: what a branch wrote in the shared ledger, as each did before v2.36.0, or in a file the merge conflicts in, moved into the branch's own file, and what…
- `perf-clippy.py`: Run Clippy's performance lints and list what they found, for the performance pass.
- `perf-scan.py`: List the places a performance review should look first.
- `scanlib.py`: What the review's scans share: git, the tracked files, the paths the review leaves out, what a test file is, and a Rust file's lines above its tests.
- `structure-scan.py`: Measure what a structure review should not spend a model on.
- Tests: `ledger_test.py`, `perf_scan_test.py`, `scan_test.py`

## features/review/skills/code-review-ledger/

- `SKILL.md`: Runs the read-only code review: scans, the code-reviewer agent in security, structure, and performance modes, an optional verify pass on another model, then asks the reviewer for a verdict on each fi…
- `ledger-format.md`: The commands that change the review ledger, and the shape they keep.

## features/review/templates/

- `hot-paths.md`: Where the product spends its time, how large its data gets, and what each path may cost.
- `threat-model.md`: What the product protects, who could attack it, and where.

## features/review/test/

- Tests: `choose.test.mjs`, `cli.test.mjs`, `comment.test.mjs`, `depsdiff.test.mjs`, `gate.test.mjs`, `languages.test.mjs`, `ledger.test.mjs`, `ledgerfiles.test.mjs`, `ledgerfold.test.mjs`, `review.test.mjs`, `start.test.mjs`, `summary.test.mjs`, `threat-model.test.mjs`

## features/screens/

- `choose.mjs`: The chunk-end screen review's choice page: light, targeted, deep, or defer, from the project's screens.scope lists and the record's state, with where the apps show, the areas, and the pictures a proj…
- `commands.mjs`: The wf commands the screens feature adds: `wf screens <step> ...`, the screen check against the design frames.
- `evidence.mjs`: The screens' part of a chunk's evidence page: each design frame that shows a story of the chunk, whether a check reaches it, and its built picture when the project keeps one.
- `feature.json`
- `gates.mjs`: The track gate the screens add: the chunk's frames pass the screen gate for this end of the chunk.
- `guard.json`

## features/screens/agents/

- `screen-reader.md`: Blind reader of screen pictures for the screen review.

## features/screens/lib/

- `accept.mjs`: `wf screens --accept`: a run's pictures become the accepted ones, and each screen it took is marked at the commit the run was shot at.
- `briefs.mjs`: The listed screens as briefs for the screen-reader agent, and `wf screens --brief`, which writes them.
- `built.mjs`: The built app's Default picture of each screen, kept for the board's Built screens column (docs/features/board-sync.md).
- `context.mjs`: What every step of `wf screens` starts from: one run's context, the project's screens, the accepted pictures, and the areas a run is narrowed to, with which runs are review runs and why a screen is r…
- `due.mjs`: Which screens are due and why: from what changed since each picture's mark, or because no accept took the screen, whatever changed.
- `lock.mjs`: The lock on the screen review's record, which every worktree of a repository shares: how long it is waited for and what is said.
- `reviewed.mjs`: Whether the code review covers HEAD, which a chunk-end screen review waits for: review's own answer while review is on, through its gates.mjs; with review off there is no review to wait for.
- `run.mjs`: `wf screens`: the one screen check.
- `sample.mjs`: A sample: a short list of screens from the deep list, picked by the agent to look at something soon, and written to a file a person can read.
- `scope.mjs`: Which screens are due on this checkout: the project's screens.scope module asked at each mark, the record read as marks, the lists, and `wf screens scope`, which prints them.
- `shoot.mjs`: How `wf screens` takes its pictures: one session per size on `wf app`, and with several jobs, worker processes at once, each on its own app instance and, when the run shows on virtual displays, its o…
- `state.mjs`: Where the screen review stands, kept on this computer in the main checkout's .cache/screens/state.json, which every worktree of it shares:
- `times.mjs`: How long a chunk-end review run took on this computer, kept so the next estimate is measured: `.cache/screens/times.json`.

## features/screens/skills/screen-review/

- `SKILL.md`: The one screen check.

## features/screens/test/

- Tests: `accept.test.mjs`, `due.test.mjs`, `lock.test.mjs`, `pictures.test.mjs`, `reviewed.test.mjs`, `sample.test.mjs`, `scope.test.mjs`, `screens.test.mjs`, `snapshot.test.mjs`

## features/screens/test/fixtures/

- Fixtures: `marked.mjs`

## features/setup/

- `commands.mjs`: The wf commands of setup, always on: `wf init`, a new project from its answers or a survey of an existing one; `wf doctor`, whether a project's set-up is whole; `wf tools`, what this computer has; an…

## features/setup/lib/

- `ai.mjs`: Keeps OpenCode in step with what Claude Code reads.
- `doctor.mjs`: `wf doctor`: whether a project's set-up is whole, one line each, OK, FAIL, WARN, or SKIP: the config, the kit's pin in package.json, the Claude Code settings, the Claude Code plugins installed for th…
- `init.mjs`: `wf init <answers.json>`: set up a new project from the answers the workflow-init skill collects.
- `plugins.mjs`: The Claude Code plugins installed for a project, against the kit's pinned tag.
- `setup.mjs`: Sets a project up from init's answers: the starter files, the kit's docs, the agent settings, the branch hooks, and the GitHub files.
- `setuppage.mjs`: The settings page for a project that is not set up yet, which sets it up: the same pages (features/config/lib/settingspage.mjs), holding what a set-up would write, begun with what the repository show…
- `starters.mjs`: The starter files `wf init` would have made for a feature turned on later, or for an area added later: a screen list for design, the runs log for e2e, the threat model and the hot paths doc for the r…
- `survey.mjs`: `wf init --survey`: what an existing repository already does, read only, so the workflow-init skill recommends it rather than the kit's defaults: how its branches are named, how its commit subjects s…
- `tools.mjs`: `wf tools`: what this computer has of the list in the project's tools.md, the kit's table and the project's own.

## features/setup/skills/workflow-doctor/

- `SKILL.md`: Checks that a project's set-up on the workflow kit is whole, with wf doctor, and fixes what it can with the owner's yes.

## features/setup/skills/workflow-init/

- `SKILL.md`: Sets up a new project, or an existing repository, on the workflow kit.

## features/setup/test/

- Tests: `ai.test.mjs`, `init.test.mjs`, `plugins.test.mjs`, `setuppage.test.mjs`, `survey.test.mjs`, `tools.test.mjs`

## features/setup/test/fixtures/claude/v1/plugins/

- Fixtures: `installed_plugins.json`

## features/setup/test/fixtures/claude/v2/plugins/

- Fixtures: `installed_plugins.json`, `known_marketplaces.json`

## features/team/

- `asks.mjs`: What the team server adds to ask pages and the questions log: publishing a page, its replies, its live state, and a question, and waiting on the server.
- `commands.mjs`: The wf commands the team feature adds: `wf team <serve | invite | revoke | members>`, the team server and an admin's invites on it.
- `docchecks.mjs`: What a team server adds to doc:check: a note for each question left for later sent with words the log has changed since.
- `feature.json`

## features/team/lib/

- `check.mjs`: What a team server takes from a member's kit, checked before it is kept: a published page's spec, as the kit's own check made it (features/ask/lib/spec.mjs), and a project's comment kinds.
- `client.mjs`: The kit's side of a team server: what `wf ask` sends to it and reads from it when the project's config names one (`teamServer`).
- `collab.mjs`: Working together on a team server's ask page: one shared answer per question, saved as it is made and pushed to every open page; who is on the page, where, and typing; threads under a question; who a…
- `command.mjs`: `wf team`: the team server, and an admin's commands on it.
- `digest.mjs`: A short digest of a question's words in the open questions log, which a page of questions left for later keeps for each question it was sent with: the inbox carries it in place of the words, and doc:…
- `docchecks.mjs`: What a team server adds to doc:check: a note for each question left for later whose words or Needs in the open questions log changed since its page went to the server, so the page is sent again befor…
- `later.mjs`: The questions left for later on a team server: the page of them (features/ask/lib/life/later.mjs), published for the roles they need, the team's on one page and a client's on another, and a page's st…
- `origin.mjs`: Where an ask came from, as the kit knows it: the branch's pull request and its state, read from gh, for the team server's page and inbox.
- `passwords.mjs`: A team member's password: how long it may be, and its scrypt hash, kept with a salt and the cost it was made at, so the cost can be raised later.
- `pool.mjs`: Run an async step over a list a few at a time, so a run over many pages never opens a request for each at once to the team server.
- `publish.mjs`: Publishing a page to the team server: a member's kit sends the page's spec and its pictures, and the server keeps them in the project's folder, from which it draws the page itself (server.mjs).
- `questions.mjs`: Open questions on a team server: the questions left for later on an ask page go there as one page for the roles they need (later.mjs), so they are answered while their asker's branch is still open, n…
- `records.mjs`: The team server's record files in `<data>/team/`, each read once and kept in memory with an index by the key every request looks one up by: a session or a kit token by its hash, a member by name.
- `server.mjs`: `wf team serve`: the ask-pages server for a team and its client, reached over HTTPS from anywhere.
- `sessions.mjs`: The team server's browser sessions, team/sessions.json: one for each browser signed in, kept as its secret's hash, with whose it is and when it ends.
- `store.mjs`: The team server's own records: who may sign in, the invite links not yet used, and a log of who did what.
- `wait.mjs`: The kit's side of `wf ask wait` on a team server, and which pages go to one: features/ask/lib/command.mjs calls these when the project's config names a team server and the page does not stay on this…

## features/team/lib/collab/

- `pages.mjs`: The working-together state of each page on a team server, kept in memory while it is used: the shared answers (working.json), and the threads, assignments, done, sent, and what happened (collab.json).
- `streams.mjs`: The open event streams of a team server's pages (Server-Sent Events): one for each open page, and who is on it, where, and typing.

## features/team/lib/server/

- `account.mjs`: The team server's account routes: joining with an invite link, signing in and out, a new kit token, and who is signed in.
- `admin.mjs`: The team server's admin routes, each from an admin's kit with its token: the members, an invite link for a person, and a revoke.
- `api.mjs`: The team server's routes for the kit, each with its bearer token: a project's name and kinds, publishing a page, its state for the agent's wait, removing it, and what the agent and the asker's kit sa…
- `auth.mjs`: Who a team server's request is, and what each kind of caller may do: the kit with its bearer token, a browser with its session cookie, an admin.
- `cache.mjs`: The team server's memory of its projects and pages: each project's name and kinds, and each page's spec, inbox line, and what goes with it, made again only when a route writes that page, so a poll re…
- `forms.mjs`: The team server's own small pages: the invite link's, the sign-in page, and a person's account.
- `settings.mjs`: Each team member's own settings on the team server: the look, what they show, their inbox's filters, and what they are told of, one file each.
- `together.mjs`: The team server's routes for working on a page together: the shared answers as they are made, who is where, threads, assignments, done, and the page itself, drawn for the person who opens it with all…

## features/team/templates/team-server/

- `Dockerfile`

## features/team/test/

- Tests: `cache.test.mjs`, `check.test.mjs`, `collab-browser.test.mjs`, `collab.test.mjs`, `kit.test.mjs`, `later.test.mjs`, `origin.test.mjs`, `pool.test.mjs`, `records.test.mjs`, `server.test.mjs`, `settings.test.mjs`

## features/testdata/

- `commands.mjs`: The wf commands the testdata feature adds: `wf testdata <step> <area> ...`, the project's test-data steps.
- `docchecks.mjs`: What test data adds to doc:check: each area's test-data folder's problems, which fail it, and its warnings, which it prints; and a chunk the branch finished with no proof of its acceptance lines.
- `evidence.mjs`: Test data's word on a chunk's evidence page, beside what its proof file says: the lines and rules the chunk end still holds as the code is now, and the sentences for the client still to write.
- `feature.json`
- `gates.mjs`: The track gate test data adds: every acceptance line the chunk end holds is proven, with the sentence the client reads of it while the board shows one; and once every gate of `wf done chunk` passed,…
- `guard.json`
- `spec.mjs`: What an area's test-data spec says of a chunk's acceptance lines, for the always-on parts that sort them, such as `wf proof`: features/proof/lib/spec.mjs finds this file through the registry's hook()…

## features/testdata/agents/

- `test-data-designer.md`: Blind test-data designer for one area of the project.

## features/testdata/lib/

- `budget.mjs`: `wf testdata budget <area> [story ids] [--check]` and `wf testdata delta <area> <file>`: the budgets a refresh is held to, counted by the tool and never left to the designer's judgement.
- `checks.mjs`: doc:check's checks of each area's test-data folder: the problems that fail it and the warnings it prints, as index.mjs's header lists them.
- `cli.mjs`: `wf testdata`: the one place its steps are chosen (runTestdataCommand), and the kit's own steps: `review`, `drop`, `budget`, `delta`, and `prune` on an area's spec as a whole, `merge` and `fold`, `re…
- `drop.mjs`: `wf testdata drop <area> <ID>...
- `idblocks.mjs`: The runs of rule, gap, and dataset IDs `wf testdata budget` reserves for the test-data designer, who writes its own IDs and can reach no counter.
- `index.mjs`: `wf testdata`: the project's test-data steps, named in `testdata.commands` in its config, run with the rest of the arguments after them.
- `merge.mjs`: `wf testdata merge <folder> [--write]` and `wf testdata fold <file> <sibling> [--write]`: fewer test-data files, every row kept.
- `proof.mjs`: `wf testdata proof --chunk <id>`: the chunk's part of its proof file, how each acceptance line and accepted rule of its stories was proven, by its areas' specs, or by the plain rules while no area ha…
- `proofcheck.mjs`: doc:check's check of the proof files: each chunk the branch moves to the done list says how every acceptance line of its stories was proven, as `wf done chunk` writes it (proof.mjs), so one closed by…
- `prune.mjs`: `wf testdata prune <area> [--all] [--write]`: take out the check rows nothing uses.
- `rename.mjs`: `wf testdata rename-ids [area] [--write]`: qualify each area's old IDs with its prefix, so every ID is unique across the app: R-12 becomes R-GM-12, C-41 C-GM-41, G-03 G-GM-03, and a dataset D27 DS-GM…
- `review.mjs`: `wf testdata review <area> [--chunk <id> | --stories <ids>] [--team]`: an ask page's spec, built from the area's rules, so the owner reviews only what is theirs and the team the rest.
- `trace.mjs`: `wf testdata trace [area] [--all]`: how an area's test-data spec and the project's code point at each other, both ways.

## features/testdata/skills/design-test-data/

- `SKILL.md`: Designs synthetic test data so development never uses real personal data: runs the blind test-data-designer agent to check stories for gaps, write an area's data spec as page-sized tables, and refres…

## features/testdata/test/

- Tests: `budget.test.mjs`, `checks.test.mjs`, `drop.test.mjs`, `idblocks.test.mjs`, `ids.test.mjs`, `merge.test.mjs`, `no-spec.test.mjs`, `owner.test.mjs`, `proof-check.test.mjs`, `proof.test.mjs`, `sentences.test.mjs`, `specproject.mjs`, `testdata.test.mjs`, `trace.test.mjs`, `with-spec.test.mjs`

## features/testdata/test/fixtures/

- Fixtures: `with-spec-all-warn.txt`, `with-spec-gap.txt`, `with-spec-none.txt`

## features/tracks/

- `commands.mjs`: The wf commands of the tracks, always on: `wf ready <track> [chunk]` and `wf done <track> [chunk]`, the facts a track's start and end need; `wf plan`, a chunk's plan, and `wf evidence`, the page of w…

## features/tracks/lib/

- `bypass.mjs`: Who may bypass a gate, and why: a repository admin among the project's people, as gh says now, with a reason.
- `evidence.mjs`: `wf evidence --chunk <id>`: one page of everything that shows a chunk works, with what is missing first: its plan, its runs of the real thing, how each acceptance line was checked, its code review, s…
- `planprint.mjs`: `wf plan <chunk or path> [--paste]`: a plan's steps with where each stands, and what is wrong in its shape, whether or not a board shows it.
- `signoffs.mjs`: `wf signoffs`: the questions this branch still waits on, so no merge is proposed past one (W-12).
- `tracks.mjs`: `wf ready <track> [chunk]` and `wf done <track> [chunk]`: the facts a track needs before work starts and before its pull request, each OK, WARN, FAIL, SKIP, or BYPASS, then the judgement items for th…

## features/tracks/test/

- Tests: `bypass.test.mjs`, `chunkproof.test.mjs`, `evidence.test.mjs`, `fixture.mjs`, `lanes.test.mjs`, `plan.test.mjs`, `signoffs-cli.test.mjs`, `signoffs.test.mjs`, `tracks.test.mjs`

## shared/

- `annotate-kinds.json`: The kinds of box an annotated picture draws, each with its colour and word.
- `checkresult.mjs`: A check's result as the tracks and their gates say it: OK with an optional note, WARN or FAIL with why, or SKIP with why.
- `dates.mjs`: Today's date as a person writes it: in this computer's time zone, and the latest anywhere on Earth.
- `envfile.mjs`: A token for `wf board` or the team server: the environment first, then a .env at the repo root (docs/features/board-sync.md, "Token and where sync runs").
- `files.mjs`: Writing a file so no reader sees half of it, through a temporary file and a rename; whether a path is inside a folder, as written or where its links lead; and a project's paths as the kit shows them,…
- `html.mjs`: Text made safe to put in HTML the kit writes, its entities escaped.
- `json.mjs`: Reading a JSON file: one a person writes, such as the config, which names a file that is not JSON and says what to do; one the kit writes whole, with a fallback for one not there or broken; its stamp…
- `jsonedit.mjs`: Changes a JSON file's text where a value stands, so the rest of the file keeps its layout: its indentation, its line endings, its byte-order mark, and the order of its keys.
- `kinds.mjs`: The kinds of mark on a picture: what a box or a pin means, and its colour.
- `kit.mjs`: The kit's own folder: the package a project installs, and the plugin Claude Code copies, whatever part of the kit asks.
- `linediff.mjs`: What changed between two texts, line by line, as a person reads a diff: the lines taken out with -, the lines put in with +, and a few unchanged lines around them.
- `lock.mjs`: A lock that processes share, each taker with its own stale age, wait, and message.
- `markdown.mjs`: The Markdown pages the kit builds from a project's own docs, such as the review comment, the ledger's summary, and the evidence page: a text made plain so it says only what it says, a link to a proje…
- `platform.mjs`: Where the kit finds programs and files that sit in different places on Linux, macOS, and Windows: the browser the design tools and the web driver run, ImageMagick, and the font an annotated sheet's l…
- `process.mjs`: Running things from the kit: the project's own commands, quoted for sh, a program's output, and waiting for a server or a page to come up.
- `reader.mjs`: A blind reader run by a script: Claude with every tool off, given text from outside on its stdin, its reply back to the script alone.
- `shell.mjs`: The programs the kit's core runs a project's commands and its own scripts with, the same on every machine: a POSIX shell, and Python 3.
- `windows.mjs`: Windows' own programs, for the parts of the kit that start, stop, and show things there (docs/platforms/windows.md): tasklist and taskkill for a unit's process tree, PowerShell for the tree's memory…
- `words.mjs`: Words the choice pages share, and text from others made safe to print.

## shared/browser/

- `cdp.mjs`: The one DevTools protocol client wf app and wf design drive pages with.
- `flags.mjs`: The Chromium flags every kit browser shares, each on a profile of its own, so it never meets the person's own browser.
- `headless.mjs`: Headless Chromium over its debugging protocol, with no dependency.

## shared/test/

- Tests: `cdp.test.mjs`, `envfile.test.mjs`, `headless.test.mjs`, `json.test.mjs`, `jsonedit.test.mjs`, `kinds.test.mjs`, `linediff.test.mjs`, `lock.test.mjs`, `markdown.test.mjs`, `platform.test.mjs`, `reachable.test.mjs`, `reader.test.mjs`, `within.test.mjs`

## shared/test/fixtures/

- Fixtures: `worktree.mjs`

## sync/data-engines/

- `mongodb.md`: The project's database is MongoDB, a document store.
- `mysql.md`: The project's database is MySQL.
- `postgres.md`: The project's database is Postgres.
- `sqlite.md`: The project's database is SQLite.

## sync/languages/

- `bicep.md`: The rules for this project's Bicep, the templates that make its cloud resources on Azure, beside the generic ones.
- `lua.md`: The rules for this project's Lua, on its own or inside a program such as Neovim, beside the generic ones.
- `python.md`: The rules for this project's Python, beside the generic ones.
- `react.md`: The rules for this project's React code, beside the generic ones and the [TypeScript rubric](typescript.md), which React files are under too.
- `rust.md`: The rules for this project's Rust code, beside the generic ones.
- `shell.md`: The rules for this project's shell code, in sh, bash, or zsh, beside the generic ones: scripts, the files they source, and the files a shell reads when it starts.
- `terraform.md`: The rules for this project's Terraform, the configuration that makes its cloud resources, written for AWS, beside the generic ones.
- `typescript.md`: The rules for this project's TypeScript and JavaScript, on Node or in the browser, beside the generic ones.

## sync/root/

- `AGENTS.md`: The AGENTS.md a project gets, which wf docs sync writes into its root.
- `CLAUDE.md`: The CLAUDE.md a project gets, pointing Claude Code at its AGENTS.md.

## sync/workflow/

- `ai-tools.md`: Claude Code and OpenCode use the same project instructions, skills, and agent prompts.
- `asking.md`: When an agent asks before choosing, whom it asks, when it does not, and how it asks.
- `branches.md`: How work reaches `main`: on a named branch, through a pull request, squashed into one commit.
- `build-order.md`: How each area's stories are put in the order they are built, chunk by chunk.
- `code-standards.md`: The rules the `code-reviewer` agent checks, and that people and agents follow when they write code here.
- `data-standards.md`: The rules a project's schemas, migrations, and area data models follow, in any database, and that the `code-reviewer` agent's structure pass checks.
- `efficiency.md`: Efficiency that leads to our outcome is how we work.
- `four-steps.md`: The project is built in four steps, and each area goes through them on its own.
- `ids.md`: Every ID the workflow makes, its pattern, and where it is defined.
- `overview.md`: How the pieces of the workflow kit fit together, for a person or an agent new to a project that uses it.
- `performance-standards.md`: The rules the `code-reviewer` agent's performance pass checks, and that people and agents follow when they write code on a hot path.
- `project-kinds.md`: What a project is decides where its rules come from, and so which test-data layers and steps it needs.
- `releasing.md`: How a version is made, from the version bump to a published release.
- `test-data-formats.md`: The shapes of an area's `test-data/` folder: what the blind designer writes, the reviewer reads, and the project's tools parse.
- `test-data-process.md`: How the project's synthetic test data is designed, made, and kept in step with the stories.
- `tools.md`: Every program the workflow and this project need outside their own lockfiles, why each is here, and what happens without it.
- `writing-docs.md`: How to write the project's docs so later steps can rely on them.

## test/

- Tests: `bump.test.mjs`, `guard-timing.test.mjs`, `layout.test.mjs`, `limit.mjs`, `limit.test.mjs`, `lint.test.mjs`, `map.test.mjs`, `plugins.test.mjs`, `process.test.mjs`, `reduced-motion-browser.test.mjs`, `repo-issues.test.mjs`, `scripts.test.mjs`, `shell.test.mjs`, `temp.mjs`, `text-and-paths.test.mjs`, `windows.test.mjs`

## test/fixtures/

- Fixtures: `kit.mjs`, `png.mjs`
