// Where each setting stands on the settings page, which sets a project up too
// (wf config --ask, wf init --ask): twelve pages in four families, each with
// its groups, the words a person might search by, and why a setting may have no
// effect as the project is. The words of each setting are in presentation.mjs
// and morewords.mjs; features/config/test/settingsmap.test.mjs holds that every
// setting stands in one group, and none in two.

import { DEFAULTS } from "./defaults.mjs";

const FAMILIES = ["Your project", "Making and checking the work", "Sharing the work", "Housekeeping"];
const CHUNK = "A chunk is one planned piece of work. Some settings here use that word.";

/** The kinds of choice `decisions` gives to a role, each as a person would say it, with when it comes up. */
export const DECISIONS = {
  merge: ["Merging finished work", "Before finished work goes into your main branch."],
  release: ["Publishing a release", "Before a version is tagged or published."],
  scope: ["What is in and what is left out", "When a request is broad, and the answer changes the work."],
  plans: ["Which plan to follow", "When more than one plan would work."],
  "missing-information": ["Facts the project does not say", "When guessing would send the work the wrong way."],
  design: ["How it looks and behaves", "When nothing in the project settles it yet."],
  screens: ["Differences from a design", "When a built screen does not match its picture."],
  architecture: ["How the code is organized", "Before code gets a new home or a new boundary."],
  approach: ["How a problem is solved", "Before a method that is hard to change later."],
  library: ["Adding a package or a service", "Before the project depends on something new."],
  irreversible: ["What cannot be undone", "Before deleting data, or a large rewrite."],
  naming: ["Names people will see", "When the project has no name for it yet."],
  security: ["Security and sign-in", "Before a choice about who can get in, or what is protected."],
  "data-kept": ["What data is kept, and for how long", "Before storing something about people."],
  conflict: ["Requests that break a rule", "When a request goes against an earlier decision."],
  "test-data": ["Test data", "When the made-up data is ready to approve."],
  findings: ["Faults found in review", "Whether each is fixed, put off, or accepted."],
};

/**
 * The pages, in order. Each has the `row` of a feature that is the whole page, or a group its own, as `switch`; an `intro`;
 * `word`, one its settings use that a new reader would not know; `groups`, each `open` from the
 * start or folded, with the settings in it, by path; and `links` to settings people look for here that stand elsewhere.
 */
