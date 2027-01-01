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
    id: "checks", name: "Checks",
    line: "What must pass before work is finished, and which changes need no planning.",
    settings: [],
  },
  {
    id: "docs", name: "Docs and logs",
    line: "Which docs the kit writes and checks, and where plans, questions, and decisions are kept.",
    settings: [],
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
        line: "What happens at the end of a chunk, one planned piece of work, if nothing shows a requirement works. Used once a part has test data docs.",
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
        line: "How each requirement was checked, as written down when each chunk is finished. Notes on what a test tried need Test data on.",
        options: {
          off: { label: "Do not show", line: "The client sees nothing about how work was checked" },
          summary: { label: "Show the result", line: "How and when each was checked, and the name of who tried it" },
          steps: { label: "Result and details", line: "Also what each test tried and what happened, and notes from trying it" },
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
