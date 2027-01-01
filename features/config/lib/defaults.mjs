// The kit's defaults, each with the reason it has that value. A project's
// .workflow/config.json overrides any of them. `wf config` prints both, so no
// number in the workflow is without a reason (audit W-14).

import { FEATURE_IDS } from "../../index.mjs";

export const DEFAULTS = {
  project: "",
  team: "solo",
  // What the project is, which sets the test-data layers it needs: app, domain-product, data-pipeline, integration, or catalog. An area can set its own.
  kind: "app",
  people: [],
  roles: ["owner", "designer", "developer", "reviewer"],
  // The words a commit subject and a branch name start with.
  scopes: ["app", "workflow"],
  // The parts of the product that each go through the four steps, with their story ID prefix, such as { "id": "app", "prefix": "APP" }.
  areas: [],
  // Which role answers each kind of choice, from the asking rules. A list means each of them.
  decisions: {
    plans: "developer",
    "missing-information": "owner",
    design: "designer",
    architecture: "developer",
    approach: "developer",
    scope: "owner",
    irreversible: "owner",
    library: ["developer", "owner"],
    naming: "owner",
    security: "reviewer",
    "data-kept": ["reviewer", "owner"],
    conflict: "owner",
    "test-data": "reviewer",
    findings: "reviewer",
    screens: "designer",
    merge: "owner",
    release: "owner",
  },
  docs: {
    index: "docs/README.md",
    // Where the kit's workflow docs are written; a project's own parts sit inside them.
    workflow: "docs/workflow",
    // The project's own words for the index's words table, { word: meaning }, after the kit's.
    words: {},
    // The kit docs this project takes; null takes every one, [] takes none.
    synced: null,
    // Research and past findings quote what was true then, so their links and blocks are not checked.
    history: ["docs/research/**", "docs/log/feedback.md", "docs/log/review/**", "docs/log/review-findings*", "docs/log/decisions-closed/**", "docs/log/efficiency-log*", "docs/archive/agent-rules-*/**"],
    held: ["AGENTS.md", ".claude/skills/*/SKILL.md", ".claude/agents/*.md", "docs/**/*.md"],
    notHeld: ["docs/log/**", "docs/research/**", "docs/archive/agent-rules-*/**"],
    notIndexed: ["docs/archive/agent-rules-*/**"],
    loose: [],
    blockWords: 60,
    written: ["docs/log/**", "docs/workflow/**"],
    // A decision's Decision and Why cells are each at most this many words; the detail goes in the doc that owns it.
    cellWords: 30,
    // A line in a table cell split with <br>, such as a bullet, is at most this many words.
    bulletWords: 15,
    // Docs whose table cells are not yet split; their cells are not counted.
    looseCells: [],
    // Decisions files still in their long form, before their shortening pass; their cells are not counted.
    longDecisions: [],
    // Logs whose rows are only added, never edited in place, merge by union; a row edited on two branches would come out twice.
    union: ["docs/log/decisions/**", "docs/log/efficiency-log.md", "docs/log/troubleshooting.md", "docs/log/e2e-runs.md", "docs/log/chunks-done.md", "docs/log/questions-resolved.md"],
  },
  // Each new ID's number is reserved in the shared counter on origin, refs/wf/ids, so branches made side by side never take the same one.
  ids: { shared: true },
  stories: {
    files: ["docs/app/user-stories.md", "docs/plugins/*/user-stories.md"],
  },
  buildOrder: {
    file: "docs/log/build-order.md",
    done: "docs/log/chunks-done.md",
    groups: ["In progress", "Waiting", "Not started"],
    stepWords: ["Done", "Waiting on the owner", "In progress", "Not started"],
  },
  logs: {
    openQuestions: "docs/log/open-questions.md",
    questionsResolved: "docs/log/questions-resolved.md",
    // What the client and the team asked for on the board, one row a point; a path under .cache/ keeps it out of git.
    feedback: "docs/log/feedback.md",
    // Question logs still in the bullet form, before their move into tables; only a ticked item fails in them.
    looseQuestions: [],
    troubleshooting: "docs/log/troubleshooting.md",
    efficiencyLog: "docs/log/efficiency-log.md",
    // The review ledger's folder: the findings all branches share, one file per pull request, the closed summary, and the closed details, one file per week or month.
    ledger: "docs/log/review/findings.md",
    ledgerReviews: "docs/log/review/reviews",
    ledgerClosed: "docs/log/review/closed.md",
    ledgerClosedDetails: "docs/log/review/closed",
    ledgerClosedPeriod: "week",
    // A verified or superseded finding: "drop" it, or "archive" it in the closed files; and, archived, how long it is kept ("" for no limit, or "90d", "12w").
    ledgerKeep: "drop",
    ledgerKeepFor: "",
    efficiency: "docs/workflow/efficiency.md",
    // One decisions file per area and topic, and the superseded ones beside them.
    decisions: "docs/log/decisions",
    decisionsClosed: "docs/log/decisions-closed",
    // One row per end-to-end test run, to judge whether it earns its cost.
    e2eRuns: "docs/log/e2e-runs.md",
    // One file per chunk: how each acceptance line was proven, and the walks signed off.
    proof: "docs/log/proof",
  },
  efficiency: { checkEvery: 5 },
  // Project-wide decision files beside the areas' own, each with its ID prefix.
  decisionTopics: [
    { id: "stack", prefix: "ST" },
    { id: "design", prefix: "DS" },
    { id: "workflow", prefix: "WF" },
  ],
  testdata: {
    // The folder of the one tool that writes the project's synthetic test data.
    dir: "tools/testdata",
    // The project's test-data doc: its process, its folder, and its generator.
    processDoc: "docs/workflow/test-data-process.md",
    // Docs the blind designer may read besides an area's own, such as the personas.
    reads: [],
    // Paths every dataset set must cover, such as a mode every story works in.
    mustCover: "",
    // Shell command prefixes for route, stale, covered, index, journeys, and e2e-files; wf testdata appends the arguments.
    commands: {},
    // The project's own rule categories, each { name, use }, after the kit's.
    categories: [],
    // While an area has a test-data spec; with none, tracks.proof decides.
    // At wf done chunk, an acceptance line the chunk end holds (see chunkScope), or a product, safety, or untyped rule, proven by nothing: "fail", "warn", or "off". Craft rules are not gated.
    // The same for doc:check, when the branch finishes a chunk whose proof file leaves out an acceptance line.
    chunkChecks: "fail",
    // Which acceptance lines the chunk end holds to a proof: "high" for the high-risk ones, with the rest counted, or "all" for every line.
    chunkScope: "high",
    // A rule with no Type whose category implies none: "warn", or "fail".
    untagged: "warn",
    limits: {
      // About a page: doc:check warns for a test-data file past this many lines.
      lines: 100,
      // doc:check advises folding a file in a flow area's folder under this many lines into a sibling.
      small: 15,
      // doc:check advises making a flow area's folder one file when all of it is under this many lines.
      folder: 150,
      // doc:check warns for a flow area, one file or a folder, past this many KB.
      areaKB: 40,
      // About how many edge-case fixtures a story, a flow area, and one rule hold before doc:check warns.
      // Edge-case fixtures: a story whose Risk line says high, each acceptance line tagged high, a flow area, and one rule. A low-risk story gets none. wf testdata budget --check holds a refresh to them.
      fixtures: { story: 5, line: 2, area: 15, rule: 4 },
      // The most questions one designer run may ask, and the most acceptance lines it may propose for one story; wf testdata delta cuts the rest.
      questions: 5,
      propose: 2,
      // doc:check warns when more than this share of an area's acceptance lines is Risk: high.
      highShare: 0.34,
      // A story, a rule, or a flow area the owner agreed may hold more fixtures, each { "<id or path>": <cap> }.
      allow: {},
      // Test-data files not yet in page-sized form, whose lines are not counted.
      loose: [],
    },
  },
  review: {
    rubric: "docs/workflow/code-standards.md",
    // The PERF- rules, which only the performance pass reads, beside the rubric.
    performanceRubric: "docs/workflow/performance-standards.md",
    // The DATA- rules for schemas, migrations, and data models, which the structure pass reads.
    dataRubric: "docs/workflow/data-standards.md",
    // The databases the project uses, such as "postgres"; wf docs sync writes each one's conventions from the kit into the data rubric.
    dataEngines: [],
    // Each language the code is in, such as "rust", with the globs of its files; wf docs sync writes each one's rubric, and a review reads those its scope touches. wf docs languages suggests them.
    languages: {},
    threatModel: "",
    // The hot-paths doc a performance review starts from: which paths are hot, how large their data gets, and each one's budget.
    hotPaths: "",
    // When the performance pass runs: deep, on every deep run and on a light run that touches a hot path's files; always; or off.
    performance: "deep",
    // Docs the reviewer may read besides the rubric and the threat model; it searches the large ones.
    reads: [],
    web: "advisory and official sources only: OSV, GitHub advisories, NVD, and package registry pages",
    // The hosts the reviewer's web fetches may reach; the guard enforces it. Empty means the guard's own list.
    webDomains: [],
    // A change to one of these, by file name, runs the deps scans, and is code to the review gates even where diffExclude matches it.
    depFiles: ["package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"],
    // Globs a review leaves out of its scope and diff, the kit's scans out of what they measure, and the gates need no run for; lockfiles are left to the scanners, though a depFiles file is code to the gates.
    diffExclude: ["docs/**", "**/package-lock.json", "**/npm-shrinkwrap.json", "**/pnpm-lock.yaml", "**/yarn.lock", "**/bun.lock", "**/bun.lockb"],
    // A third pass that tries to disprove each draft finding on another model, before the reviewer sees them. Off: the drafts go to the reviewer as the two passes wrote them.
    verify: false,
    models: { deep: { review: "opus", verify: "sonnet" }, light: { review: "sonnet", verify: "opus" } },
    // Shell commands, run from the project root with SCAN (the output folder), FILES (the scope list), KIT, PYTHON (Python 3), WF_GIT (git's program), and WF_EXCLUDE (diffExclude, as a JSON list of regular expressions) set.
    scans: { every: [], deps: [], full: [], structure: [], perf: [] },
    // Where a review must have run, and the least run there: pr, a pull request's head, checked in CI ("off", "light", or "deep");
    // commit, each code commit, the commit skill's step ("off", "light", or "deep"); chunk, the chunk end ("choose", the choice page, or "light" or "deep").
    gates: { pr: "off", commit: "off", chunk: "choose" },
    // One comment on each pull request, from the ledger, with what the review found and what was done, edited on each push.
    prComment: false,
    // The ledger's summary, every finding in one page, on GitHub: a job writes it to the branch wf/review-summary each time the base branch changes.
    summaryPage: false,
  },
  ask: {
    // Ask-page block kinds, question types, and page features every page leaves out, such as "chart", "form", or "bulk"; a page's own "on" brings one back.
    off: [],
    // A desktop notification when an agent starts waiting on an ask page, through the ask-pages server.
    notify: true,
    // Minutes after which a page still waited on is told once more; 0 for never.
    remind: 10,
    // Days an ask page done with (answered, archived, or a finished status page) is kept after anything last touched it; wf ask prune and wf disk remove it then.
    keep: 30,
    // Where wf ask open opens a page: auto, pane, orca, system, or print (nothing opens, not even the browser pane).
    open: "auto",
  },
  // A team server the ask pages go to as well, so the team and the client answer them from anywhere (docs/features/team-server.md). Empty, and the project works alone.
  teamServer: {
    url: "",
    project: "",
    tokenEnv: "WF_TEAM_TOKEN",
  },
  design: {
    // "html": frames are HTML the kit renders and checks. "png": pictures exported from a design tool, such as Figma.
    source: "html",
    // The project's frames doc: its areas, shared pieces, shell, and look.
    doc: "docs/design/frames.md",
    // Frames are <frames>/<area>/<section>/<frame>.html, pictures the same path under <review> with .png.
    frames: "docs/design/frames",
    review: "docs/design/review",
    // The built app's Default picture of each screen, as <built>/<area>/<screen>.png, copied by wf screens --accept for the board.
    built: "docs/design/built",
    // How far a picture drawn again may be from the kept one and still keep its file, in 4x4 blocks: past hardMax blocks
    // with a channel's mean off by more than 32 or a row or column of one by more than 96, or softMax by more than 12, it is a change. Frames are wf design render's;
    // built are the app's pictures wf screens --accept copies.
    samePicture: { frames: { hardMax: 100, softMax: 1500 }, built: { hardMax: 100, softMax: 1500 } },
    // The folder under frames that holds shared styles, not an area.
    shared: "shared",
    // Each area's screen list, under its docs folder.
    screens: "design/screens.md",
    // The window a frame renders in, width and height; its picture is as tall as the page, never shorter.
    size: [1280, 800],
    check: {
      // Each window size the checker opens every frame at.
      sizes: [
        [1280, 800],
        [800, 560],
      ],
      // The page area, which scrolls up and down but never sideways.
      page: ".content",
      // Boxes inside this are not checked for clipping, such as a dialog's overlay.
      skip: ".overlay",
      narrowBelow: 1100,
    },
    // The font for an annotated sheet's labels and numbers; when it is not here, a bold font found on this computer.
    font: "/usr/share/fonts/noto/NotoSans-Bold.ttf",
    // The browser the design tools and the web driver run; empty finds Chromium or Chrome here, macOS's app bundles included.
    browser: "",
    // The project's own kinds of mark, { name: { color, word, use } }, after the kit's.
    kinds: {},
    // Frames changed since this branch are listed for review in story order.
    base: "main",
  },
  app: {
    // How the driver starts and stops what it runs: "systemd" units, detached "process" groups (process trees on Windows), or "auto".
    runner: "auto",
    // "tauri": the debug binary and Vite, through WebKit's inspector. "web": the project's servers, then Chromium.
    kind: "tauri",
    // The project's app-testing doc: its checks, test data, test services, and stubs.
    doc: "",
    // Names the driver's units and its state folder, /tmp/<name>-agent, or on Windows %TEMP%\<name>-agent.
    name: "",
    // The debug binary, from the project root, and the Tauri identifier its data folder is named after.
    binary: "",
    bundleId: "",
    // A shell command that builds the binary, such as "cargo build -p app"; wf screens runs it before it shoots.
    build: "",
    // Without app.build: globs of the tracked files the binary is built from; wf screens refuses a binary older than one.
    sources: [],
    vite: {
      cwd: ".",
      command: ["pnpm", "vite", "--port", "1420", "--strictPort"],
      url: "http://localhost:1420/",
    },
    memoryMax: "1500M",
    runtimeMaxSec: 900,
    // Instance N's WebKit inspector listens on this port plus N.
    inspectorPort: 9333,
    // The variable that picks a second app instance, and the one the app reads its window size from.
    instanceEnv: "WF_APP_INSTANCE",
    sizeEnv: "",
    // The project's module with prepare(ctx) and stop(ctx), from the project root; scenarios(ctx) and asks() too for wf try.
    hooks: "",
    try: {
      // The command wf try runs to open a Tauri app for a person, with hot reload.
      command: ["pnpm", "tauri", "dev"],
      // Where each scenario's throwaway folder goes; empty is ~/.cache/<app.name>-try.
      home: "",
    },
    // `wf app db <name>` reads these: for tauri a file under the app's data folder, `*` standing for the name; for web a psql connection address.
    databases: {},
    web: {
      // The address Chromium opens, and the servers that serve it, each { name, command, cwd?, url?, env? }; a server with a url is waited for.
      url: "",
      servers: [],
      // Instance N's Chromium debugging port is this plus N.
      debugPort: 9444,
      // The window a run opens at; unset, the project's frame size (design.size).
      size: null,
      // Named viewports for start --size and the size step, as a website is checked at several widths.
      sizes: { desktop: [1440, 900], tablet: [768, 1024], mobile: [390, 844] },
      headless: true,
      // Turn off only where the system forbids Chromium's sandbox, such as Ubuntu 24.04's CI runners.
      sandbox: true,
      // Whether pages read prefers-reduced-motion: reduce in a start for a person; a screen run says with screens.reducedMotion.
      reducedMotion: false,
    },
  },
  release: {
    // The project's release runbook: its branches, keys, build, what runs where, and what comes after the tag.
    doc: "",
    // Shell command prefixes for next, check, set, and verify; wf release appends the arguments. Without next, the kit reads the tags.
    commands: {},
    // The workflows the skill starts after the tag, by step; build runs on the tag push. An empty one skips its step.
    workflows: { build: "", sign: "", publish: "" },
    // Which kinds of release go through a prepare pull request that sets the version and writes the notes.
    prepare: { preRelease: true, stable: true },
    // Where the release notes go: "changelog", under Unreleased in the prepare pull request, or "github", on the tag's GitHub Release.
    // A kind with no prepare pull request puts them on the GitHub Release either way.
    notes: "changelog",
    changelog: "CHANGELOG.md",
    // A tag is <tagPrefix><version>, and a pre-release version holds this, such as 0.2.0-rc.1.
    tagPrefix: "v",
    preRelease: "-rc.",
  },
  e2e: {
    // The model the blind e2e-tester runs on.
    testerModel: "sonnet",
    // Journeys one tester walks, so its context stays small; more go to further testers, one after another.
    journeysPerAgent: 8,
    // Docs the tester may read besides its area's own, such as the project's app-testing doc for the commands, the stubs, and its own app steps.
    reads: [],
    // The scripts the tester may run in the page, with wf app eval or a run's eval step, such as a picker stub, each <name> alone in quotes filled with a file under .cache/e2e/ or a plain word, any other with a number; the guard refuses any other. null leaves eval to the tester's prompt.
    evals: null,
  },
  screens: {
    // The project's module whose lists({ root, config, state, screens, trace }) gives the light and deep lists, and may give targeted and untraced.
    scope: "",
    // A shell command that prints the test-data scenario names, one a line.
    scenarios: "",
    // A shell command run once before a run shoots, such as building the test-data tool.
    build: "",
    // The stress look: data attributes put on the page's root element, such as { "appearance": "light" }. Empty: no stress look, and --stress stops.
    stress: {},
    // The narrow viewport, shot as the whole page, such as "800x560". Empty: no narrow picture, and --narrow stops.
    narrow: "",
    // The model the screen-reader agent runs on.
    readerModel: "sonnet",
    // The most screens a sample run takes: wf screens --sample @<file>, a short list the agent picks from the deep list.
    sample: 24,
    // A web app's pictures are taken with prefers-reduced-motion: reduce, so none catches a move mid-way.
    reducedMotion: true,
    // Each kind of run: review for a chunk-end --light, --targeted, or --deep and for a sample, build for named screens, --chunk, or --all.
    // show: "screen" (one app, on the person's screen), "virtual" (each app its own KWin virtual display, off it),
    // "headless" (a web app's browser with no window), or "auto" (headless for a web app, virtual for any other).
    // jobs: at most this many apps at once, held to the number of cores; with "screen" it is always one.
    runs: {
      review: { show: "auto", jobs: 8 },
      build: { show: "auto", jobs: 8 },
    },
  },
  disk: {
    // 0 cleans each time the check runs; a number of GB cleans only below it, and stops once that much is free.
    minimumGb: 0,
    // Step 1: test output nothing uses again. `recreate` folders are made again, empty.
    leftovers: [".cache/view", "target/tmp"],
    recreate: [".cache/view"],
    // Step 3: incremental build data, only when space is short: under the minimum, or with none, under `incrementalBelowGb`.
    incremental: ["target/debug/incremental", "target/release/incremental"],
    incrementalBelowGb: 10,
    // Step 2: build output untouched for `days`: whole unit folders matching `units` (cargo 1.100 keeps
    // each unit's run, out, and fingerprint in build/<crate>/<16-character hash>/), and loose files in `files`.
    stale: {
      days: 7,
      units: ["target/debug/build/*/????????????????", "target/release/build/*/????????????????"],
      files: ["target/debug/deps", "target/release/deps"],
      // The old name of `files`, still read, so a project that set it keeps working.
      dirs: [],
    },
    // Processes that mean a build is running, so steps 2 and 3 wait.
    busy: ["cargo", "rustc"],
    // Listed with their sizes when the disk is still short.
    report: ["target", "node_modules", ".git"],
  },
  github: {
    // What the hosting plan can enforce: free, pro, team, or enterprise, and whether the repository is public.
    plan: "free",
    public: false,
    // The repository as owner/name, such as "freeorbit/freeorbit", for the links the issue forms give.
    repo: "",
    // Each file wf github sync writes, on or off; the init turns on what the plan and the team need.
    prTemplate: false,
    issueTemplates: false,
    codeowners: false,
    checkWorkflow: false,
    dependabot: false,
    // Whether the issue chooser offers a blank issue beside the forms, and links to the repository's Discussions.
    blankIssues: false,
    discussions: false,
    // Labels wf github labels makes besides the issue forms' bug and story: { name, color, description? }.
    labels: [],
    // The check workflow's command and the shell steps before it, such as installing a toolchain.
    check: {
      command: "",
      setup: [],
      // Minutes a job of the check workflow may run before GitHub stops it, with groups on; a group may set its own.
      timeout: 20,
      // Each check group's own settings, by the name its steps give as "group": { setup?, apt?, aptCache?, cache?, timeout? }.
      groups: {},
    },
    // Organization admins may merge past the ruleset, for a team whose only reviewer would otherwise approve their own pull requests.
    adminBypass: false,
  },
  tracks: {
    // The project's quick check for the quick track, such as its docs and tools tests.
    check: "",
    // The project's whole check for the chunk track, run before its pull request.
    fullCheck: "",
    // A quick change stays within these; one that reaches further is a chunk.
    quickPaths: ["docs/**", "**/*.md", "tools/**", ".claude/**", ".opencode/**", ".workflow/**", ".github/**"],
    // Paths inside those that are still not quick, besides the story files: test-data specs feed the generator's tests.
    notQuick: ["docs/**/test-data/**"],
    // Whether a chunk's work beyond its stories is planned first: "off", "suggest", or "mandatory", a plan or a reason for none.
    plan: "suggest",
    // At wf done chunk, an acceptance line no test and no person shows: "off", "warn", or "fail". It works only while
    // testdata is off or no area has a test-data spec; with one, testdata.chunkChecks decides.
    proof: "warn",
    // At wf done chunk and doc:check, an acceptance line a test shows with no plain sentence of what the test tried: "off",
    // "warn", or "fail". Where an area has a test-data spec and the board shows the sentences, testdata.chunkChecks decides.
    sentences: "warn",
    // How much wf evidence puts on a chunk's page. What a part misses is listed there whatever these say, and a part of a
    // feature that is off is never there.
    evidence: {
      // The parts shown with every row of their tables; any other is its sentence at the top, and for the code review a summary.
      full: ["checks", "runs", "screens", "plan", "pullRequests", "questions", "feedback"],
      // The parts not shown at all, whether or not they are in full.
      leaveOut: [],
    },
  },
  check: {
    // The project's checks for wf check, in order: { name, command, slow?, paths? }; a slow step runs only with --all,
    // and a step with paths (globs) only when the branch changes a matching file, or with --all.
    steps: [],
    // Where each step's output is saved.
    logs: ".cache/check",
  },
  lanes: {
    // The lane names a chunk row may end in, such as CH-01-fe.
    names: ["contract", "fe", "be", "integration"],
    // The API contract the lanes share: its file and the project's commands for it.
    contract: { file: "", check: "", mock: "", breaking: "" },
  },
  branches: {
    // Branches nothing is committed or pushed to directly, as patterns matched whole.
    protected: ["main", "release/\\d+\\.\\d+"],
    // A branch's slug, after its scope, is at most this long.
    slugMax: 40,
    // A branch name as a pattern with named groups (scope, user, ref, slug), such as "^(?<user>[a-z0-9-]+)/(?<ref>\\d{9,12})-(?<slug>[a-z0-9-]+)$"; empty keeps <scope>/<slug>.
    pattern: "",
  },
  commits: {
    // How a commit subject and a pull request title start, around "{scope}", such as "{scope}: ".
    subject: "{scope}: ",
  },
  ai: {
    // The agent tools the team uses: "claude" (Claude Code), "opencode", and "codex". wf ai:sync writes OpenCode's and Codex's files only for them.
    tools: ["claude", "opencode"],
  },
  hooks: {
    // The guard keeps the blind agents to what their prompts allow (W-08).
    blindness: true,
    // A git hook runner the project already uses, run after the kit's branch check: "pre-commit", "lefthook", or a folder of hook scripts, such as ".husky".
    chain: "",
  },
  growth: {
    always: ["AGENTS.md"],
    prompts: [".claude/skills/*/SKILL.md", ".claude/agents/*.md"],
    docs: ["docs/**/*.md"],
    notDocs: ["docs/research/**"],
    largeDoc: 15000,
    largePrompt: 10000,
  },
  extensions: [],
  // The client's board, which shows the stories one way: the repo writes, the board only shows (docs/features/board-sync.md).
  board: {
    provider: "monday",
    // Empty until the project has a board; the wf board commands refuse while it is.
    boardId: "",
    tokenEnv: "MONDAY_API_TOKEN",
    apiVersion: "2026-10",
    // The branch whose pushes the board-sync workflow runs on, and the GitHub Environment holding the token, limited to it.
    branch: "main",
    environment: "board",
    columns: {
      storyId: "story_id", area: "area", status: "wf_status", chunk: "chunk", story: "story", pr: "pr", owner: "owner", clientReview: "client_review", frames: "frames", screenshots: "built_screens",
      workId: "work_id", workStatus: "work_status", workWho: "work_who", workNote: "work_note", unblocks: "unblocks",
    },
    // Each column's title, which wf board setup --create gives it; a board that already has a "Status" column titles the kit's own another way.
    titles: {
      storyId: "Story ID", area: "Area", status: "Build", chunk: "Chunk", story: "Story", pr: "PR", owner: "Owner", clientReview: "Client review", frames: "Frames", screenshots: "Built screens",
      workId: "Work ID", workStatus: "Work status", workWho: "Who", workNote: "Status note", unblocks: "Unblocks",
    },
    statuses: { drafting: "Drafting", backlog: "Backlog", planned: "Planned", inProgress: "In progress", checking: "Checking", done: "Built" },
    // A work item's own status labels, one a plan doc's status word; the Build column stays for stories.
    workStatuses: { done: "Done", now: "Now", next: "Next", later: "Later", waiting: "Waiting" },
    // Work that is not a story, from each listed area's plan doc (docs/features/board-sync.md#work-items). No plan listed, and it is off.
    workItems: { plans: {}, group: "{area} · Behind the scenes", people: {} },
    // The Client review column's labels when setup --create makes it; after that they are the team's and the client's, never checked.
    reviewLabels: ["Not ready", "Ready for review", "Approved", "Changes requested"],
    // The review label marked done.
    reviewDone: "Approved",
    // The largest frame picture sync uploads; a bigger one is skipped with a note.
    frameMaxBytes: 5000000,
    // The screen-list rows whose built screen a Built story shows: "all", or "framed" for Frame rows only.
    screenshots: { rows: "all" },
    retiredGroup: "Retired",
    // The bot posts with the owner's token, so it signs as a helper of its own name.
    bot: { name: "Orbit" },
    // The emails of the people whose every board comment feedback reads, not only one addressed to the bot.
    readFrom: [],
    // Each client's label with its people: monday user IDs, emails, or a whole domain such as "@acme.com". Their comments are read as that client's.
    clients: {},
    // pullRequests: every pull request of a story's chunks in its pinned comment; off, as a client may not care for them.
    show: { deliveryNotes: true, frames: true, screenshots: true, clientQuestions: true, pullRequests: false },
    // How each acceptance line was checked, from the proof files, in the pinned comment: "off", "summary", or "steps".
    proof: "off",
    // Where that goes: "after", the criteria alone first, to copy; "list", one list; or "quoted", grey under each line.
    proofLayout: "after",
    // The mark by each line: "color", thin, in green, amber, and red; "plain", as the text is; or "none".
    proofMarks: "color",
  },
  // Each feature's switch: "auto", "on", or "off" (docs/layout/feature-switches.md). auto follows the plugins enabled, or the feature's own setting.
  features: Object.fromEntries(FEATURE_IDS.map((id) => [id, "auto"])),
};