const PAGES = [
  { id: "project", family: FAMILIES[0], name: "Project and people",
    intro: "Say what you are building and who works on it. The agent uses this to ask the right person, and to start from the right advice.",
    groups: [
      { id: "main", title: "About the project", open: true, ids: "project kind ai.tools areas" },
      { id: "people", title: "People", open: true, ids: "people team" },
      { id: "decide", title: "Who decides what", line: "Which role the agent asks before it plans, designs, adds a package, merges, or releases.", table: "decisions", ids: "@decisions" },
      { id: "roles", title: "Roles and shared decisions", line: "The roles people can have, and decisions about the whole project.", ids: "roles decisions decisionTopics" },
      { id: "see", title: "What agents may see and open", line: "Keeps reviewers and testers independent: the docs, websites, scripts, and databases they can reach.", ids: "hooks.blindness review.webDomains testdata.reads e2e.reads e2e.evals app.databases" },
    ],
    links: ["design.base", "ask.notify", "board.clients"] },
  { id: "questions", family: FAMILIES[0], name: "Questions for you",
    intro: "When the agent needs a decision, it opens a page of questions. Choose where that page opens and how you hear about it. What you pick here applies to everyone on the project.",
    groups: [
      { id: "main", title: "How you are asked", open: true, ids: "ask.open ask.notify ask.remind" },
      { id: "server", title: "Answer from anywhere", open: true, switch: "team", ids: "teamServer.url teamServer.project teamServer.tokenEnv" },
      { id: "pages", title: "What question pages hold, and for how long", line: "Parts to leave out of a page, and the days an answered page is kept.", ids: "ask.off ask.keep" },
    ],
    links: ["team", "decisions.merge"] },
  { id: "checks", family: FAMILIES[1], name: "Planning and checks",
    intro: "Decide what has to pass before the agent may call its work finished, and which work needs a plan first.", word: CHUNK,
    groups: [
      { id: "main", title: "What must pass", open: true, line: "Two commands decide it: the quick check for a small change, and the full check for planned work. The third is a list of checks, which a command runs for you: npx wf check --all runs every one.", ids: "tracks.check tracks.fullCheck check.steps tracks.plan" },
      { id: "proof", title: "Proof that a requirement works", line: "What happens when nothing shows that a requirement works, or a test does not say what it tried.", ids: "testdata.chunkChecks testdata.chunkScope tracks.proof tracks.sentences" },
      { id: "evidence", title: "What the evidence page shows", line: "The page that shows a finished piece of work does what was promised: its parts in full, and its parts left out.", ids: "tracks.evidence.full tracks.evidence.leaveOut" },
      { id: "small", title: "What counts as a small change", line: "Files that may change without a plan, and files that never may.", ids: "tracks.quickPaths tracks.notQuick" },
      { id: "stories", title: "User stories and the plan of work", line: "The files that hold your stories, the plan's headings and words, and how often waste is reviewed.", ids: "stories.files buildOrder.groups buildOrder.stepWords efficiency.checkEvery" },
      { id: "split", title: "Work split between people", line: "For front end and back end built side by side: names, and the API they both build against.", ids: "lanes.names lanes.contract.file lanes.contract.check lanes.contract.mock lanes.contract.breaking" },
    ],
    links: ["github.check.command", "logs.proof", "review.gates.chunk"] },
  { id: "review", family: FAMILIES[1], name: "Code review", switch: "review",
    intro: "Another agent reads the code with fresh eyes and writes down each fault it finds. More and deeper reviews catch more, and use more of your AI plan.", word: CHUNK,
    groups: [
      { id: "main", title: "When a review happens", open: true, line: "And who sees the result.", ids: "review.gates.chunk review.gates.pr review.gates.commit review.prComment" },
      { id: "cost", title: "How thorough, and what it costs", line: "The AI model for everyday and deep reviews, reviews of speed, and a second check of each fault.", ids: "review.models.light.review review.models.deep.review review.performance review.verify review.models.light.verify review.models.deep.verify" },
      { id: "against", title: "What reviews check against", line: "Your languages and databases, what could be attacked, what must be fast, the rules, and other docs to read.", ids: "review.languages review.dataEngines review.threatModel review.hotPaths review.rubric review.performanceRubric review.dataRubric review.reads review.web" },
      { id: "scans", title: "Scans", line: "Commands a review runs for you: unsafe packages, leaked passwords, speed and size, structure.", ids: "review.scans.deps review.scans.every review.scans.perf review.scans.structure review.scans.full" },
      { id: "files", title: "Which files are reviewed", line: "Files that reviews skip, and files that they never skip.", ids: "review.diffExclude review.depFiles" },
      { id: "fixed", title: "What happens to faults afterwards", line: "Delete or keep a fault once it is fixed, for how long, and a page that lists them all.", ids: "logs.ledgerKeep logs.ledgerKeepFor logs.ledgerClosedPeriod review.summaryPage" },
    ],
    links: ["review.webDomains", "github.codeowners", "logs.ledgerReviews"] },
  { id: "screens", family: FAMILIES[1], name: "Screens and designs",
    intro: "See each screen before it is built, then have the built screen compared with the picture you approved.", word: CHUNK,
    groups: [
      { id: "draw", title: "Designs to approve first", open: true, switch: "design", ids: "design.source design.size" },
      { id: "built", title: "Checks of the built screens", open: true, switch: "screens", ids: "screens.scope screens.runs.review.show screens.runs.build.show" },
      { id: "drawmore", title: "How designs are checked and redrawn", line: "Window sizes to try, parts to skip, and how much a design may change and keep its picture.", ids: "design.check.sizes design.check.page design.check.skip design.check.narrowBelow design.samePicture.frames.hardMax design.samePicture.frames.softMax" },
      { id: "builtmore", title: "How built screens are checked", line: "Test situations, dark or narrow looks, the AI model that looks, and how many screens at once.", ids: "screens.scenarios screens.build screens.stress screens.narrow screens.readerModel screens.sample screens.runs.review.jobs screens.runs.build.jobs screens.reducedMotion" },
      { id: "marks", title: "Marks and notes on pictures", line: "Your own kinds of marks, and the font they are written in.", ids: "design.kinds design.font" },
    ],
    links: ["board.show.frames", "design.samePicture.built.hardMax", "design.frames"] },
  { id: "app", family: FAMILIES[1], name: "Testing the app",
    intro: "Tell the agent how to start your app, so that it can click through it and see its own work run.",
    groups: [
      { id: "start", title: "Start and open the app", open: true, switch: "app", ids: "app.kind app.name app.web.url app.web.servers" },
      { id: "user", title: "Try the app as a person would", open: true, switch: "e2e", ids: "e2e.testerModel e2e.journeysPerAgent" },
      { id: "browser", title: "The browser it opens in", line: "Window sizes, hidden or not, movement, and the browser's own protection.", ids: "app.web.headless app.web.size app.web.sizes app.web.reducedMotion app.web.sandbox app.web.debugPort" },
      { id: "machine", title: "Running it on your computer", line: "Your doc about testing, a script before and after, memory and time limits, and which browser.", ids: "app.doc app.hooks app.try.home app.runner app.memoryMax app.runtimeMaxSec app.instanceEnv design.browser" },
      { id: "desktop", title: "Desktop apps only", line: "Where the build is, the app's identifier, and the server for its pages.", ids: "app.binary app.bundleId app.build app.sources app.vite.cwd app.vite.command app.vite.url app.inspectorPort app.sizeEnv app.try.command" },
    ],
    links: ["e2e.reads", "app.databases", "testdata.commands"] },
  { id: "testdata", family: FAMILIES[1], name: "Test data", switch: "testdata",
    intro: "Made-up customers, orders, or notes let the agent try every story, unusual cases included, without touching real data.",
    groups: [
      { id: "main", title: "What test data covers", open: true, ids: "testdata.mustCover testdata.commands testdata.dir testdata.processDoc" },
      { id: "kinds", title: "Kinds of rules", line: "Kinds you add to the kit's own, and what happens when a rule does not say its type.", ids: "testdata.categories testdata.untagged" },
      { id: "cases", title: "How many unusual cases", line: "The most for a story, a requirement, a rule, and a group of screens, and where you allow more.", ids: "testdata.limits.fixtures.story testdata.limits.fixtures.line testdata.limits.fixtures.rule testdata.limits.fixtures.area testdata.limits.allow" },
      { id: "designer", title: "What the test designer may ask and suggest", line: "The most questions and suggestions in one run, and the share marked high-risk.", ids: "testdata.limits.questions testdata.limits.propose testdata.limits.highShare" },
      { id: "docs", title: "How long its docs may be", line: "When a test data doc is too long or too short, and docs that may stay long for now.", ids: "testdata.limits.lines testdata.limits.small testdata.limits.folder testdata.limits.areaKB testdata.limits.loose" },
    ],
    links: ["testdata.chunkChecks", "testdata.chunkScope", "testdata.reads"] },
  { id: "git", family: FAMILIES[2], name: "Git and GitHub",
    intro: "How finished work gets into your code: which branches are protected, what GitHub checks, and how things are named.",
    groups: [
      { id: "main", title: "Branches, checks, and pull requests", open: true, ids: "design.base branches.protected github.checkWorkflow github.check.command github.prTemplate github.codeowners github.dependabot" },
      { id: "names", title: "Names of branches and commits", line: "How a branch is named, how a commit message starts, and the words each may use.", ids: "commits.subject branches.pattern scopes branches.slugMax ids.shared" },
      { id: "repo", title: "Your repository and its rules", line: "Its name and GitHub plan, public or private, whether admins skip the rules, and your own git hooks.", ids: "github.repo github.plan github.public github.adminBypass hooks.chain" },
      { id: "runs", title: "How the checks run on GitHub", line: "Commands that prepare GitHub's machine, checks side by side, and a time limit.", ids: "github.check.setup github.check.groups github.check.timeout" },
      { id: "issues", title: "Issues and labels", line: "Forms for new issues, Discussions, and labels.", ids: "github.issueTemplates github.blankIssues github.discussions github.labels" },
    ],
    links: ["review.gates.pr", "review.prComment", "tracks.fullCheck"] },
  { id: "release", family: FAMILIES[2], name: "Releases", switch: "release",
    intro: "How a new version is prepared and made public. The agent asks you before it tags or publishes anything.",
    groups: [
      { id: "main", title: "How a release is made", open: true, ids: "release.prepare.stable release.prepare.preRelease release.notes release.commands" },
      { id: "files", title: "What GitHub runs for a release", line: "The workflow files that build, sign, and publish it.", ids: "release.workflows.build release.workflows.sign release.workflows.publish" },
      { id: "names", title: "Version names and docs", line: "How a tag starts, what marks a test version, and where changes are written.", ids: "release.doc release.changelog release.tagPrefix release.preRelease" },
    ],
    links: ["decisions.release"] },
  { id: "board", family: FAMILIES[2], name: "Client board", switch: "board",
    intro: "Share progress with a client without giving them your code. Choose the board, then choose what appears on it.",
    groups: [
      { id: "main", title: "The board, and what is on it", open: true, line: "Which board, and what the client sees on it.", ids: "board.boardId board.show.screenshots board.show.frames board.show.clientQuestions board.show.deliveryNotes board.proof" },
      { id: "more", title: "More about what the client sees", line: "Plans to follow, pull requests, which screens, and how checks are laid out.", ids: "board.workItems.plans board.show.pullRequests board.screenshots.rows board.proofLayout board.proofMarks board.frameMaxBytes design.samePicture.built.hardMax design.samePicture.built.softMax" },
      { id: "who", title: "People on the board", line: "Who your clients are, whose comments are read, who is told, and the agent's name.", ids: "board.clients board.readFrom board.workItems.people board.bot.name" },
      { id: "connect", title: "Connection to monday.com", line: "Where the access token is kept, and the branch that updates the board.", ids: "board.tokenEnv board.branch board.environment board.provider board.apiVersion" },
      { id: "columns", title: "Column names and IDs", table: "columns", line: "15 columns, each with its title and monday.com's own ID.", ids: "@columns",
        note: "A title is used when its column is made; to change one later, rename the column on monday.com. The two marked Needs a command are different: after changing one, run wf board setup --create, or the board stops being updated. Change an ID only if your board's is different." },
      { id: "words", title: "Status words", table: "words", line: "The words for how far a story or a piece of work is.", ids: "@words",
        note: "No two words for work may be alike. After changing a word, run wf board setup --create, or the board stops being updated." },
      { id: "heads", title: "Approval words and headings", line: "The words for the client's approval, and the headings for other work and removed stories.", ids: "board.reviewLabels board.reviewDone board.workItems.group board.retiredGroup" },
    ],
    links: ["logs.feedback", "github.public"] },
  { id: "docs", family: FAMILIES[3], name: "Docs",
    intro: "The agent reads and writes docs in your repository. These settings keep them short, listed, and up to date.",
    groups: [
      { id: "main", title: "Docs that are written and listed", open: true, ids: "docs.synced docs.words docs.notIndexed extensions" },
      { id: "length", title: "How long paragraphs and tables may be", line: "Word limits, which docs they hold for, and which docs are let off.", ids: "docs.blockWords docs.cellWords docs.bulletWords docs.held docs.notHeld docs.loose docs.looseCells docs.longDecisions" },
      { id: "dates", title: "Dates, old docs, and merging", line: "Docs about the past, docs checked for future dates, and logs that merge by themselves.", ids: "docs.history docs.written docs.union logs.looseQuestions" },
      { id: "size", title: "Size and cost of docs", line: "What the agent reads in every chat, and when a doc counts as large.", ids: "growth.always growth.prompts growth.docs growth.notDocs growth.largeDoc growth.largePrompt" },
    ],
    links: ["docs.index", "docs.workflow", "stories.files"] },
  { id: "files", family: FAMILIES[3], name: "Files and disk space",
    intro: "Most projects never change this page. It says where the agent keeps its records, and when old build files are deleted.",
    groups: [
      { id: "main", title: "Free space on your disk", open: true, line: "How much space to keep free on your computer, and what is always emptied.", ids: "disk.minimumGb disk.leftovers disk.report" },
      { id: "old", title: "Old build files", line: "Which build files are deleted, how old they must be, and when to leave them alone.", ids: "disk.stale.days disk.stale.units disk.stale.files disk.stale.dirs disk.incremental disk.incrementalBelowGb disk.recreate disk.busy" },
      { id: "plans", title: "Where plans, questions, and decisions are kept", line: "The plan of work, open and answered questions, decisions, and lessons learned.", ids: "buildOrder.file buildOrder.done logs.openQuestions logs.questionsResolved logs.decisions logs.decisionsClosed logs.troubleshooting logs.efficiencyLog logs.efficiency" },
      { id: "records", title: "Where records of checks and reviews are kept", line: "Proof of finished work, check output, review faults, test runs, and client feedback.", ids: "logs.proof check.logs logs.ledgerReviews logs.ledger logs.ledgerClosed logs.ledgerClosedDetails logs.e2eRuns logs.feedback" },
      { id: "pictures", title: "Where designs and docs are kept", line: "Designs, pictures of the app, the list of docs, and the kit's own docs.", ids: "design.doc design.frames design.review design.built design.shared design.screens docs.index docs.workflow" },
    ],
    links: ["testdata.dir", "release.changelog"] },
];


