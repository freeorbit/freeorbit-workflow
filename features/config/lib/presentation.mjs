// The words of the settings page (wf config --ask): each row, a feature or a
// part that is always on, with its name and what it does, and its main
// settings, each with a label, what choosing it changes, and what each of its
// values means. Every other setting has its line in descriptions.mjs and is
// changed with `wf config set`. They are written for a person new to the kit,
// so they say what happens and not how; features/config/test/settingspage.test.mjs
// holds each path, value, and length.

/**
 * The rows. A row whose id is a feature has its switch. A setting has `path`,
 * `label`, and `line`; `options`, each value with its `label` and `line`, for
 * one that takes a few words, or true and false; `needs`, the setting of the
 * same row that it means nothing without, with the value or values it needs;
 * `must` for one its row, or what it needs, does not work without; and a
 * `placeholder`, a `unit`, or the least whole number, `min`, for one that is typed.
 */
export const ROWS = [
  {
    id: "project", name: "Project",
    line: "What this project is, who makes its decisions, and which agent tools the team uses.",
    settings: [
      {
        path: "project", label: "Project name",
        line: "Shown at the top of AGENTS.md, the instructions every agent reads first.",
        placeholder: "Acme Notes",
      },
      {
        path: "team", label: "Who answers the agent's questions",
        line: "Decides who each question goes to, and whether finished work waits for someone's answer before it is merged.",
        options: {
          solo: { label: "One person", line: "You answer everything; nothing waits for anyone else" },
          team: { label: "Several people", line: "Each question goes to whoever has that role; a merge waits for it" },
        },
      },
      {
        path: "kind", label: "What kind of project this is",
        line: "Pick the closest. App has ready-made steps for the agent; the others only give it written advice so far.",
        options: {
          app: { label: "App", line: "Tested against what users should be able to do" },
          "domain-product": { label: "Expert-led product", line: "Also tested against an expert's knowledge and source documents" },
          "data-pipeline": { label: "Data pipeline", line: "Tested against the data going in and the results coming out" },
          integration: { label: "Integration", line: "Tested against another system's API and its limits" },
          catalog: { label: "Catalog", line: "Tested against public sources, checked by a reviewer" },
        },
      },
      {
        path: "ai.tools", label: "AI coding tools the team uses",
        line: "Adds the files each tool needs to the repository. If you stop using OpenCode or Codex, delete its files yourself.",
        options: {
          claude: { label: "Claude Code", line: "Uses the kit's plugin; no skills are copied into your project" },
          opencode: { label: "OpenCode", line: "Adds agent and command files, which the kit keeps up to date" },
          codex: { label: "Codex", line: "Adds a short file for each of the kit's skills" },
        },
        must: true,
      },
    ],
  },
  {
    id: "review", name: "Code review",
    line: "The agent reviews code for security, structure, and speed, and tracks each fault it finds.",
    settings: [
      {
        path: "review.gates.chunk", label: "Review needed to finish a chunk",
        line: "A chunk is one planned piece of work. This is the review the agent must do before the chunk can be closed.",
        options: {
          choose: { label: "Ask each time", line: "The agent asks you; you can also put the review off and close it" },
          light: { label: "Light review or deeper", line: "The agent must read at least the changes; it cannot be put off" },
          deep: { label: "Deep review", line: "The agent must read every changed file in full; this costs more" },
        },
      },
      {
        path: "review.gates.pr", label: "Review needed on each pull request",
        line: "A GitHub check fails until someone has the agent review the latest code. It uses your AI plan and, if private, GitHub Actions minutes.",
        options: {
          off: { label: "No review needed", line: "Pull requests are not checked for a review" },
          light: { label: "Light review or deeper", line: "The agent must have read at least the changes" },
          deep: { label: "Deep review", line: "The agent must have read every changed file in full; this costs more" },
        },
      },
      {
        path: "review.gates.commit", label: "Review after each code commit",
        line: "The agent reviews each commit it makes, which uses your AI plan every time. Commits you make by hand are not reviewed.",
        options: {
          off: { label: "No review", line: "Commits are not reviewed; your other review settings still apply" },
          light: { label: "Light review", line: "The agent reads the changes, and other code where it needs to" },
          deep: { label: "Deep review", line: "The agent reads every changed file in full, so it costs more" },
        },
      },
      {
        path: "review.prComment", label: "Post the review on the pull request",
        line: "Lists faults found, fixed, and still open, security ones too: public if the repository is. If private, it uses GitHub Actions minutes.",
        options: {
          true: { label: "Post a comment", line: "One comment, updated on each push; none if it comes from a fork" },
          false: { label: "Do not post", line: "Faults are only in the project's review files" },
        },
      },
      {
        path: "review.dataEngines", label: "Databases with their own review rules",
        line: "Reviews also look for mistakes special to each database you pick.",
        options: {
          mongodb: { label: "MongoDB", line: "Adds rules on document shape, size, and embedded data" },
          mysql: { label: "MySQL", line: "Adds rules on text encoding, table engine, and dates" },
          postgres: { label: "Postgres", line: "Adds rules on keys, dates, and partial indexes" },
          sqlite: { label: "SQLite", line: "Adds rules on foreign keys, strict tables, and keys" },
        },
      },
    ],
  },
  {
    id: "testdata", name: "Test data",
    line: "Makes test data from your user stories, and checks each requirement was shown to work.",
    settings: [
      {
        path: "testdata.chunkChecks", label: "When a requirement has no proof",
        line: "What happens at the end of a chunk, one planned piece of work, if no test or person has shown that a requirement works.",
        options: {
          fail: { label: "Keep the chunk open", line: "It cannot be closed until each requirement has proof" },
          warn: { label: "Warn only", line: "You are told what has no proof, and the chunk can be closed" },
          off: { label: "Do not check", line: "You are not told, and the chunk can be closed" },
        },
      },
      {
        path: "testdata.chunkScope", label: "Which requirements need proof",
        line: "High-risk ones are marked in your stories, such as for money or privacy. Safety rules need proof with either choice.",
        options: {
          high: { label: "High-risk ones", line: "Others without proof are counted for you, but hold nothing up" },
          all: { label: "All of them", line: "Low-risk ones need proof too, which means more tests" },
        },
        needs: { field: "testdata.chunkChecks", is: ["fail", "warn"] },
      },
    ],
  },
  {
    id: "design", name: "Screen designs",
    line: "Keeps a picture of each planned screen, for you to approve before it is built.",
    settings: [
      {
        path: "design.source", label: "Where screen designs come from",
        line: "Whether an agent draws the designs in your project, or you export them from a design tool.",
        options: {
          html: { label: "Drawn by an agent", line: "It writes them as web pages, and the kit takes the pictures" },
          png: { label: "Exported pictures", line: "You export PNG files from a tool such as Figma" },
        },
      },
      {
        path: "design.size", label: "Window size for designs, in pixels",
        line: "Width and height. Exported pictures must match the width. A web app also opens at this size by default.",
        placeholder: "1440, 900",
      },
    ],
  },
  {
    id: "screens", name: "Screen checks",
    line: "Takes pictures of the built app's screens and compares them with their designs.",
    settings: [
      {
        path: "screens.scope", label: "Script that finds the affected screens",
        line: "A JavaScript file that lists the screens a change affects. The agent can write it for you. Screen reviews cannot start without it.",
        placeholder: "scripts/screen-scope.mjs",
      },
      {
        path: "screens.runs.review.show", label: "Where apps open during a screen review",
        line: "For the check of the screens at the end of a chunk, one planned piece of work. It can open many screens.",
        options: {
          auto: { label: "Automatic", line: "Web apps: hidden. Desktop apps: hidden if possible, else on your screen" },
          screen: { label: "On your screen", line: "One app at a time, so you can watch" },
          virtual: { label: "On a hidden display", line: "Needs Linux with KDE; without it, apps open on your screen" },
          headless: { label: "No window", line: "Hidden, several at once; for web apps only" },
        },
      },
      {
        path: "screens.runs.build.show", label: "Where apps open while building",
        line: "For checks of a few screens while work is still going on. Pick your screen if you like to watch.",
        options: {
          auto: { label: "Automatic", line: "Web apps: hidden. Desktop apps: hidden if possible, else on your screen" },
          screen: { label: "On your screen", line: "One app at a time, so you can watch" },
          virtual: { label: "On a hidden display", line: "Needs Linux with KDE; without it, apps open on your screen" },
          headless: { label: "No window", line: "Hidden, several at once; for web apps only" },
        },
      },
    ],
  },
  {
    id: "app", name: "App testing",
    line: "Lets an agent start your app, click through it, and take screenshots to test its work.",
    settings: [
      {
        path: "app.kind", label: "What kind of app you are building",
        line: "Decides how an agent starts and controls your app. Each kind asks for its own settings below.",
        options: {
          tauri: { label: "Tauri desktop app", line: "Opens your debug build in a window; works on Linux only for now" },
          web: { label: "Web app", line: "Starts your servers and opens the site in Chromium" },
        },
      },
      {
        path: "app.name", label: "Short name for the test app",
        line: "Names the test app's processes and temporary folders. An agent cannot start the app without it.",
        placeholder: "acme-notes",
      },
      {
        path: "app.web.url", label: "Address the app opens at",
        line: "The page an agent opens. Start your app yourself first, or ask the agent to set up starting it for you.",
        placeholder: "http://localhost:3000",
        needs: { field: "app.kind", is: "web" },
      },
      {
        path: "app.binary", label: "Where the debug build is",
        line: "Desktop apps only. The program an agent starts, as a path from the project's folder. It cannot start the app without it.",
        placeholder: "src-tauri/target/debug/acme-notes",
        needs: { field: "app.kind", is: "tauri" },
      },
      {
        path: "app.bundleId", label: "The desktop app's identifier",
        line: "Desktop apps only. Copy \"identifier\" from tauri.conf.json, or ask the agent to. It cannot start the app without it.",
        placeholder: "com.example.acme-notes",
        needs: { field: "app.kind", is: "tauri" },
      },
      {
        path: "app.build", label: "Command that builds the desktop app",
        line: "Desktop apps only. Runs before each screen check, so pictures never show an old build. Empty means you build it yourself.",
        placeholder: "cargo build -p acme-notes",
        needs: { field: "app.kind", is: "tauri" },
      },
    ],
  },
  {
    id: "e2e", name: "End-to-end tests",
    line: "An agent uses your app as a person would and reports where it breaks your user stories.",
    settings: [
      {
        path: "e2e.testerModel", label: "AI model the tester uses",
        line: "The tester is an AI agent. Type a model's name, such as sonnet or opus: a stronger one may notice more, and costs more. Claude Code only.",
        placeholder: "opus",
      },
      {
        path: "e2e.reads", label: "Docs the tester may read",
        line: "The testing agent never sees your code. List the docs it needs, such as how to start the app or which test accounts to use.",
        placeholder: "docs/app-testing.md",
      },
    ],
  },
  {
    id: "release", name: "Releases",
    line: "Takes a release from version to published notes, asking before it tags or publishes.",
    settings: [
      {
        path: "release.prepare.stable", label: "How a stable release is prepared",
        line: "A tag marks the code as a release. Choose whether you see the version and notes in a pull request before that.",
        options: {
          true: { label: "Pull request first", line: "You review the version and notes before the release is tagged" },
          false: { label: "Tag straight from main", line: "No pull request to review; version numbers in files are not updated" },
        },
      },
      {
        path: "release.prepare.preRelease", label: "How a pre-release is prepared",
        line: "The same choice for test versions, such as 1.2.0-rc.1.",
        options: {
          true: { label: "Pull request first", line: "You review the version and notes before the release is tagged" },
          false: { label: "Tag straight from main", line: "No pull request to review; version numbers in files are not updated" },
        },
      },
      {
        path: "release.notes", label: "Where release notes are published",
        line: "Where people read what changed. When you tag straight from main, this is ignored and the notes go to GitHub.",
        options: {
          changelog: { label: "Changelog file", line: "You review the notes before the tag; they are kept with the code" },
          github: { label: "GitHub Release", line: "Published on GitHub after the tag, once you agree" },
        },
      },
      {
        path: "release.workflows.build", label: "Workflow file that builds a release",
        line: "The file's name in .github/workflows, such as release.yml. It starts when a release is tagged. Leave empty if you have none.",
        placeholder: "build.yml",
      },
      {
        path: "release.workflows.publish", label: "Workflow file that publishes a release",
        line: "The file's name in .github/workflows. The agent starts it last, once you agree, to make the release public. Leave empty if you have none.",
        placeholder: "publish.yml",
      },
    ],
  },
  {
    id: "team", name: "Team server",
    line: "Puts the agent's questions on your server, so teammates and clients can answer anywhere.",
    settings: [
      {
        path: "teamServer.url", label: "Address of your team server",
        line: "Question pages are sent here, and people join by invite. Each computer also needs an access token: ask the agent how. Empty sends nothing.",
        placeholder: "https://asks.example.com",
      },
      {
        path: "teamServer.project", label: "This project's name on the server",
        line: "Keeps its pages apart from other projects'. No page can be sent without it. Use a-z, 0-9, and hyphens.",
        placeholder: "acme-notes",
        needs: { field: "teamServer.url", is: undefined },
        must: true,
      },
    ],
  },
  {
    id: "board", name: "Client board",
    line: "Shows your client how the work is going on a monday.com board, and reads their comments.",
    settings: [
      {
        path: "board.boardId", label: "Which monday.com board to use",
        line: "The number in the board's web address. With an access token, each merge to main then updates what the client sees. Empty sends nothing.",
        placeholder: "1234567890",
      },
      {
        path: "board.show.deliveryNotes", label: "Tell the client when something is built",
        line: "When a story, one thing a user can do, is built, posts a short note on the board and asks the client to look.",
        options: {
          true: { label: "Post a note", line: "The client is told what is new and asked to look at it" },
          false: { label: "Do not post", line: "Its status on the board changes, but no note is written" },
        },
        needs: { field: "board.boardId", is: undefined },
      },
      {
        path: "board.show.clientQuestions", label: "Ask the client questions on the board",
        line: "Posts each question only the client can answer, on the story it is about.",
        options: {
          true: { label: "Ask on the board", line: "The client can reply there, and the agent reads it" },
          false: { label: "Do not ask there", line: "You ask the client these questions yourself" },
        },
        needs: { field: "board.boardId", is: undefined },
      },
      {
        path: "board.show.frames", label: "Show the client the designs",
        line: "Puts the design pictures of each story on the board.",
        options: {
          true: { label: "Show designs", line: "The client sees what is planned before it is built" },
          false: { label: "Do not send designs", line: "No design pictures are sent; any already there stay" },
        },
        needs: { field: "board.boardId", is: undefined },
      },
      {
        path: "board.show.screenshots", label: "Show the client the finished screens",
        line: "Puts pictures of the real app on a story once it is built, never while it is half done.",
        options: {
          true: { label: "Show screens", line: "The client sees the result without opening the app" },
          false: { label: "Do not send screens", line: "No app pictures are sent; any already there stay" },
        },
        needs: { field: "board.boardId", is: undefined },
      },
      {
        path: "board.proof", label: "Show the client how work was checked",
        line: "How each requirement was checked. New results need Test data on. Turning that off leaves old ones shown: pick Do not show to hide them.",
        options: {
          off: { label: "Do not show", line: "The client sees nothing about how work was checked" },
          summary: { label: "Show the result", line: "How and when each was checked, and the name of who tried it" },
          steps: { label: "Result and details", line: "Also the name of each test, and the notes from trying it" },
        },
        needs: { field: "board.boardId", is: undefined },
      },
    ],
  },
  {
    id: "git", name: "Git",
    line: "How branches and commits are named, and whether your own git hooks keep running.",
    settings: [
      {
        path: "branches.pattern", label: "How branches must be named",
        line: "Empty: a part's short name, a slash, and a few words, as in app/fix-login. Other names are refused. Ask the agent for a rule of your own.",
        placeholder: "(?<user>[a-z]+)/(?<slug>[a-z0-9-]+)",
      },
      {
        path: "commits.subject", label: "How commit titles start",
        line: "Put before every commit and pull request title. {scope} becomes the part changed, so {scope}: gives billing: Fix the total.",
        placeholder: "[{scope}] ",
      },
      {
        path: "hooks.chain", label: "Your own git hooks",
        line: "The kit's git hooks replace yours. Name yours, such as .husky or lefthook, and its pre-commit and pre-push still run. Empty: none do.",
        placeholder: ".husky",
      },
    ],
  },
  {
    id: "github", name: "GitHub",
    line: "What GitHub checks and enforces, and which GitHub files the kit writes for you.",
    settings: [
      {
        path: "github.plan", label: "Your GitHub plan",
        line: "On some plans GitHub can block what breaks your branch rules, once you apply the rules the kit prints. Until then only git hooks do.",
        options: {
          free: { label: "Free", line: "GitHub can block it only on a public repository" },
          pro: { label: "Pro", line: "Also on private repositories of a personal account" },
          team: { label: "Team", line: "Also on private repositories of an organization" },
          enterprise: { label: "Enterprise", line: "The same as Team, for an enterprise" },
        },
      },
      {
        path: "github.public", label: "Whether the repository is public",
        line: "Tells the kit what it is now. This does not change who can see your code.",
        options: {
          true: { label: "Public", line: "GitHub can enforce your branch rules on any plan" },
          false: { label: "Private", line: "GitHub can enforce your branch rules only on a paid plan" },
        },
      },
      {
        path: "github.checkWorkflow", label: "Run the checks on GitHub",
        line: "Runs your project's checks on each pull request. On a private repository this uses your GitHub Actions minutes.",
        options: {
          true: { label: "Run on GitHub", line: "Each pull request shows whether the checks passed" },
          false: { label: "Do not add", line: "The kit adds no checks on GitHub; a file you wrote stays" },
        },
      },
      {
        path: "github.check.command", label: "Command the checks run on GitHub",
        line: "A clean GitHub machine runs this on every pull request, so it must first install what your project needs.",
        placeholder: "npm ci && npx --no wf check",
        needs: { field: "github.checkWorkflow", is: "true" },
        must: true,
      },
      {
        path: "github.prTemplate", label: "Use a pull request form",
        line: "Adds a form to each new pull request. While the checks run on GitHub, one that does not say what kind of work it is fails.",
        options: {
          true: { label: "Add the form", line: "It asks what changed and what still needs an answer" },
          false: { label: "Do not add", line: "The kit adds no form; one you wrote stays" },
        },
      },
      {
        path: "github.codeowners", label: "Ask for reviews automatically",
        line: "GitHub asks the people responsible for the changed files to review. On a private repository this needs a paid plan.",
        options: {
          true: { label: "Ask automatically", line: "Uses the roles and GitHub names of the people in this project" },
          false: { label: "Do not add", line: "You choose reviewers yourself, or keep your own file" },
        },
      },
      {
        path: "github.dependabot", label: "Get weekly dependency updates",
        line: "Dependabot opens pull requests when npm, Cargo, pip, or GitHub Actions packages have newer versions.",
        options: {
          true: { label: "Check every week", line: "Updates arrive as pull requests for you to review" },
          false: { label: "Do not add", line: "You update packages yourself, or keep your own file" },
        },
      },
    ],
  },
  {
    id: "asking", name: "Questions for you",
    line: "How a page of questions from the agent reaches you, and how you are told it is waiting.",
    settings: [
      {
        path: "ask.open", label: "Where question pages open",
        line: "What you pick here applies to everyone on the project. To choose only for yourself, leave it as it is, and ask the agent.",
        options: {
          auto: { label: "Automatic", line: "Opens in the app you are using, or else your browser" },
          pane: { label: "Claude desktop app", line: "Opens beside the chat; works only in that app" },
          orca: { label: "Orca", line: "Opens a tab in Orca; elsewhere you get the address" },
          system: { label: "My usual browser", line: "Always opens in your computer's default browser" },
          print: { label: "Do not open", line: "The agent gives you the address to open yourself" },
        },
      },
      {
        path: "ask.notify", label: "Notify me when the agent is waiting",
        line: "A desktop notification when the agent needs your answer. What you pick applies to everyone; for only yourself, ask the agent.",
        options: {
          true: { label: "Notify me", line: "You are told even when the page is out of sight" },
          false: { label: "Stay quiet", line: "You see it only on the page or in the chat" },
        },
      },
      {
        path: "ask.remind", label: "Minutes before a reminder",
        line: "How long to wait before a second notification if you have not answered. 0 means no reminder.",
        needs: { field: "ask.notify", is: "true" },
        unit: "minutes",
        min: 0,
      },
    ],
  },
];