export const REASONS = {
  "github.check.timeout": "The measured groups finished in under three minutes (2026-12-03), so twenty stops only a stuck job, long before GitHub's own six hours.",
  "app.kind": "The kit's first project is a Tauri app; a web app says so with web, so neither is guessed from the files.",
  features: "A project turns off what it does not use, and nothing left on still asks for it; auto keeps what the plugins already chose, so an upgrade changes nothing until a switch is set.",
  "hooks.blindness": "A blind agent's finding counts only if it did not see what it judges, so the guard holds each to its prompt's reads (audit W-08); off is for mending the guard itself.",
  "board.screenshots.rows": "Every screen-list row naming a story is a screen the client may ask about; the owner can drop the rows with no frame if a story's count gets too long (the owner's call, 2026-11-11).",
  "board.proof": "A client reads how the work was checked only when the owner wants them to, so it starts off; and a test's name is the team's words, so the client never sees one: steps shows a sentence written for them (story-proof.md, 2026-12-31).",
  "board.proofLayout": "In one list, a promise and how it was checked read as one text, so the client gets the criteria alone first, which copy out clean, and how each was checked in a part of its own (the owner's call, board-sync.md, 2027-01-01).",
  "board.proofMarks": "A thin tick in green says what is done at a glance; emoji looked blocky beside the text, and grey marks were hard to see (the owner's call, board-sync.md, 2027-01-01).",
  "board.show.screenshots": "A screenshot shows what was built, so it waits for Built: a story still being built would show the client a half-done screen (the owner's call, 2026-11-11).",
  "board.frameMaxBytes": "A frame picture is a screenshot of one screen, well under a megabyte; 5 MB leaves room and stops a stray large file reaching the client, far under monday's own 500 MB.",
  "board.statuses.done": "The repo knows when a story is built, not when the client accepts it, so the last build label says Built and the client's own Client review column says when it is done (the owner's call, 2026-11-11).",
  "board.titles.status": "Build sits beside the client's Client review, so neither is a bare Status.",
  "teamServer.tokenEnv": "The token is a person's own, from their invite link, so it lives in an environment variable or a gitignored .env, never in a committed file.",
  "board.tokenEnv": "The token is a person's own monday API token, so it lives in an environment variable, a gitignored .env, or a CI secret, never in a committed file.",
  "board.readFrom":
    "A client's founder who is a member on monday, not a guest, writes to the bot without its name first; listing them by the email monday gives, never the name a person sets, reads each of their comments (the owner's call, 2026-12-21).",
  "board.clients":
    "Feedback comes from several clients and several addresses, and one label for all of them lost who asked; a user ID keeps an email out of a public repo's config (the owner's call, 2026-12-22).",
  "logs.feedback":
    "Most of 89 real comments asked for a change, and with no place of its own each became an open question; a row a point also says each comment was read, which its thread cannot (the owner's call, 2026-12-22).",
  "board.bot.name":
    "The bot posts with the owner's own token, so a name of its own tells the client its friendly, automated replies from the owner's (the owner's call, 2026-11-11).",
  "board.environment":
    "A repository secret is readable by a workflow on any branch a team member pushes; an environment whose deployment branches are only board.branch is not (the owner's call, 2026-11-10).",
  "board.apiVersion": "monday retires a version about a year after it is current; 2026-10 was current at the 2026-11-10 trial, so a pin keeps a call's shape from changing under the kit.",
  "board.workItems.people":
    "Sync never touched Owner; a step waiting on someone outside the work is the one place a monday notification helps, so Owner on a work item is sync's only while this names people (the owner's call, 2026-11-20).",
  "board.columns.workId": "A work item is found by its own ID, never the Story ID column, so the story sync's retire rule cannot reach it.",
  "board.workStatuses": "A work item's status is a column of its own, so Build keeps meaning what it says for stories, and a story's Drafting or Backlog is never stretched over the work before it.",
  "logs.looseQuestions":
    "A project upgrading from the bullet form moves its questions by hand once; until then its log is listed here, so doc:check fails only a ticked item, never the old shape.",
  "docs.blockWords":
    "A paragraph or bullet over 60 words stops reading at a glance; the 2026-11-04 count found blocks up to 304 words that people skipped.",
  "docs.written":
    "Dates in logs and workflow docs say when something was written, so one after today is a slip (2026-11-08: 105 dates a day ahead).",
  "docs.history": "Research and closed findings record what was true then; checking their links would rewrite history.",
  "ask.notify":
    "The person often keeps the browser on another screen, or the pane tucked in the sidebar, and missed that the chat was waiting on a page until they read the whole reply (2026-11-17); a page's own notifications only worked once turned on, and only while a page was open.",
  "ask.open":
    "A developer using Orca runs Claude Code in Orca's terminals, with no desktop browser pane, and Orca has a browser tab per worktree (2026-11-18); the kit picks by the harness so one skill step opens the page wherever the person is.",
  "ask.keep":
    "wf disk removed the whole served folder each time it ran, ask pages, answers, and kept rounds with the test output, a page an agent still waited on included (2026-12-13). Thirty days matches how long the inbox shows an answered page.",
  "ask.remind": "Ten minutes is long enough that a person answering is not interrupted, and short enough that a page missed the first time does not hold a chunk for an hour.",
  "app.build":
    "Freeorbit shot two full deep runs, about 35 minutes, on a build made before a schema change, and every screen failed to start; a rebuild step in the skill was skipped twice (2026-11-20, 2026-11-21). A build the run does itself cannot be skipped, and an up-to-date one costs a few seconds.",
  "review.dataRubric":
    "Freeorbit and Atlas NX each made their schemas with no shared conventions: mixed singular and plural names, unchecked text dates and flags, no row times (2026-11-21). A model reads as data structure, so the structure pass checks it; injection and personal data stay with security, indexes and migrations' cost with performance.",
  "review.performanceRubric":
    "Every pass read the whole rubric, and the performance rules were a quarter of it; on their own, the security and structure passes skip them, and the rubric stays under growth.largeDoc (2026-11-18).",
  "review.gates.pr":
    "A review held only at chunk end leaves a quick change and a push after the review unreviewed; a project that wants every pull request reviewed at its head has CI check the committed ledger, with no model in CI and no hook budget spent (the owner's call, 2026-12-21).",
  "review.gates.commit":
    "A project that wants each change reviewed before the next is built on it reviews each commit; a review cannot run in a git hook's budget, so the commit skill holds it, the review runs on the commit just made, and the pull request gate catches a commit made by hand (the owner's calls, 2026-12-21).",
  "review.gates.chunk":
    "The choice page let a chunk end defer its review again and again, and one project had three light runs waiting and no deep run; a project that wants a depth at each chunk end sets it, and the page then offers that run and deeper ones only.",
  "review.prComment":
    "A reviewer of a pull request saw neither what the review found nor what was done with it, and a project that reviewed in pull requests before the kit kept its findings in them; a comment, not the body, keeps the tables out of main's history (the owner's call, 2026-12-21).",
  "review.summaryPage":
    "With a ledger file per pull request, no file on the base branch holds every finding, and one that did would conflict in every pull request again; a page built on a branch of its own is always whole, and nothing merges it. Off by default: its job may write to the repository (the owner's call, 2026-12-30).",
  "logs.ledgerReviews":
    "Every review run edited the same lines of one file, so of 92 merges of main into a pull request in a project of five, 78 conflicted in the ledger, and GitHub runs no check while one does; with a file per pull request, 4 did (replayed 2026-12-30).",
  "logs.ledgerKeep":
    "Dropping fixed findings kept the ledger small once a project closed 854 of them (v1.25.0); a project that wants to show what each review fixed archives them in the closed period files instead, each the size of a week or month; the closed summary gains a row each, about 110 bytes, until logs.ledgerKeepFor prunes them (the owner's call, 2026-12-21).",
  "logs.ledgerClosedPeriod":
    "A project closing about 70 findings a week filled a month's file to 300 KB (Freeorbit, 2026-11); a week's file stays near 50 KB, and a slower project can file by month.",
  "review.performance":
    "Security follows a value across trust boundaries and performance follows the work on a hot path, so they read the code differently and each is its own pass. A deep run reads everything, and a light run's change reaches a hot path only through its files, so the pass costs a light run nothing when the change cannot slow one (2026-11-17).",
  "review.verify":
    "The security and structure passes already cite evidence for every finding, and the reviewer decides each one; a third pass to disprove them costs another full read for few drops (2026-11-13: 17 drafts, all kept).",
  "review.models":
    "The deep pass reads whole files on the strongest model; verify always runs on a different model than the pass it checks, so one model's blind spot is not checked by itself.",
  "efficiency.checkEvery":
    "Five chunks gives enough rows to see a repeat without letting one run for a week; it is a hypothesis the check itself reviews.",
  "growth.largeDoc": "15,000 bytes is about 4,000 tokens, the point where reading a doc whole costs more than searching it.",
  "growth.largePrompt": "A skill or agent over 10,000 bytes loads about 2,500 tokens each time it runs; split reference parts out.",
  "buildOrder.stepWords": "A step cell starts with one status word so status can be read by a script, not by reading the log.",
  "design.size": "1280 by 800 is a common laptop window and the size the Freeorbit frames were drawn and reviewed at; a frame is a still picture of one window.",
  "design.check.sizes":
    "The drawing size and a small window, 800 by 560, so a layout that only works wide is caught before the app is built (from Freeorbit's smallest-window story).",
  "design.check.narrowBelow":
    "Wide frames draw a scrolling list as a pane cut at the bottom on purpose; below 1100 wide, panes grow instead, so a cut there is a fault.",
  "design.kinds":
    "A mark's colour means one thing in every picture; the kit's five cover most questions, and a project adds its own rather than changing one.",
  "app.memoryMax":
    "A runaway page once used all of a VM's memory and froze the machine; 1500 MB holds a Tauri debug app with room, and the cap stops a loop before the desktop does.",
  "app.runtimeMaxSec": "An agent's app left running after a turn stops itself in 15 minutes, longer than any one test run.",
  "e2e.testerModel": "Walking journeys and reading page text is steady, long work that Sonnet does well; every draft is replayed by the main session before it counts.",
  "e2e.journeysPerAgent": "About eight journeys filled a tester's context in the 2026-11-06 Uplink run (76k to 135k tokens a walk); more made later journeys less careful.",
  "github.plan": "Rulesets and branch protection need a public repository or a paid plan, so the plan decides whether main is held by GitHub or only by the local git hooks.",
  "github.blankIssues": "Off: a form asks for what someone needs to act on an issue, such as the steps and the story it breaks, which a blank issue skips.",
  "github.checkWorkflow": "Off by default: private Actions minutes are capped on the free plan, and a full check can need a whole toolchain; the local gates run it before every pull request.",
  "docs.union":
    "GitHub's merge ignores merge=union (tested 2026-11-09), but a local rebase onto main honours it, so rows added on two branches both land; logs edited in place, such as the ledger, stay out, since union would keep both edits.",
  "docs.bulletWords": "A bullet a reader takes in at once is a short line; 15 words keeps a split table cell scannable (2026-11-09, the screen lists).",
  "docs.cellWords":
    "Thirty words is one plain sentence; the 2026-11-09 decisions log had 271 rows of 60 to 110 words, read by date and too long to scan.",
  decisionTopics: "Decisions that span areas need a home of their own; stack, design, and workflow covered every Freeorbit decision that was not one area's.",
  "screens.runs":
    "A chunk-end review shoots many screens and is read from its pictures, while a build-time check is often watched as it runs (Atlas NX, 2026-11-10; Freeorbit, 2026-11-16), so each kind says where it shows and how many at once. One word for where, in place of headless, a display, and --jobs 1, so no setting is silently ignored for an app it does not fit.",
  "screens.runs.review.jobs": "Eight apps at once measured fastest on an 8-core machine (2026-11-09: 8 and 10 tied); more only adds memory.",
  "screens.runs.build.jobs": "Eight apps at once measured fastest on an 8-core machine (2026-11-09: 8 and 10 tied); more only adds memory.",
  "screens.sample":
    "A sample is a quick look before a deep run of hundreds of screens (Freeorbit, 419 at chunk end, 2026-12-06); 24 is about two minutes at the 5 to 7 seconds a screen its log shows, and one reader's brief.",
  "screens.readerModel":
    "Reading a picture pair for differences is triage the main session checks; Sonnet does it well for less, and the main session reads every flag in full.",
  "disk.minimumGb":
    "Cleaning only below 10 GB let 19 GB of old build units sit on a disk with room to spare, and forcing a clean took npx wf disk 10000; the owner chose to clean each time the check runs (Freeorbit, 2026-12-01). A project that wants the old gate sets a number.",
  "disk.incrementalBelowGb":
    "Removing incremental data makes the next build slower, so with no minimum the check runs it only when space is short; the owner chose to clean each time, not to slow every build after it (Freeorbit, 2026-12-02).",
  "disk.stale.days":
    "A dependency change leaves old binaries behind under new names; a week keeps what any current branch still links, judged by when a file was last read or written, since cargo reads a unit it reuses without writing it, and cargo rebuilds the rest from local sources.",
  "tracks.notQuick": "A test-data spec is a doc, but the generator's stamp test reads it, so a one-cell edit there failed the full check (2026-11-10, Freeorbit PR #94); such a change takes the chunk track.",
  "tracks.plan":
    "Work on a live system had a plan only because the owner asked for each by hand, and a chunk of stories alone never needed one, so it is offered where it helps and a reason always passes (docs/features/chunk-evidence.md, 2027-01-02).",
  "tracks.proof":
    "With testdata off, or on with no spec, how a chunk's lines were checked was written nowhere and nothing said so. Such a project was never told to name its lines in its tests, so its first chunk end may name nearly all of them: that is said, and holds nothing until the project asks for it (2027-01-01).",
  "tracks.sentences":
    "The sentences were asked for only with a board and test data on, so a project with neither had a blank column for what each check showed. They help a person working alone too, who reads what was tried without reading the tests (the owner's call, 2027-01-01). A project that never had any starts with every line to write, so it is said, and holds nothing until the project asks for it.",
  "tracks.evidence.full":
    "Most findings of a finished chunk are low and put off, so the code review's table was the longest on the page and told its reader the least; the ledger has each one (the owner's call, 2027-01-01).",
  "tracks.quickPaths":
    "Docs, tools, and the workflow's own files change no story or screen, so a fix there needs no chunk start, review, or screen check; anything else is a chunk.",
  "check.steps": "Each project's checks differ by stack, so the kit runs the list and the project names its steps; slow ones wait for --all so a check while working stays quick.",
  "branches.protected": "The base stays releasable and a release line takes only fixes, so both change only through pull requests (branches.md).",
  "branches.slugMax": "Forty characters keeps a branch name readable in a list and a prompt.",
  "branches.pattern": "Most projects take the kit's names; one that already names branches its own way, with tools that read them, keeps its names rather than renaming its history.",
  "commits.subject": "A subject that starts with the part of the project it changes reads at a glance in the log.",
  "hooks.chain": "Pointing git at the kit's hooks turns any other runner's hooks off; naming the runner here keeps its checks running after the kit's.",
  "design.samePicture":
    "Chromium draws letters a little differently on each machine, so a picture drawn on another computer differs in every line of text; compared in 4x4 blocks, 133 frames redrawn from unchanged sources stayed at or under 73 hard blocks and 834 soft ones (2026-12-17), and a 60x50 button is about 190. A project whose pictures still churn raises its limits.",
  "design.source": "Some designers draw in HTML beside the code, others only in a design tool; with png the exported pictures are the frames, and the storyboard and screen review work the same.",
  "ai.tools": "Claude Code reads the kit's plugins directly; OpenCode needs generated agent and command files, and Codex a stub per skill, which only a team using each should carry.",
  "github.adminBypass": "GitHub never lets an author approve their own pull request, so a team with one reviewer could not merge that reviewer's work; init turns it on only then. It names organization admins, so it fits an organization's repository, and it lets them merge a pull request, never push.",
  "app.web.sizes": "A website is used at many widths; desktop, tablet, and mobile are common device sizes (a 1440-wide laptop, a portrait tablet, a 390-wide phone), and a project changes or adds its own.",
  "app.runner": "systemd units give the memory cap and the journal on Linux; macOS and Windows have no systemd, so auto falls back to process groups, or process trees on Windows, with the time limit kept and no memory cap.",
  "screens.reducedMotion": "A picture is taken about half a second after a page settles, which can catch a row rising or a shimmer moving, so a screen with motion looked changed on every run (2026-12-03). With its motion off the screen is the same each run, and the app needs no code that knows the kit.",
  "app.web.reducedMotion": "A person trying the app sees its motion, as its users do; a start that takes pictures asks for reduced motion.",
  "app.web.sandbox": "Chromium's sandbox keeps a page's code away from the computer; Ubuntu 24.04 runners forbid the user namespaces it needs, so CI turns it off there and nowhere else. It covers the web driver only.",
  "release.prepare": "A prepare pull request puts the version and the notes through review before the tag; a project that deploys each pre-release for testing can tag those straight from main.",
  "release.notes": "Notes in the changelog travel with the code and are reviewed in the prepare pull request; a project that tags straight from main, or whose users read GitHub's releases, can keep them there instead.",
  "app.web.headless": "An agent reads the page and its pictures, not the screen, so a headless browser leaves the person's desktop alone; turn it off to watch a run.",
  "lanes.names": "A contract first, then the front end and the back end at once, then integration: the order that lets two developers build one chunk without waiting on each other.",
  team: "Solo gives one person every role and flags nothing for sign-off.",
  kind: "Rules come from stories in an app, but from source documents and an outside expert in a domain product (Atlas NX, 2026-11-13), so the kind says which test-data layers and steps apply.",
  "testdata.limits.lines":
    "About a page. Forty lines (2026-11-13) left Freeorbit 230 files averaging 19 lines, 49 of them 10 or fewer, and an agent opened a dozen to read one flow; at 100, its move area went from 12 files to 4 with every row kept (2026-11-14).",
  "testdata.limits.small": "A file under 15 lines is a heading and a few rows: it costs a read and a link for less than it holds, so it belongs in a sibling.",
  "testdata.limits.folder": "A small folder reads better as one file than as a README and its parts, but only when that file, without the README's index, still fits testdata.limits.lines; Freeorbit's merges found five folders under 150 lines whose one file would pass 100 (2026-11-14).",
  "testdata.limits.areaKB": "About 10,000 tokens, the size where the route step already proposes splitting an area by dataset group.",
  "testdata.chunkChecks":
    "An acceptance line no test proves is a promise nobody kept. Check rows held that job until Freeorbit had 560 for 105 stories, half cited by no code (2026-11-15); a story's own lines are a bounded list with one author. Warn eases in a project whose tests cite check IDs.",
  "testdata.chunkScope":
    "Gating every line made the risk tags buy nothing: Freeorbit's open chunks had 363 unproven lines, 272 of them low-risk, and closing one chunk's 8 took 7 new tests (2026-11-15). A low-risk line is still counted, and still walked when its proof row says so.",
  "testdata.untagged":
    "A Type is what lets the owner's review show only what is theirs. A rule's category gives it where it can (Data markers and Stand-ins are craft, Never sent or stored is safety), so only the rest need one.",
  "testdata.limits.questions":
    "A story check with no cap grows with the designer's diligence, not the stories' gaps; five ranked questions fit one ask and are answered, and a longer list is skimmed.",
  "testdata.limits.propose":
    "The designer may see a promise the story forgot, but it is the owner's story: two proposed lines a story keeps it a suggestion, not a second spec.",
  "testdata.limits.highShare":
    "Freeorbit tagged 60 of 105 stories high (2026-11-15), so the tier no longer said where depth goes; a third is about what money, privacy, and irreversible steps are of an ordinary app.",
  "testdata.limits.allow": "A budget nothing can exceed gets worked around; an exception named here is the owner's choice, on the record.",
  "testdata.limits.fixtures":
    "Freeorbit's spec had about 490 fixture rows over 38 stories, 13 a story, and one rule's 13 rows were all classes of one pasted address (2026-11-14); classes of an input are listed once, so a flow keeps only the few cases it alone shows.",
  scopes: "A commit subject and a branch start with the part of the project they change, so the log reads at a glance; a project lists its own.",
  areas: "Each area goes through the four steps on its own, and its prefix makes story IDs, a prefix and a number, that never change.",
  roles: "Four roles cover a team of 4 to 5: one person may hold several, and developer may carry a specialty such as developer:frontend.",
  decisions: "Each kind of choice in the asking rules goes to the role that owns its outcome, so a team knows whom to ask before work depends on it.",
};