/** The two tables a setting of its own each would bury: the client board's columns, a title and an ID each, and its words. */
const COLUMNS = Object.keys(DEFAULTS.board.titles);
const WORDS = ["statuses", "workStatuses"].flatMap((group) => Object.keys(DEFAULTS.board[group]).map((key) => `board.${group}.${key}`));
/** The kinds of choice the kit has itself; a project's own are in `decisions`. */
const SETS = { "@columns": COLUMNS.flatMap((key) => [`board.titles.${key}`, `board.columns.${key}`]), "@words": WORDS, "@decisions": Object.keys(DECISIONS).map((key) => `decisions.${key}`) };
const split = (words) => words.split(" ");
const pathsOf = (ids) => SETS[ids] ?? split(ids);

/** Every group's settings, by path, in order. */
export const placed = () => PAGES.flatMap((page) => page.groups.flatMap((group) => pathsOf(group.ids).map((path) => ({ path, page: page.id, group: group.id }))));

const paths = (words, condition) => Object.fromEntries(split(words).map((path) => [path, condition]));
const BOARD_WORK = Object.keys(DEFAULTS.board.workStatuses).map((key) => `board.workStatuses.${key}`);
const WORK_COLUMNS = ["workId", "workStatus", "workWho", "workNote", "unblocks"].flatMap((key) => [`board.titles.${key}`, `board.columns.${key}`]);
/**
 * The settings that have no effect until another is as they need, which their help says too, each a condition or several:
 * { field, is }, { field, not }, or { field } for one that must be filled in. One whose words have `needs` is hidden instead.
 */
