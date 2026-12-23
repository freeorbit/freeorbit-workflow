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
        line: "Shown as the title of AGENTS.md, the instructions every agent reads first.",
        placeholder: "Acme Notes",
      },
      {
        path: "team", label: "Who makes the decisions",
        line: "Decides who the agent asks, and whether a merge waits for another person's answer.",
        options: {
          solo: { label: "One person", line: "Every question goes to you; no merge waits on anyone else" },
          team: { label: "Several people", line: "Questions go by role, and unanswered ones hold up a merge" },
        },
      },
      {
        path: "kind", label: "What kind of project it is",
        line: "Says where the rules the agent tests come from. Only App has built-in steps so far; the rest are guidance.",
        options: {
          app: { label: "App", line: "Rules come from what users should be able to do" },
          "domain-product": { label: "Expert-led product", line: "Rules also come from an expert and source documents" },
          "data-pipeline": { label: "Data pipeline", line: "Rules come from the data going in and the results coming out" },
          integration: { label: "Integration", line: "Rules come from the other system's API and its limits" },
          catalog: { label: "Catalog", line: "Rules come from public sources, checked by a reviewer" },
        },
      },
      {
        path: "ai.tools", label: "Which agent tools the team uses",
        line: "Adds the files each tool needs to the repository. If you drop OpenCode, delete its files yourself.",
        options: {
          claude: { label: "Claude Code", line: "Uses the kit's plugin, so no skills are copied in" },
          opencode: { label: "OpenCode", line: "Adds agent and command files, kept up to date by the kit" },
          codex: { label: "Codex", line: "Adds a short file for each of the kit's skills" },
        },
        must: true,
      },
    ],
  },
  {
    id: "review", name: "Code review",
    line: "Reviews code for security, structure, and speed, and tracks faults until each is settled.",
    settings: [
      {
        path: "review.gates.chunk", label: "Review needed to finish a chunk",
        line: "A chunk is one planned piece of work. It cannot be closed until its code review meets this.",
        options: {
          choose: { label: "Ask each time", line: "You choose a review or put it off each time" },
          light: { label: "At least a light one", line: "Any review will do, but it cannot be put off" },
          deep: { label: "A deep one", line: "Only a review that reads changed files whole will do" },
        },
      },
      {
        path: "review.gates.pr", label: "Review needed on each pull request",
        line: "A check on GitHub fails until the latest code is reviewed. A code push after the review needs another.",
        options: {
          off: { label: "Not needed", line: "Pull requests are not checked for a review" },
          light: { label: "At least a light one", line: "Any review of the latest code passes" },
          deep: { label: "A deep one", line: "Only a review that reads changed files whole passes" },
        },
      },
      {
        path: "review.gates.commit", label: "Review after each code commit",
        line: "The agent reviews each code commit it makes. This costs a model run every time, and hand-made commits skip it.",
        options: {
          off: { label: "Not needed", line: "Code is reviewed at the end of the chunk instead" },
          light: { label: "A light one", line: "Starts from the changes, and opens other code as needed" },
          deep: { label: "A deep one", line: "Reads each changed file whole, so it costs more" },
        },
      },
      {
        path: "review.prComment", label: "Post the review on the pull request",
        line: "Shows what the review found, fixed, and left open, for people reading the pull request on GitHub.",
        options: {
          true: { label: "Post a comment", line: "One comment, updated on each push; none on forks" },
          false: { label: "Do not post", line: "Findings stay in the project's review files" },
        },
      },
      {
        path: "review.dataEngines", label: "Databases with their own review rules",
        line: "Reviews also check tables and migrations against the kit's rules for each database you pick.",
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
    line: "Makes up test data from your user stories, and checks that what they promise is proven.",
    settings: [
      {
        path: "testdata.chunkChecks", label: "When a requirement has no proof",
        line: "What happens at the end of a chunk, one planned piece of work, when nothing shows a requirement is met.",
        options: {
          fail: { label: "Hold the chunk open", line: "The chunk stays open until each gap has proof" },
          warn: { label: "Warn only", line: "You are told about the gaps, and the chunk closes" },
          off: { label: "Do not check", line: "Nobody is told about the gaps, and the chunk closes" },
        },
      },
      {
        path: "testdata.chunkScope", label: "Which requirements need proof",
        line: "High-risk ones are tagged in the stories, such as for money or privacy. Safety rules always need proof.",
        options: {
          high: { label: "High-risk ones", line: "The rest are only counted, so a gap there does not hold work" },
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
        line: "Decides whether an agent draws the designs in the repository or you export them from a design tool.",
        options: {
          html: { label: "Drawn as HTML", line: "Agents write the pages, and the kit makes the pictures" },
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
        line: "A JavaScript file that lists the screens a change affects. A screen review cannot start without it.",
        placeholder: "scripts/screen-scope.mjs",
      },
      {
        path: "screens.runs.review.show", label: "Where apps open during a screen review",
        line: "For the review at the end of a chunk, one planned piece of work. It can cover many screens.",
        options: {
          auto: { label: "Automatic", line: "No window for a web app, virtual displays for a desktop app" },
          screen: { label: "On your screen", line: "One app at a time, in view, so you can watch" },
          virtual: { label: "On virtual displays", line: "Off your screen; needs KDE's KWin, else it uses your screen" },
          headless: { label: "No window", line: "Off your screen, several at once; web apps only" },
        },
      },
      {
        path: "screens.runs.build.show", label: "Where apps open while building",
        line: "For checks of a few chosen screens while work is still under way. Pick your screen if you like to watch.",
        options: {
          auto: { label: "Automatic", line: "No window for a web app, virtual displays for a desktop app" },
          screen: { label: "On your screen", line: "One app at a time, in view, so you can watch" },
          virtual: { label: "On virtual displays", line: "Off your screen; needs KDE's KWin, else it uses your screen" },
          headless: { label: "No window", line: "Off your screen, several at once; web apps only" },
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
        line: "Decides how an agent starts and controls the app, and which testing instructions it gets.",
        options: {
          tauri: { label: "Tauri desktop app", line: "Runs your debug build in a window; Linux only for now" },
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
        line: "The page an agent opens. List the servers behind it in the config file, or start them yourself first.",
        needs: { field: "app.kind", is: "web" },
        placeholder: "http://localhost:3000",
      },
      {
        path: "app.binary", label: "Where the debug build is",
        line: "The program an agent starts, as a path from the project's root. A desktop app cannot start without it.",
        needs: { field: "app.kind", is: "tauri" },
        placeholder: "src-tauri/target/debug/acme-notes",
      },
      {
        path: "app.bundleId", label: "The desktop app's identifier",
        line: "Finds the app's data folder. Copy the identifier from your Tauri config; the app cannot start without it.",
        needs: { field: "app.kind", is: "tauri" },
        placeholder: "com.example.acme-notes",
      },
      {
        path: "app.build", label: "Command that builds the desktop app",
        line: "Runs before each screen check, so pictures never show an old build. Left empty, you build it yourself.",
        needs: { field: "app.kind", is: "tauri" },
        placeholder: "cargo build -p acme-notes",
      },
    ],
  },
  {
    id: "e2e", name: "End-to-end tests",
    line: "An agent uses your app as a person would and reports where it breaks your user stories.",
    settings: [
      {
        path: "e2e.testerModel", label: "Model the tester runs on",
        line: "A stronger model may notice more, and costs more on each run. Only Claude Code uses this.",
        placeholder: "opus",
      },
      {
        path: "e2e.reads", label: "Extra docs the tester may read",
        line: "The tester never sees code. List docs with your app's commands, service stand-ins, and special test steps.",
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
        line: "Whether you review the version and notes in a pull request before the release is tagged.",
        options: {
          true: { label: "Pull request first", line: "You review the version and notes before the tag" },
          false: { label: "Tag straight from main", line: "Fewer steps; version numbers in your files are not updated" },
        },
      },
      {
        path: "release.prepare.preRelease", label: "How a pre-release is prepared",
        line: "The same choice for test versions, such as 1.2.0-rc.1.",
        options: {
          true: { label: "Pull request first", line: "You review the version and notes before the tag" },
          false: { label: "Tag straight from main", line: "Fewer steps; version numbers in your files are not updated" },
        },
      },
      {
        path: "release.notes", label: "Where release notes are published",
        line: "Where people read what changed. A release tagged straight from main always puts its notes on GitHub.",
        options: {
          changelog: { label: "Changelog file", line: "Notes are reviewed before the tag and kept with the code" },
          github: { label: "GitHub Release", line: "Notes are published on GitHub after the tag, once you agree" },
        },
      },
      {
        path: "release.workflows.build", label: "Workflow that builds a release",
        line: "The GitHub workflow your tag starts, which the agent then watches. Leave empty if a tag builds nothing.",
        placeholder: "build.yml",
      },
      {
        path: "release.workflows.publish", label: "Workflow that publishes the release",
        line: "Run last, once you agree, to make the release public. Leave empty if you publish another way.",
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
        line: "Question pages go here for others to answer. Each person needs a token. Empty keeps pages on your computer.",
        placeholder: "https://asks.example.com",
      },
      {
        path: "teamServer.project", label: "This project's name on the server",
        line: "Keeps its pages apart from other projects'. No page can be sent without it. Use a-z, 0-9, and hyphens.",
        needs: { field: "teamServer.url" },
        must: true,
        placeholder: "acme-notes",
      },
    ],
  },
  {
    id: "board", name: "Client board",
    line: "Shows your client how the work is going on a monday.com board, and reads their comments.",
    settings: [
      {
        path: "board.boardId", label: "Which monday.com board to use",
        line: "The number in the board's web address. Nothing is sent without it and a monday.com access token.",
        placeholder: "1234567890",
      },
      {
        path: "board.show.deliveryNotes", label: "Tell the client when something is built",
        line: "Posts a short note on a story, one thing a user can do, when it is built, and asks the client to review it.",
        options: {
          true: { label: "Post a note", line: "The client is told what is new and asked to look" },
          false: { label: "Do not post", line: "The status changes, but nobody is told in words" },
        },
        needs: { field: "board.boardId" },
      },
      {
        path: "board.show.clientQuestions", label: "Ask the client questions on the board",
        line: "Posts each open question only the client can answer on the story it is about.",
        options: {
          true: { label: "Ask on the board", line: "The client can reply there, and the agent reads it" },
          false: { label: "Do not ask there", line: "You put these questions to the client yourself" },
        },
        needs: { field: "board.boardId" },
      },
      {
        path: "board.show.frames", label: "Show the client the designs",
        line: "Puts the design pictures for each story beside it on the board.",
        options: {
          true: { label: "Show designs", line: "The client sees what is planned before it is built" },
          false: { label: "Do not send designs", line: "No design pictures are sent; any already there stay" },
        },
        needs: { field: "board.boardId" },
      },
      {
        path: "board.show.screenshots", label: "Show the client the finished screens",
        line: "Puts pictures of the real app on a story once it is built, never while it is half done.",
        options: {
          true: { label: "Show screens", line: "The client sees the result without opening the app" },
          false: { label: "Do not send screens", line: "No app pictures are sent; any already there stay" },
        },
        needs: { field: "board.boardId" },
      },
      {
        path: "board.proof", label: "Show the client how work was checked",
        line: "Lists how each requirement in a story was checked. It needs the records the test data feature writes.",
        options: {
          off: { label: "Do not show", line: "The client sees nothing about how work was checked" },
          summary: { label: "Show the result", line: "Such as checked by a test, tried by a person, or not checked" },
          steps: { label: "Result and details", line: "Also names each test, and shows notes from trying it" },
        },
        needs: { field: "board.boardId" },
      },
    ],
  },
  {
    id: "git", name: "Git",
    line: "How branches and commits are named, and which of your own git hooks keep running.",
    settings: [
      {
        path: "branches.pattern", label: "How branches must be named",
        line: "A push is refused if the name does not match this regular expression. Empty means names like app/fix-login.",
        placeholder: "(?<user>[a-z]+)/(?<slug>[a-z0-9-]+)",
      },
      {
        path: "commits.subject", label: "How commit titles start",
        line: "Commit and pull request titles start this way. Keep {scope}, which becomes the part of the project changed.",
        placeholder: "[{scope}] ",
      },
      {
        path: "hooks.chain", label: "Your existing git hooks",
        line: "Runs your pre-commit and pre-push hooks after the kit's. Other hooks, or all of them if empty, stop running.",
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
        line: "Tells the kit whether GitHub can enforce the branch rules, or only the git hooks on each computer can.",
        options: {
          free: { label: "Free", line: "GitHub enforces rules only on a public repository" },
          pro: { label: "Pro", line: "Also on private repositories in a personal account" },
          team: { label: "Team", line: "Also on private repositories in an organization" },
          enterprise: { label: "Enterprise", line: "The same as Team, for an enterprise" },
        },
      },
      {
        path: "github.public", label: "Whether the repository is public",
        line: "Tells the kit what it is now; it does not change who can see the code.",
        options: {
          true: { label: "Public", line: "GitHub can enforce the branch rules on any plan" },
          false: { label: "Private", line: "GitHub can enforce the branch rules only on a paid plan" },
        },
      },
      {
        path: "github.checkWorkflow", label: "Run the checks on GitHub",
        line: "Runs your project's checks on each pull request, using GitHub Actions.",
        options: {
          true: { label: "Run on GitHub", line: "Every pull request shows whether the checks passed" },
          false: { label: "Do not add", line: "The kit adds no checks on GitHub; a file you wrote stays" },
        },
      },
      {
        path: "github.check.command", label: "Command the checks run on GitHub",
        line: "Runs on every pull request. It must work on a fresh computer with nothing installed.",
        needs: { field: "github.checkWorkflow", is: "true" },
        must: true,
        placeholder: "npm ci && npx --no wf check",
      },
      {
        path: "github.prTemplate", label: "Use a pull request template",
        line: "Starts each pull request with a form. With checks on GitHub, one that does not name its piece of work fails.",
        options: {
          true: { label: "Add the template", line: "It asks what changed and which answers are still needed" },
          false: { label: "Do not add", line: "The kit adds no template; one you wrote stays" },
        },
      },
      {
        path: "github.codeowners", label: "Ask for reviews automatically",
        line: "GitHub asks the people responsible for the changed files to review, and can hold a merge until one approves.",
        options: {
          true: { label: "Ask automatically", line: "Goes by the role and GitHub name listed for each person" },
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
        line: "Leave this alone to let each person choose. Setting it here overrides everyone's own choice.",
        options: {
          auto: { label: "Choose for me", line: "Opens in the app you are using, or else your browser" },
          pane: { label: "Claude desktop app", line: "Opens beside the chat; works only in that app" },
          orca: { label: "Orca", line: "Opens a tab in Orca; elsewhere you get the address" },
          system: { label: "My usual browser", line: "Always opens in your computer's default browser" },
          print: { label: "Do not open", line: "The agent gives you the address to open yourself" },
        },
      },
      {
        path: "ask.notify", label: "Notify me when the agent is waiting",
        line: "Shows a desktop notification when the agent stops for your answers. Set here, it applies to everyone.",
        options: {
          true: { label: "Notify me", line: "You are told even when the page is out of sight" },
          false: { label: "Stay quiet", line: "You see it only on the page or in the chat" },
        },
      },
      {
        path: "ask.remind", label: "When to remind me",
        line: "How long until one more notification, if you have not answered. 0 means no reminder.",
        needs: { field: "ask.notify", is: "true" },
        unit: "minutes",
        min: 0,
      },
    ],
  },
];