/**
 * The words of settings that are not among a row's main ones, shown when they are new or the agent suggests one, each
 * as a row's setting with the `row` it is shown in. Every setting that arrived after v2.8.0 has its words, here or in
 * ROWS, so an upgrade never brings one a person cannot read; features/config/test/fresh.test.mjs holds that.
 */
export const MORE = [
  {
    row: "project", path: "ids.shared", label: "Reserve ID numbers on GitHub",
    line: "Stories, decisions, and faults found in review get ID numbers. Reserving one stops a teammate from using the same number.",
    options: {
      true: { label: "On", line: "Each number is reserved at once, by a small push to GitHub" },
      false: { label: "Off", line: "Nothing is pushed; two people can use one number and must fix it later" },
    },
  },
  {
    row: "project", path: "logs.proof", label: "Folder for proof of finished work",
    line: "One file for each finished chunk, a planned piece of work: how each requirement was checked, and by whom.",
  },
  {
    row: "board", path: "logs.feedback", label: "File for the client's feedback",
    line: "What clients asked for and what came of it, kept in git with your code. If that is public, so is this, unless it is under .cache/.",
  },
  {
    row: "board", path: "board.show.pullRequests", label: "Show pull requests to the client",
    line: "Lists each story's pull requests in a comment on the client's board.",
    options: {
      true: { label: "On", line: "The client sees every pull request of a story" },
      false: { label: "Off", line: "No list of them; a built story still links its last pull request" },
    },
  },
  {
    row: "board", path: "board.readFrom", label: "Teammates whose comments are all read",
    line: "Their emails, saved in the repository. Other teammates are read only when they answer or name the bot. Clients always are.",
    placeholder: "founder@client.com",
  },
  {
    row: "board", path: "board.clients", label: "Who your clients are",
    line: "Each client's people, whose comments are all read. It is saved in the repository, so monday.com IDs are more private than emails.",
  },
  {
    row: "review", path: "logs.ledgerKeep", label: "What happens to a fault once it is fixed",
    line: "Faults come from code reviews. This is what happens to the record of one after its fix is checked.",
    options: {
      drop: { label: "Delete the record", line: "Only its ID stays; the details may be lost for good" },
      archive: { label: "Move to a closed list", line: "It stays readable, with its details" },
    },
  },
  {
    row: "review", path: "logs.ledgerKeepFor", label: "How long fixed faults are kept",
    line: "For faults in the closed list, such as 90d or 12w. Older ones go when wf ledger prune is run. Empty keeps them for good.",
    placeholder: "90d",
  },
  {
    row: "e2e", path: "e2e.evals", label: "JavaScript the tester may run in your app",
    line: "In Claude Code, the testing agent can run only the scripts listed here. With no list, only its written instructions limit it.",
  },
  {
    row: "project", path: "check.steps", label: "Checks the agent runs on your code",
    line: "The commands that must pass before work is finished, in order, such as your tests. A slow one runs only in the full check, near the end.",
  },
  {
    row: "project", path: "tracks.check", label: "Quick check",
    line: "The command that must pass before a small change is finished.",
  },
  {
    row: "project", path: "tracks.fullCheck", label: "Full check",
    line: "The command that must pass before a planned piece of work is finished.",
  },
  {
    row: "project", path: "scopes", label: "Words a branch or commit may start with",
    line: "For work that belongs to no part of the product, such as docs or ci. The parts' own short names always work.",
  },
  {
    row: "project", path: "docs.synced", label: "Kit docs this project takes",
    line: "With no list, every one. An empty list takes none.",
  },
  {
    row: "project", path: "docs.notHeld", label: "Docs the writing rules leave alone",
    line: "Such as generated files and logs, which nobody writes by hand.",
  },
  {
    row: "project", path: "docs.notIndexed", label: "Docs that need no line in the docs index",
    line: "A doc check otherwise fails for one that the index does not list.",
  },
  {
    row: "project", path: "stories.files", label: "Files that hold your user stories",
    line: "A story is one thing a user can do. Only stories in these files count.",
  },
  {
    row: "project", path: "extensions", label: "Your own checks on the docs",
    line: "JavaScript files of yours that the doc check runs too.",
  },
  {
    row: "project", path: "lanes.contract.check", label: "Command that checks the API contract",
    line: "It must pass before work on any side of the API is finished.",
  },
  {
    row: "review", path: "review.scans.deps", label: "Scans of the packages you use",
    line: "Commands that look for known security faults, run when your dependencies change and in a full review.",
  },
  {
    row: "review", path: "review.scans.perf", label: "Scans for speed and size",
    line: "Commands that measure cost, such as how large your app's files are. Run when a review looks at speed.",
  },
  {
    row: "review", path: "review.languages", label: "Languages with their own review rules",
    line: "Each language with its files. Reviews then also look for mistakes special to it.",
  },
  {
    row: "review", path: "review.reads", label: "Other docs the reviewer may read",
    line: "The reviewing agent works without your chat. List docs it needs to judge the code.",
  },
  {
    row: "review", path: "review.webDomains", label: "Websites the reviewer may open",
    line: "In Claude Code, the reviewing agent can open only these. Empty means the kit's own short list.",
  },
  {
    row: "testdata", path: "testdata.reads", label: "Other docs the test designer may read",
    line: "The agent that designs test data never sees your code. List docs it needs, such as who your users are.",
  },
  {
    row: "testdata", path: "testdata.commands", label: "Commands of your test data tool",
    line: "How the kit asks your own tool which stories have test data, which are out of date, and where it is. None of them makes the data.",
  },
  {
    row: "design", path: "design.browser", label: "Browser that takes the pictures",
    line: "The path to Chrome or Chromium. Empty finds the one on your computer.",
  },
  {
    row: "screens", path: "screens.scenarios", label: "Command that lists your test situations",
    line: "Prints one name a line. A check uses it to find a screen whose situation does not exist, or a situation with no screen.",
  },
  {
    row: "screens", path: "screens.build", label: "Command run before screens are opened",
    line: "Runs once, such as to build the tool that makes test data.",
  },
  {
    row: "screens", path: "screens.runs.review.jobs", label: "Most apps open at once in a screen review",
    line: "More is faster and uses more memory. It is always one when they open on your screen.",
  },
  {
    row: "app", path: "app.web.servers", label: "Commands that start your web app",
    line: "The agent starts these, in order, before it opens the app, and stops them after.",
  },
  {
    row: "app", path: "app.hooks", label: "Script run before and after the app",
    line: "A JavaScript file of yours, such as one that starts a test service and stops it again.",
  },
  {
    row: "app", path: "app.try.command", label: "Command that opens the app for you",
    line: "Used when the agent opens the desktop app for you to try.",
  },
  {
    row: "app", path: "app.web.sandbox", label: "Keep the browser's own protection on",
    line: "Limits what a web page can do to your computer. Turn it off only where your system does not allow it.",
    options: {
      true: { label: "On", line: "Pages stay shut in, as in your own browser" },
      false: { label: "Off", line: "A harmful page could reach the rest of your computer" },
    },
  },
  {
    row: "app", path: "disk.leftovers", label: "Folders the disk check empties",
    line: "Test output that nothing uses again. Everything in these folders is deleted.",
  },
  {
    row: "release", path: "release.commands", label: "Commands of your release tool",
    line: "How the kit asks your own tool for the next version, and to set and check it. The kit alone can only suggest the next version.",
  },
  {
    row: "team", path: "teamServer.tokenEnv", label: "Where your team server's token is kept",
    line: "The name of the environment variable that holds it, never the token itself.",
  },
  {
    row: "board", path: "board.tokenEnv", label: "Where the monday.com token is kept",
    line: "The name of the environment variable that holds it, never the token itself.",
  },
  {
    row: "board", path: "board.workItems.plans", label: "Plans the client can follow on the board",
    line: "Each part's plan document. Its steps are shown to the client beside the stories.",
  },
  {
    row: "git", path: "branches.protected", label: "Branches nobody commits to directly",
    line: "Work reaches these only through a pull request. On a free plan with a private repository, only computers with the kit enforce it.",
  },
  {
    row: "git", path: "hooks.blindness", label: "Stop agents reading what they must not see",
    line: "Some agents must not see the code or your chat, so they judge with fresh eyes. This stops them if they try.",
    options: {
      true: { label: "On", line: "Claude Code stops an agent that tries; OpenCode cannot" },
      false: { label: "Off", line: "Only instructions limit what they read, run, and open on the web" },
    },
  },
  {
    row: "github", path: "github.adminBypass", label: "Let admins merge without a review",
    line: "For a team with one reviewer, who cannot approve their own work. It works once the branch rules are applied on GitHub.",
    options: {
      true: { label: "On", line: "An organization admin can merge past every rule, failed checks too" },
      false: { label: "Off", line: "The rules hold for everyone, admins too" },
    },
  },
  {
    row: "github", path: "github.check.setup", label: "Commands that prepare GitHub's machine",
    line: "Run before the checks, such as to install a language your project needs.",
  },
  {
    row: "asking", path: "ask.keep", label: "Days an answered page is kept",
    line: "Older pages and their answers are deleted, on your team server too, when old ones are cleared. One the agent waits on never is.",
  },
];