export const IDLE = {
  ...paths("review.models.light.verify review.models.deep.verify", { field: "review.verify", is: ["true"] }),
  "logs.ledgerKeepFor": { field: "logs.ledgerKeep", is: ["archive"] },
  ...paths("github.check.timeout github.check.groups", { field: "github.checkWorkflow", is: ["true"] }),
  ...paths("github.blankIssues github.discussions", { field: "github.issueTemplates", is: ["true"] }),
  ...paths("app.vite.cwd app.vite.command app.vite.url app.inspectorPort app.sizeEnv app.try.command", { field: "app.kind", is: ["tauri"] }),
  "app.sources": { field: "app.kind", is: ["tauri"] },
  ...paths("app.web.servers app.web.headless app.web.size app.web.sizes app.web.reducedMotion app.web.sandbox app.web.debugPort screens.reducedMotion", { field: "app.kind", is: ["web"] }),
  "app.memoryMax": { field: "app.runner", not: ["process"] },
  ...paths("design.shared design.check.sizes design.check.page design.check.skip design.check.narrowBelow design.samePicture.frames.hardMax design.samePicture.frames.softMax", { field: "design.source", is: ["html"] }),
  ...paths("design.built design.samePicture.built.hardMax design.samePicture.built.softMax board.screenshots.rows board.frameMaxBytes", { field: "board.boardId" }),
  ...Object.fromEntries(["board.workItems.group", "board.workItems.people", ...BOARD_WORK, ...WORK_COLUMNS].map((path) => [path, { field: "board.workItems.plans" }])),
  ...paths("teamServer.project teamServer.tokenEnv", { field: "teamServer.url" }),
  "disk.incrementalBelowGb": { field: "disk.minimumGb", is: [0] },
  "disk.report": { field: "disk.minimumGb", not: [0] },
  ...paths("board.proofLayout board.proofMarks", { field: "board.proof", not: ["off"] }),
  ...Object.fromEntries(["decisions", ...Object.keys(DECISIONS).map((key) => `decisions.${key}`)].map((path) => [path, { field: "team", is: ["team"] }])),
};

