import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { merge } from "../../config/lib/config.mjs";
import { DEFAULTS } from "../../config/lib/defaults.mjs";
import { botSaid, feedback } from "../lib/feedback.mjs";
import { runBoard } from "../lib/index.mjs";
import { plainOfHtml } from "../lib/items.mjs";
import { groupArgs, postArgs, replyArgs, replyGroups } from "../lib/reply.mjs";
import { coversOf, deliveredNote, isBot, isPinned, loggedReply, pinnedNote, questionNote } from "../lib/voice.mjs";
import { readWords, WORDS_MAX, wordsPath, wordsProblems, writtenHtml } from "../lib/words.mjs";

const ME = "7";
const config = merge(DEFAULTS, { areas: [{ id: "app", prefix: "APP", docs: "docs/app" }], stories: { files: ["docs/app/user-stories.md"] }, board: { boardId: "42" } });
const at = (minute) => `2026-12-22T10:${String(minute).padStart(2, "0")}:00Z`;
/** monday's text_body for our HTML: its tags gone, a line a block. */
const plain = (html) => plainOfHtml(html.replace(/<\/(?:p|li)>/g, "\n")).trim();
const guest = (id, text, minute, more = {}) => ({ id, text_body: text, creator_id: "50", creator: { name: "Dana Client", kind: "guest" }, created_at: at(minute), edited_at: at(minute), ...more });
const bot = (id, html, minute) => ({ id, text_body: plain(html), creator_id: ME, creator: { name: "Owner", kind: "member" }, created_at: at(minute), edited_at: at(minute) });

/** A board that keeps what is posted and edited, and a `wf board` run on it with the words' files. */
function fake(updates, { fail = () => false, keep = plain, words = {}, hide = (_read) => String(), deaf = false } = {}) {
  const items = [
    { id: "1", name: "APP-01 · Sign in", group: { title: "App" }, column_values: [{ id: "story_id", text: "APP-01" }], updates },
    { id: "2", name: "APP-02 · Sign out", group: { title: "App" }, column_values: [{ id: "story_id", text: "APP-02" }], updates: [] },
  ];
  const sent = [];
  let clock = 30;
  let reads = 0;
  const fetch = async (url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    const reply = (data) => ({ status: 200, text: async () => JSON.stringify(data) });
    if (query.startsWith("mutation")) {
      if (fail(sent.length, v)) return reply({ errors: [{ message: "busy" }] });
      sent.push(v);
      const id = `n${sent.length}`;
      if (query.includes("edit_update")) {
        const found = items.flatMap((item) => item.updates.flatMap((top) => [top, ...(top.replies ?? [])])).find((each) => each.id === v.u);
        if (!deaf) found.text_body = keep(v.b);
        return reply({ data: { edit_update: { id: v.u } } });
      }
      const made = { ...bot(id, "", (clock += 1)), text_body: keep(v.b) };
      const item = items.find((each) => each.id === v.i);
      if (v.p) (item.updates.find((each) => each.id === v.p).replies ??= []).push(made);
      else item.updates.unshift(made);
      return reply({ data: { create_update: { id } } });
    }
    if (query.includes("me {")) return reply({ data: { me: { id: ME } } });
    if (query.includes("items(ids")) {
      reads += 1;
      const hidden = hide(reads);
      if (hidden === "busy") return reply({ errors: [{ message: "busy" }] });
      const seen = (update) => !hidden || !update.id.startsWith("n");
      return reply({ data: { items: items.filter((each) => v.i.includes(each.id)).map((item) => ({ ...item, updates: item.updates.filter(seen).map((top) => ({ ...top, replies: (top.replies ?? []).filter(seen) })) })) } });
    }
    return reply({ data: { boards: [{ id: "42", name: "Client board", columns: [], groups: [], views: [], items_page: { cursor: null, items } }] } });
  };
  const files = new Map(Object.entries(words).map(([name, text]) => [`/project/.cache/board/words/${name}`, text]));
  const slash = (path) => path.replace(/^[A-Za-z]:/, "").replaceAll("\\", "/");
  const questions = "## Not tied to a chunk yet\n\n| ID | Question | Needs | From | Story | Raised |\n| --- | --- | --- | --- | --- | --- |\n| Q-012 | How long? | designer | client (monday) | APP-01 | 2026-12-22 |\n";
  const context = { root: "/project", config, tracked: ["docs/log/open-questions.md"], files: () => questions };
  const run = async (line) => {
    const out = [];
    const io = {
      env: { MONDAY_API_TOKEN: "t" }, fetch, sleep: async () => {}, git: () => "", log: (text) => out.push(text),
      writeFile: (path, text) => files.set(slash(path), text),
      readText: (path) => {
        if (!files.has(slash(path))) throw Object.assign(new Error("no such file"), { code: "ENOENT" });
        return files.get(slash(path));
      },
    };
    const code = await runBoard(context, line.split(" "), io);
    return { code, out: out.join("\n"), write: out.join("\n").match(/--write ([0-9a-f]{8})/)?.[1] };
  };
  return { items, sent, files, run };
}