/**
 * The settings held to another one as the page stands. `agrees` is what the other must be for a value to hold, which the
 * config refuses otherwise; `then` what is set with a list of entries, or with `held` only offered; and `alone` the
 * other's value while one entry is asked for nothing.
 */
export const BESIDE = {
  team: { agrees: [{ is: ["solo"], field: "people", most: 1, say: "More than one person is listed, so this cannot be one person." }] },
  people: {
    alone: { field: "team", is: "solo" },
    then: [
      { field: "team", is: "team", over: 1, under: "solo", say: "With more than one person, each question goes to whoever has the role." },
      { field: "github.adminBypass", is: "true", over: 1, held: { column: "roles", word: "reviewer" }, say: "Only one person reviews, so nobody could approve that person's own pull requests." },
    ],
  },
  "github.check.groups": { agrees: [{ column: "key", field: "check.steps", of: "group", blank: "rest", say: "No check is in this group. Give a check this group, or take it out." }] },
};

/** What a feature does not work without, though the config loads, and why. */
export const WANTED = Object.fromEntries(["app.name", "app.binary", "app.bundleId", "app.web.url"].map((path) => [path, "An agent cannot start the app without it."]));

/** What a project should settle first, shown while its setting is empty, or holds no more than the docs check set-up starts it with. */
const FIRST = [
  { any: ["tracks.fullCheck"], title: "No check has to pass", why: "Planned work can be called finished without running your tests. Name the command that must pass first: npx wf check --all runs your whole list of checks." },
  { any: ["check.steps"], docsOnly: true, title: "Your tests are not among the checks", why: "The list of checks has only the one for docs. Add the command that runs your tests, so work that breaks them is not called finished." },
];

/** What people most often come to change, each as they would say it. */
const OFTEN = [
  ["Add a teammate", "people"], ["Say who approves a merge", "decisions.merge"], ["Have every pull request reviewed", "review.gates.pr"],
  ["Spend less on reviews", "review.models.light.review"], ["Change your main branch", "design.base"], ["Change how you are notified", "ask.notify"],
];

/** The one setting that says most of how a feature is set up now, for the overview. */
const NOW = { review: "review.gates.pr", testdata: "testdata.chunkChecks", design: "design.source", app: "app.kind", release: "release.notes", team: "teamServer.url", board: "board.proof" };

/** The AI models a setting can name, the cheapest first. */
export const MODELS = ["haiku", "sonnet", "opus"];

/** Words people type, and the settings they mean, the likeliest first. A feature is named by its switch. */
const FIND = [
  ["cheaper cheap price cost costs money expensive budget spend", "review.models.light.review review.models.deep.review review.performance review.gates.commit e2e.testerModel screens.readerModel"],
  ["everyday daily normal quick", "review.models.light.review"],
  ["model models ai llm claude opus sonnet haiku", "review.models.light.review review.models.deep.review e2e.testerModel ai.tools"],
  ["teammate teammates person people member members colleague user users invite developer", "people roles"],
  ["approve approves approver approval permission decide decides allowed", "decisions.merge decisions.release people github.codeowners"],
  ["lint linter test tests tested must pass build", "tracks.fullCheck tracks.check check.steps"],
  ["ci pipeline actions", "github.checkWorkflow github.check.command"],
  ["gb disk storage space full", "disk.minimumGb disk.incrementalBelowGb"],
  ["alert alerts notify notification notifications ping sound slack", "ask.notify ask.remind ask.open"],
  ["stop reminder reminders nag later", "ask.remind ask.notify"],
  ["evidence proof prove", "tracks.evidence.full tracks.evidence.leaveOut logs.proof testdata.chunkChecks tracks.proof"],
  ["commit message messages title", "commits.subject scopes"],
  ["url address port localhost", "app.web.url"],
  ["password secret token key access", "board.tokenEnv teamServer.tokenEnv"],
  ["website websites internet browse online", "review.webDomains review.web"],
  ["jira monday client customer", "features.board board.boardId board.clients"],
  ["main master trunk develop branch", "design.base branches.protected"],
  ["protect protected", "branches.protected"],
  ["dark theme", "screens.stress"],
  ["delete cleanup clean old", "logs.ledgerKeep logs.ledgerKeepFor disk.leftovers ask.keep disk.stale.days"],
  ["skip skipped ignore ignored exclude excluded left", "review.diffExclude"],
  ["privacy private public", "github.public"],
  ["update updates upgrade dependency dependencies packages package weekly", "github.dependabot review.scans.deps"],
  ["e2e end-to-end endtoend acceptance journeys click", "features.e2e e2e.testerModel"],
  ["bug bugs fault faults finding findings fixed", "logs.ledgerKeep features.review review.summaryPage"],
  ["slow fast speed performance", "review.performance review.hotPaths"],
  ["email github name handle", "people"],
  ["screenshot screenshots picture pictures", "features.screens board.show.screenshots"],
  ["deploy publish ship version", "features.release release.notes release.workflows.publish"],
].map(([words, ids]) => ({ words, ids: split(ids) }));