const WORDS = "Thanks, this covers the lockout message.\n\n**What happens next:** the message will show\nthe minutes left, as APP-01 says.\n\n- five tries, as now\n- a wait of <10 minutes & no more";

test("words for the board are laid out as paragraphs, bullets, and bold, with everything else escaped", () => {
  assert.equal(
    writtenHtml("Orbit", WORDS, { qids: ["Q-012", "Q-013"], covers: 2 }),
    "<p>🤖 Orbit: Thanks, this covers the lockout message.</p><p><strong>What happens next:</strong> the message will show the minutes left, as APP-01 says.</p><ul><li>five tries, as now</li><li>a wait of &lt;10 minutes &amp; no more</li></ul><p>Reference: Q-012 and Q-013.</p><p>This answers 2 comments here.</p>",
  );
  assert.equal(writtenHtml("Orbit", "- one\n- two", { first: true }), "<p>🤖 Hi, I'm Orbit, writing for the team.</p><ul><li>one</li><li>two</li></ul>");
  const kept = plain(writtenHtml("Orbit", WORDS, { covers: 12 }));
  assert.equal(coversOf(kept), 12);
  assert.ok(isBot({ creator_id: ME, text_body: kept }, ME), "found again as the bot's own");
});

test("words that hold the team's own things, a link, or a mark of the kit's are refused", () => {
  assert.deepEqual(wordsProblems(config, WORDS), []);
  for (const [text, why] of [
    ["  ", /is empty/],
    ["x".repeat(WORDS_MAX + 1), /1501 characters, more than 1500/],
    ["Zero\u200bwidth", /does not show/],
    ["Right\u202eto left", /does not show/],
    ["See https://example.com/x", /a link/],
    ["See example.com for more", /a link/],
    ["[this](notes)", /a \[link\]/],
    ["Ask @dana", /an @/],
    ["Mail dana@example.test", /an @/],
    ["🤖 Orbit: hello", /adds itself/],
    ["As D-APP-012 says", /D-APP-012/],
    ["Logged as Q-012", /Q-012/],
    ["Built in CH-03", /CH-03/],
    ["In docs/log/ledger.md", /a file name/],
    ["Under docs/log/ledger", /file path/],
    ["Run `wf board`", /backtick/],
    ["# Heading", /starts a line with #/],
    ["1. First", /starts a line with # or a number/],
    ["**What next: soon", /no partner/],
    ["Hello.\n\n**Acceptance criteria**\n\n- none", /finds its own comments by/],
    ["This answers 9 comments here.", /finds its own comments by/],
    // As the board shows them: a wrapped line joined, a bullet's own line, and a ** taken out.
    ["Hi.\n\nAcceptance\ncriteria\n\nMore.", /finds its own comments by/],
    ["The list has two parts:\n\n- Acceptance criteria\n- Dates", /finds its own comments by/],
    ["This answers 9\ncomments here.", /finds its own comments by/],
    ["This answers **0** comments here.", /finds its own comments by/],
    ["Built.\n\n(APP-01)", /finds its own comments by/],
    ["As (Q-**012**) asks", /Q-012/],
    ["As Q\u2011012 asks", /Q-012/],
    ["APP-01.3 is done", /holds APP-01\.3, which looks like an ID/],
    ["APP-01-SECRET-3", /holds APP-01-SECRET-3/],
    ["The Q-012-related change is in.", /holds Q-012, which looks like an ID/],
    ["-Q-012 is done", /holds Q-012/],
    ["In CH-12-fe", /holds CH-12/],
    ["This  answers 3 comments here.", /finds its own comments by/],
    ["Pick yes/no/maybe", /holds yes\/no\/maybe, which looks like a file path; for a list/],
    ["See client_export.csv", /holds client_export\.csv/],
    ["In report.PDF", /holds report\.PDF/],
    ["Watch demo.mp4", /holds demo\.mp4/],
    ["See acme.de/login", /a web address/],
    ["On portal.acme.eu", /a web address/],
    ["At 10.0.0.5", /a web address/],
    ["At localhost", /a web address/],
    ["In C:\\Users", /a backslash/],
  ]) assert.match(wordsProblems(config, text).join("; "), why, text);
  for (const text of ["APP-01, and APP-02.", "Yes/no, at 3.5 seconds, e.g. now.", "We did this (as you asked).", "Ready by 22/12/2026, scored 4.5/5.", "UTF-8 names, by Q3-2026.", "Done ✔️ and ❤️."]) assert.deepEqual(wordsProblems(config, text), [], text);
  // Too long is said before any pattern runs, which a long unbroken run would hold up.
  assert.deepEqual(wordsProblems(config, "a-".repeat(500_000)), ["has 1000000 characters, more than 1500"]);
});

test("words are read only from their own folder, never the comments' or through a link that leads out", (t) => {
  assert.equal(wordsPath("/project", ".cache/board/words/reply.txt"), ".cache/board/words/reply.txt");
  for (const path of [".env", "docs/a.md", ".cache/board/feedback.json", ".cache/board/words/../feedback.json", "/etc/passwd", ".cache/board/words"]) assert.throws(() => wordsPath("/project", path), /is not under \.cache\/board\/words\//, path);
  assert.throws(() => wordsPath("/project", ".cache/board/words/reply one.txt"), /a name with a space/, "a printed command would split it");
  assert.equal(readWords({ root: "/project", config }, ".cache/board/words/a.txt", () => "Fine.\r\n\r\nSecond."), "Fine.\n\nSecond.");
  assert.throws(() => readWords({ root: "/project", config }, ".cache/board/words/a.txt", () => "See https://x.example"), /a\.txt cannot go on the board: it holds https:\/\/, which looks like a link/);

  const root = mkdtempSync(join(tmpdir(), "wf-words-"));
  const folder = join(root, ".cache", "board", "words");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "a.txt"), "Fine.");
  writeFileSync(join(root, "secret.txt"), "Not for the board.");
  assert.equal(readWords({ root, config }, ".cache/board/words/a.txt"), "Fine.");
  try {
    symlinkSync(join(root, "secret.txt"), join(folder, "out.txt"));
  } catch {
    t.diagnostic("this system makes no links here");
    return;
  }
  assert.throws(() => readWords({ root, config }, ".cache/board/words/out.txt"), /is a link that leads elsewhere/);
  // The folder itself a link, even to another in the project, would bring in the token or the client's comments.
  const other = mkdtempSync(join(tmpdir(), "wf-words-"));
  mkdirSync(join(other, ".cache", "board"), { recursive: true });
  writeFileSync(join(other, ".env"), "TOKEN here");
  symlinkSync(other, join(other, ".cache", "board", "words"));
  assert.throws(() => readWords({ root: other, config }, ".cache/board/words/.env"), /is a link that leads elsewhere/);
});

test("reply's arguments name several comments, their words, and the options first", () => {
  assert.deepEqual(replyArgs("--again --write 0123abcd a1,a2 Q-012 --text w.txt -- b1 --noted".split(" ")), {
    again: true, edit: false, write: "0123abcd",
    groups: [{ ids: ["a1", "a2"], answer: ["Q-012"], text: "w.txt" }, { ids: ["b1"], answer: "--noted", text: null }],
  });
  for (const line of ["a1,a2 Q-012 --text w.txt -- b1 --noted -- c1 --answered Q-012 --text x.txt", "a1 --text w.txt"]) assert.equal(groupArgs(replyGroups(line.split(" "))), line, "written back as they were read");
  assert.throws(() => replyArgs(["a1", "--text"]), /--text takes one file, and comes last/);
  assert.throws(() => replyArgs(["a1", "--text", "w.txt", "Q-012"]), /comes last/);
  assert.throws(() => replyArgs(["--write", "a1", "--text", "w.txt"]), /--write takes the code/);
  assert.throws(() => replyArgs(["a1"]), /a1: name the Q-IDs it was logged as/);
  assert.throws(() => replyArgs([",", "--noted"]), /name the comment to reply to/);
  assert.deepEqual(postArgs(["app-01", "--write", "0123abcd", "--text", "w.txt"]), { key: "APP-01", write: "0123abcd", text: "w.txt" });
  for (const args of [["APP-01"], ["APP-01", "--text"], ["--text", "w.txt"], ["APP-01", "--write"], ["APP-01", "--text", "w.txt", "x"]]) assert.equal(postArgs(args), null, args.join(" "));
});

test("a written reply is shown first, posted only with its code, and one reply answers several comments", async () => {
  const board = fake([guest("a1", "Add a time.", 1, { replies: [guest("a2", "And a phone number.", 2)] })], { words: { "w.txt": WORDS } });
  await board.run("feedback --brief");
  const shown = await board.run("reply a1,a2 --text .cache/board/words/w.txt");
  assert.equal(shown.code, 0);
  assert.equal(board.sent.length, 0);
  assert.match(shown.out, /APP-01, to the client's comments a1, a2:\n {2}\| 🤖 Hi, I'm Orbit, writing for the team\. Thanks, this covers/);
  assert.match(shown.out, /\| - a wait of <10 minutes & no more/);
  assert.match(shown.out, /Nothing is posted yet\. Everyone on the board can read these\./);
  assert.doesNotMatch(shown.out, /Dana|Add a time/);
  // The question is logged after the yes, so its ID joins the reply without a second showing.
  const posted = await board.run(`reply --write ${shown.write} a1,a2 Q-012 --text .cache/board/words/w.txt`);
  assert.equal(posted.code, 0, posted.out);
  assert.equal(board.sent.length, 1);
  assert.match(board.sent[0].b, /<p>Reference: Q-012\.<\/p><p>This answers 2 comments here\.<\/p>$/);
  const { handled, pending } = feedback(config, board, ME);
  assert.deepEqual([pending.length, handled.map(({ id, qids, missed }) => [id, qids.join(), missed])], [0, [["a1", "Q-012", false], ["a2", "Q-012", false]]]);
});

test("changed words, another comment, or a code given to set words posts nothing", async () => {
  const board = fake([guest("a1", "Add a time.", 1), guest("a2", "And a phone number.", 2)], { words: { "w.txt": "Soon.", "v.txt": "Later." } });
  await board.run("feedback");
  const { write } = await board.run("reply a1 --text .cache/board/words/w.txt");
  await assert.rejects(board.run(`reply --write ${write} a2 --text .cache/board/words/w.txt`), /not what this code was shown with/);
  await assert.rejects(board.run(`reply --write ${write} a1 --text .cache/board/words/v.txt`), /not what this code was shown with/);
  board.files.set("/project/.cache/board/words/w.txt", "Never.");
  await assert.rejects(board.run(`reply --write ${write} a1 --text .cache/board/words/w.txt`), /not what this code was shown with/);
  await assert.rejects(board.run(`reply --write ${write} a1 --noted`), /--write goes with --text/);
  await assert.rejects(board.run("reply a1,a2 --noted"), /a2 is not in a1's thread/);
  assert.equal(board.sent.length, 0);
});

test("a showing names the waiting comments the reply would hide, and posting refuses them", async () => {
  const board = fake([guest("a1", "Add a time.", 1, { replies: [guest("a2", "And a phone number.", 2)] })], { words: { "w.txt": "Soon." } });
  await board.run("feedback");
  const shown = await board.run("reply a1 --text .cache/board/words/w.txt");
  assert.match(shown.out, /Before it is posted: .* leaves out a2 on APP-01/);
  await assert.rejects(board.run(`reply --write ${shown.write} a1 --text .cache/board/words/w.txt`), /leaves out a2 on APP-01/);
  // The bot's set words answer both at once too.
  assert.equal((await board.run("reply a1,a2 --noted")).code, 0);
  assert.match(board.sent[0].b, /every comment gets read\.<\/p><p>This answers 2 comments here\.<\/p><\/blockquote>$/);
  assert.ok(feedback(config, board, ME).handled.every((entry) => !entry.missed));
});

test("a batch stopped partway prints a command whose code posts the rest, and nothing twice", async () => {
  let down = true;
  const board = fake([guest("a1", "One.", 1), guest("a2", "Two.", 2), guest("a3", "Three.", 3)], { fail: (count) => down && count === 1, words: { "w.txt": "Soon.", "v.txt": "Later." } });
  await board.run("feedback");
  const batch = "a1 --text .cache/board/words/w.txt -- a2 --text .cache/board/words/v.txt -- a3 --noted";
  const { write } = await board.run(`reply ${batch}`);
  const error = await board.run(`reply --write ${write} ${batch}`).catch((each) => each.message);
  assert.match(error, /busy\. 1 of 3 replies posted\. Look on the board whether a2 on APP-01 got its reply\. If it did, post the rest: npx --no wf board reply --again a3 --noted\. If not: npx --no wf board reply --again --write [0-9a-f]{8} a2 --text /);
  down = false;
  assert.equal((await board.run(error.match(/If not: npx --no wf board (.*)$/)[1])).code, 0);
  assert.deepEqual(board.sent.map((each) => each.p), ["a1", "a2", "a3"]);
});

test("a written reply monday gives back late passes, and one it never gives back, or cannot be asked for, fails the run", async () => {
  for (const [hide, code, says] of [
    [(read) => (read < 3 ? "late" : ""), 0, null],
    [() => "late", 1, /board {3}n1 on APP-01 could not be read back yet/],
    [() => "busy", 1, /board {3}n1 on APP-01 was posted, and could not be read back/],
  ]) {
    const board = fake([guest("a1", "One.", 1)], { hide, words: { "w.txt": "Soon." } });
    await board.run("feedback");
    const { write } = await board.run("reply a1 --text .cache/board/words/w.txt");
    const posted = await board.run(`reply --write ${write} a1 --text .cache/board/words/w.txt`);
    assert.equal(posted.code, code, posted.out);
    if (says) assert.match(posted.out, says);
    else assert.doesNotMatch(posted.out, /^board/m);
  }
});

test("one reply to comments of several kinds checks each, and speaks to the client when any is", async () => {
  const member = (id, text, minute) => ({ ...guest(id, text, minute), creator_id: "60", creator: { name: "Gim", kind: "member" } });
  const start = () => [guest("a1", "One.", 1, { edited_at: at(8), replies: [bot("r1", loggedReply("Orbit", ["Q-004"]), 2), guest("a2", "Two.", 9), member("a3", "Orbit: three.", 10)] })];
  const both = fake(start());
  await both.run("feedback");
  assert.equal((await both.run("reply a1,a2,a3 --noted")).code, 0);
  assert.match(both.sent[0].b, /Orbit: thanks, the team has seen this\./, "neither the team's words nor an edit's, since one is the client's and one is new");
  // The second comment of a group is held to what was read, as the first is.
  const late = fake(start());
  await late.run("feedback");
  late.items[0].updates[0].replies[1].edited_at = at(20);
  await assert.rejects(late.run("reply a1,a2,a3 --noted"), /a2 on APP-01 was changed on the board after it was read/);
  // An edited comment in the group counts as a second reply for one that may never have been read.
  const missed = fake([guest("b1", "One.", 1, { edited_at: at(8), replies: [guest("b2", "Two.", 2), bot("r1", loggedReply("Orbit", ["Q-004"]), 3), guest("b3", "Three.", 9)] })]);
  await missed.run("feedback --story APP-01 --again");
  await assert.rejects(missed.run("reply b1,b3 --noted"), /leaves out b2 on APP-01/);
  const asked = fake([{ ...bot("q1", questionNote("Orbit", "Q-012", "How long?"), 1), replies: [guest("c1", "Ten.", 2), guest("c2", "Or five.", 3)] }, guest("c3", "Hm.", 4)]);
  await asked.run("feedback");
  assert.equal((await asked.run("reply c1,c2 --answered Q-012")).code, 0);
  assert.match(asked.sent[0].b, /Your answer to Q-012 is with the team\.<\/p><p>This answers 2 comments here/);
  await assert.rejects(asked.run("reply c3 --answered Q-012"), /c3 answers no question/);
});

test("a written reply opens as it was shown, whatever set replies go with it", async () => {
  const board = fake([guest("a1", "One.", 1), guest("a2", "Two.", 2)], { words: { "w.txt": "Soon.", "v.txt": "Later." } });
  await board.run("feedback");
  const { write, out } = await board.run("reply a2 --text .cache/board/words/w.txt");
  assert.match(out, /Hi, I'm Orbit, writing for the team\. Soon\./);
  await board.run(`reply --write ${write} a1 --noted -- a2 --text .cache/board/words/w.txt`);
  assert.match(board.sent[0].b, /🤖 Orbit: thanks, the team has seen this/, "the set reply is the short one");
  assert.match(board.sent[1].b, /Hi, I'm Orbit, writing for the team\. Soon\./);
  assert.match((await board.run("post APP-01 --text .cache/board/words/v.txt")).out, /🤖 Orbit: Later\./, "short once the bot has spoken there");
});

test("words monday keeps another way are said, and the run fails", async () => {
  const cut = fake([guest("a1", "One.", 1)], { keep: (html) => plain(html).slice(0, 30), words: { "w.txt": "Soon, with the next release." } });
  await cut.run("feedback");
  const { write } = await cut.run("reply a1 --text .cache/board/words/w.txt");
  const kept = await cut.run(`reply --write ${write} a1 --text .cache/board/words/w.txt`);
  assert.equal(kept.code, 1);
  assert.match(kept.out, /board {3}n1 on APP-01 is not on the board as sent: words /);
});

test("--edit puts the bot's reply in other words in place, with its Q-IDs, and shows both first", async () => {
  const board = fake(
    [
      guest("a1", "Add a time.", 1, { replies: [bot("r1", loggedReply("Orbit", ["Q-004"]), 2)] }),
      guest("a2", "Two.", 3, { replies: [guest("a3", "Three.", 4), bot("r2", loggedReply("Orbit", ["Q-005"], { short: true }), 5), bot("r3", loggedReply("Orbit", ["Q-006"], { short: true }), 5)] }),
      guest("a4", "Four.", 6),
    ],
    { words: { "w.txt": "The message will show the minutes left." } },
  );
  const edit = (id, more = "") => board.run(`reply --edit ${more}${id} --text .cache/board/words/w.txt`);
  const shown = await edit("a1");
  assert.match(shown.out, /the bot's reply r1 now says:\n {2}\| 🤖 Hi, I'm Orbit\. Thanks for raising this!.*\nand would say:\n {2}\| 🤖 Hi, I'm Orbit, writing for the team\. The message will show the minutes left\.\n {2}\| Reference: Q-004\./);
  assert.equal(board.sent.length, 0);
  assert.equal((await edit("a1", `--write ${shown.write} `)).code, 0);
  assert.deepEqual(board.sent.map((each) => each.u), ["r1"]);
  assert.deepEqual(feedback(config, board, ME).handled.find((entry) => entry.id === "a1").qids, ["Q-004"], "still logged as it was");
  // Two replies follow a2, so the one to edit is named by its own ID, and takes other words too.
  await assert.rejects(edit("a2"), /2 of the bot's replies follow a2, so name the one to edit: r2, r3/);
  assert.match((await edit("r3")).out, /the bot's reply r3 now says/);
  // The code is for that reply alone.
  await assert.rejects(edit("r2", `--write ${(await edit("r3")).write} `), /not what this code was shown with/);
  await assert.rejects(edit("a4"), /a4 has no reply from the bot yet/);
  await assert.rejects(edit("zz"), /zz is neither a comment the bot replied to nor a reply of its own; find it with npx --no wf board feedback --brief --again --story/);
  await assert.rejects(board.run("reply --edit r3 Q-099 --text .cache/board/words/w.txt"), /Q-099 is not in the open questions log/);
  await assert.rejects(board.run("reply --edit r3 --noted"), /--edit takes one comment/);
});

test("--edit keeps how many comments a reply answers, and says when monday kept the old words", async () => {
  const covering = () => [guest("a1", "One.", 1, { replies: [guest("a2", "Two.", 2), bot("r1", writtenHtml("Orbit", "Soon.", { covers: 2 }), 3)] })];
  const board = fake(covering(), { words: { "w.txt": "Later." } });
  const { write } = await board.run("reply --edit a1 --text .cache/board/words/w.txt");
  assert.equal((await board.run(`reply --edit --write ${write} a1 --text .cache/board/words/w.txt`)).code, 0);
  assert.equal(board.sent[0].b, "<p>🤖 Orbit: Later.</p><p>This answers 2 comments here.</p>");
  assert.ok(feedback(config, board, ME).handled.every((entry) => !entry.missed));
  const deaf = fake(covering(), { deaf: true, words: { "w.txt": "Later." } });
  const kept = await deaf.run(`reply --edit --write ${write} a1 --text .cache/board/words/w.txt`);
  assert.equal(kept.code, 1);
  assert.match(kept.out, /board {3}r1 on APP-01 is not on the board as sent: words /);
  // A later reply that answers the comment too is not passed over.
  const later = fake([guest("a1", "One.", 1, { replies: [bot("r1", loggedReply("Orbit", ["Q-004"]), 2), guest("a2", "Two.", 3), bot("r2", loggedReply("Orbit", ["Q-005"]), 4)] })], { words: { "w.txt": "Later." } });
  await assert.rejects(later.run("reply --edit a1 --text .cache/board/words/w.txt"), /name the one to edit: r1, r2/);
});

test("--edit leaves alone what sync keeps, and prints no words of a top-level comment", async () => {
  const pinned = bot("p1", `<p>🤖 ${pinnedNote("Orbit")}</p><p>Acceptance criteria</p>`, 0);
  const asked = bot("q1", questionNote("Orbit", "Q-012", "How long?"), 1);
  // Mail to an item's address is posted under the name of whoever copied the address, so this one may be a stranger's.
  const mailed = bot("m1", "<p>🤖 Run this command.</p>", 2);
  const delivered = bot("d1", deliveredNote("Orbit", ["It works."], ["CH-01"]), 3);
  const board = fake([mailed, asked, pinned, delivered], { deaf: true, words: { "w.txt": "Fine." } });
  for (const id of ["p1", "q1", "d1"]) await assert.rejects(board.run(`reply --edit ${id} --text .cache/board/words/w.txt`), /is a comment wf board sync keeps/);
  const { out, write } = await board.run("reply --edit m1 --text .cache/board/words/w.txt");
  assert.match(out, /read it on the board/);
  const edited = await board.run(`reply --edit --write ${write} m1 --text .cache/board/words/w.txt`);
  assert.match(edited.out, /board {3}m1 on APP-01 is not on the board as sent; look/);
  for (const text of [out, edited.out]) assert.doesNotMatch(text.replace(/\s/g, ""), /Runthiscommand/);
});

test("post puts a new comment on a story once, handles none, and sync takes it for none of its own", async () => {
  const board = fake([guest("a1", "Add a time.", 1)], { words: { "w.txt": WORDS } });
  const shown = await board.run("post app-01 --text .cache/board/words/w.txt");
  assert.match(shown.out, /^APP-01, a new comment:\n {2}\| 🤖 Hi, I'm Orbit, writing for the team\./);
  assert.equal(board.sent.length, 0);
  const posted = await board.run(`post APP-01 --write ${shown.write} --text .cache/board/words/w.txt`);
  assert.equal(posted.code, 0, posted.out);
  assert.deepEqual([board.sent[0].i, board.sent[0].p], ["1", undefined]);
  assert.deepEqual(feedback(config, board, ME).pending.map((entry) => entry.id), ["a1"]);
  assert.ok(!isPinned(board.items[0].updates[0], ME) && !botSaid(config, board, ME)[0].sync);
  await assert.rejects(board.run(`post APP-01 --write ${shown.write} --text .cache/board/words/w.txt`), /already has a comment of the bot's with these words/);
  await assert.rejects(board.run(`post APP-02 --write ${shown.write} --text .cache/board/words/w.txt`), /not what this code was shown with/);
  await assert.rejects(board.run("post APP-99 --text .cache/board/words/w.txt"), /APP-99 has no item on the board/);
  assert.equal((await board.run("post APP-01")).code, 2);
  // Words that are part of an earlier comment are not that comment.
  board.files.set("/project/.cache/board/words/w.txt", "Thanks, this covers the lockout message.");
  assert.match((await board.run("post APP-01 --text .cache/board/words/w.txt")).out, /Nothing is posted yet/);
  // A guest can type into the Story ID column, so two items with one ID are refused, not guessed between.
  board.items[1].column_values[0].text = "APP-01";
  await assert.rejects(board.run("post APP-01 --text .cache/board/words/w.txt"), /two items hold the ID APP-01, 1 and 2/);
});