const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
/** A group's rows as a table, for settings that are one thing repeated: each row's words, and the settings in it, a column each. */
function tableOf(kind, wordsFor) {
  if (kind === "columns") return { heads: ["What the column holds", "Title on the board", "ID on monday.com"], rows: COLUMNS.map((key) => {
    const { label, line } = wordsFor(`board.titles.${key}`);
    return { label: capital(label.replace(/^Column title: /, "")), help: /wf board setup/.test(line) ? "Needs a command: see above." : "", ids: [`board.titles.${key}`, `board.columns.${key}`] };
  }) };
  if (kind === "words") return { heads: ["What it is for", "Word on the board"], rows: WORDS.map((path) => {
    const { label, line } = wordsFor(path);
    return { label: capital(label.replace(/^Word for /, "")), help: line.split(/ After changing/)[0], ids: [path] };
  }) };
  return { heads: ["When the agent asks", "Who it asks"], rows: Object.entries(DECISIONS).map(([key, [label, help]]) => ({ label, help, ids: [`decisions.${key}`] })) };
}

/**
 * The pages for these rows of settings, as an ask page takes them (features/ask/lib/topics.mjs): only the groups with
 * something in them, so a set-up, which asks little, has the same pages with less on each. `wordsFor` gives a setting's label and line.
 */
export function topicsFor(rows, wordsFor) {
  const here = new Set(rows.flatMap((row) => row.fields.map((field) => field.id)));
  const switched = new Set(rows.filter((row) => row.switch).map((row) => row.id));
  return PAGES.map(({ groups, switch: own, links, ...page }) => {
    const kept = groups.map(({ ids, table, switch: turns, ...group }) => {
      const fields = pathsOf(ids).filter((path) => here.has(path));
      const made = table && fields.length ? tableOf(table, wordsFor) : null;
      return { ...group, fields, ...(switched.has(turns) ? { switch: turns } : {}), ...(made ? { table: { ...made, rows: made.rows.filter((row) => row.ids.every((path) => here.has(path))) } } : {}) };
    }).filter((group) => group.fields.length || group.switch);
    return { ...page, groups: kept, links: (links ?? []).filter((path) => here.has(path)), ...(switched.has(own) ? { switch: own } : {}) };
  }).filter((page) => page.groups.length || page.switch);
}

/** What the page's start, its search, and its overview go by, for these rows of this config. */
export function guideFor(rows, config = DEFAULTS) {
  const here = new Set(rows.flatMap((row) => [...row.fields.map((field) => field.id), ...(row.switch ? [row.switch.id] : [])]));
  const held = (ids) => ids.filter((path) => here.has(path));
  const steps = Array.isArray(config.check?.steps) ? config.check.steps : [];
  const onlyDocs = steps.every((step) => /\bdoc:check\b/.test(step?.command ?? ""));
  return {
    first: FIRST.filter(({ any, docsOnly }) => held(any).length === any.length && (!docsOnly || onlyDocs)).map(({ docsOnly, ...each }) => ({ ...each, ...(docsOnly ? { upTo: steps.length } : {}) })),
    often: OFTEN.filter(([, path]) => here.has(path)).map(([text, id]) => ({ text, id })),
    now: Object.fromEntries(Object.entries(NOW).filter(([, path]) => here.has(path))),
    find: FIND.map(({ words, ids }) => ({ words, ids: held(ids) })).filter(({ ids }) => ids.length),
  };
}
