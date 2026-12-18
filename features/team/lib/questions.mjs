// Open questions on a team server: a question left for later, for a role,
// is published as a page of its own for that role, so it is answered while
// its asker's branch is still open, not after it merges.
//
//   wf ask record <id>       (with teamServer) publishes each new open question, as page oq-<q-id>
//   wf question inbox        the asks on the team server waiting on you, open questions first
//   wf question pull         answers to this branch's published questions, noted under each in the log
//   wf question publish <Q-ID>   send an open question to the server again, as when record could not
//   wf question resolve <Q-ID>   (in docs) removes its page there, through closeQuestion
//
// The pages published are kept in .cache/view/team-questions.json, so pull
// asks only for them, and brings each answer in once.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { buildPage } from "../../ask/lib/page.mjs";
import { asker } from "../../ask/lib/view/hub.mjs";
import { LIMITS } from "../../ask/lib/advice.mjs";
import { readSpec } from "../../ask/lib/store.mjs";
import { loadConfig, projectRoot, readText } from "../../config/lib/config.mjs";
import { localToday } from "../../docs/lib/check.mjs";
import { writeWhole } from "../../../shared/files.mjs";
import { noteAnswer, questionNote, questionRows } from "../../docs/lib/logs/questions.mjs";
import { printable } from "../../../shared/words.mjs";
import { kindsFor } from "../../../shared/kinds.mjs";
import { VIEW_DIR } from "../../ask/lib/view/view.mjs";
import { call, pageAddress, pageState, publishPage, removePage, sayOrigin, teamFor } from "./client.mjs";
import { prFor, prsByBranch } from "./origin.mjs";

const keptFile = (view) => join(view, "team-questions.json");

/** Write what the team server holds of this clone's questions, making .cache/view on a clone that has published none. */
const keep = (view, text) => {
  mkdirSync(view, { recursive: true });
  writeWhole(keptFile(view), text);
};
const readKept = (view) => {
  try {
    return existsSync(keptFile(view)) ? JSON.parse(readFileSync(keptFile(view), "utf8")) : {};
  } catch {
    return {};
  }
};
const clip = (text, most) => {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > most ? `${s.slice(0, most - 1)}…` : s;
};
/** The page id of an open question: oq-q-031 for Q-031. */
export const questionPage = (qid) => `oq-${qid.toLowerCase()}`;

/** A page's state on the team server, or null when it is not there; a server that does not answer still throws. */
const stateOf = (team, id) => pageState(team, id).catch((err) => {
  if (err.status === 404) return null;
  throw err;
});

/**
 * Publish an open question to the team server as a page for its role: the
 * question, with the options it was asked with and the asker's note, and a
 * box for the answer. The page says the branch it came from, and its pull
 * request. A page already there as it is now is left alone, so its answers
 * stay and no one is told of it again. `there` is the page's state when the
 * caller has just read it; `memo` keeps who asks and the pull request across
 * the questions of one run. Gives { address, unchanged }.
 */
export async function publishQuestion({ root, view, config, kinds, team }, { qid, role, question, note, from, detail: given = null, there: known }, memo = {}) {
  const options = (question.options ?? []).map((o) => (o.why ? `${o.label} (${o.why})` : o.label)).join("; ");
  // The note and who asked come first, so a long list of options is what the clip cuts.
  const detail = given ?? clip([note ? `Note: ${note}` : "", from ? `From ${from}.` : "", options ? `Asked with: ${options}.` : ""].filter(Boolean).join(" "), LIMITS.detail);
  const raw = {
    id: questionPage(qid),
    title: clip(`${qid}: ${question.text}`, 100),
    intro: `An open question left for later, for the ${role}. Answer it here; it reaches whoever asked, before their work merges.`,
    for: [role],
    questions: [{ id: "answer", text: clip(question.text, LIMITS.text), type: "text", role, ...(detail ? { detail } : {}) }],
  };
  memo.asker ??= asker(root);
  const { spec } = buildPage(root, view, raw, kinds, {}, { asker: memo.asker, ctx: { config } });
  // One there with this hash already holds this page: publishing it again would only tell everyone of it again.
  const there = known !== undefined ? known : await stateOf(team, spec.id);
  const unchanged = there?.hash === spec.hash;
  if (!unchanged && memo.origin === undefined) memo.origin = await prFor(root, memo.asker.branch);
  const address = unchanged ? pageAddress(team, spec.id) : await publishPage(team, view, spec, { kinds, config, name: config.project?.name || team.project, root, origin: memo.origin });
  const kept = readKept(view);
  const had = kept[qid];
  // A changed page asks again, so its answer is brought in again; the same page keeps what was brought in.
  kept[qid] = { page: spec.id, role, at: unchanged && had?.at ? had.at : new Date().toISOString(), pulled: unchanged ? (had?.pulled ?? null) : null, hash: spec.hash };
  keep(view, `${JSON.stringify(kept, null, 2)}\n`);
  return { address, unchanged };
}

/**
 * What a person said to an open question's page, in words for the log: the
 * answer, with its note, or what they left it to. Someone else wrote it, so
 * it is one printable line.
 */
export function answerWords(value) {
  const note = String(value?.note ?? "").trim();
  const main =
    value?.decide === "agent" ? "left it to the agent"
    : value?.decide === "later" ? `left it for later again${value.for ? `, for ${value.for}` : ""}`
    : String(value?.text ?? value?.other ?? "").trim();
  return printable(main ? (note ? `${main} (note: ${note})` : main) : note).trim();
}

/**
 * Bring one published question's answer into the log, once. Gives { state,
 * value, brought }, with state null for a page no longer on the server, whose
 * entry goes, and `foreign` for a page published there again since, from
 * elsewhere, whose answer is not this question's.
 */
async function pullOne(team, root, config, view, kept, qid, log) {
  const entry = kept[qid];
  if (!entry) return { state: undefined, brought: false };
  const s = await stateOf(team, entry.page);
  if (!s) {
    delete kept[qid];
    keep(view, `${JSON.stringify(kept, null, 2)}\n`);
    log(`${qid}: its page is no longer on the team server.`);
    return { state: null, brought: false };
  }
  // An entry from before v2.3.0 kept no hash, so its page is taken as this question's, as then.
  if (entry.hash && s.hash !== entry.hash) {
    log(`${qid}: ${entry.page} on the team server was published again since, from elsewhere, so it is not this question's page now; its answer is left there.`);
    return { state: s, brought: false, foreign: true };
  }
  if (entry.pulled || (s.state !== "answered" && s.state !== "partial")) return { state: s, brought: false };
  const value = s.answers?.answers?.answer ?? {};
  const said = answerWords(value);
  if (!said) return { state: s, brought: false };
  const by = printable(s.answers?.by?.answer ?? "someone");
  noteAnswer(root, config, qid, `Answer (${by}, on the team server, ${localToday()}): ${said}`);
  entry.pulled = new Date().toISOString();
  // Kept at once, so a later question's failure never brings this answer in twice.
  keep(view, `${JSON.stringify(kept, null, 2)}\n`);
  const role = value.decide === "later" && value.for ? printable(value.for) : "";
  if (value.decide === "later") log(`${qid}: ${by} left it for later again${role ? `, for ${role}` : ""}. ${role ? `Change its Needs to ${role}, then` : "Then"} npx wf question publish ${qid} sends it again.`);
  else log(`${qid}: ${by} answered: “${clip(said, 300)}”. Make it a decision, then npx wf question resolve ${qid} "<D-ID>".`);
  return { state: s, value, brought: true };
}

/**
 * A resolved question's page leaves the team server, so it no longer waits
 * in anyone's inbox: only the page this clone published, by its hash, so a
 * page published there again since, such as another branch's question of
 * the same ID, stays; and only by the kit of whoever published it, or an
 * admin's. An answer there not yet brought in is said first. Nothing here
 * fails the resolve; what did not happen is said.
 */
export async function closeQuestion(root, config, qid, log = console.log) {
  const view = join(root, VIEW_DIR);
  const kept = readKept(view);
  const entry = kept[qid];
  if (!entry) return;
  const forget = () => {
    delete kept[qid];
    keep(view, `${JSON.stringify(kept, null, 2)}\n`);
  };
  // A kit before v2.3.0 kept no hash, so which page it published cannot be told.
  if (!entry.hash) {
    log(`${qid}: its page ${entry.page} was published by an older kit, which kept no hash of it, so it stays on the team server; an admin can archive it in the team's inbox.`);
    return;
  }
  try {
    const team = teamFor(config, process.env, root);
    if (!team) return;
    const s = await stateOf(team, entry.page);
    if (!s) {
      forget();
      log(`${qid}: its page was already gone from the team server.`);
      return;
    }
    if (s.hash !== entry.hash) {
      forget();
      log(`${qid}: ${entry.page} on the team server was published again since, from elsewhere, so it is not this question's page now; it stays there.`);
      return;
    }
    const said = entry.pulled ? "" : answerWords(s.answers?.answers?.answer);
    if (said) log(`${qid}: its page had an answer not yet brought in, from ${printable(s.answers?.by?.answer ?? "someone")}: “${clip(said, 300)}”.`);
    await removePage(team, entry.page, { hash: entry.hash, force: true });
    forget();
    log(`${qid}: its page left the team server, as the question is resolved.`);
  } catch (err) {
    log(`${qid}: its page stays on the team server: ${err.message}.`);
  }
}

/** `wf question inbox | pull`, on the project's team server; resolves to the exit code. */
export async function runTeamQuestion([sub, ...args], log = console.log) {
  const root = projectRoot();
  const config = loadConfig(root);
  const team = teamFor(config, process.env, root);
  if (!team) {
    log("This project names no team server; set teamServer.url in .workflow/config.json.");
    return 2;
  }
  const view = join(root, VIEW_DIR);
  if (sub === "inbox") {
    const all = (await call(team, "/__hub/inbox")).items ?? [];
    // Your own asks' pull requests, as gh has them now, so the team sees which work has merged: one gh call for all of them.
    const mine = all.filter((x) => x.mine && x.key === team.project && x.state !== "answered" && x.state !== "status").map((i) => readSpec(view, i.id)).filter((s) => s?.asker?.branch);
    if (mine.length) {
      const prs = await prsByBranch(root);
      await Promise.all(mine.filter((s) => prs.has(s.asker.branch)).map((s) => sayOrigin(team, root, s, prs.get(s.asker.branch))));
    }
    const items = all.filter((i) => i.forYou && i.state !== "answered" && i.state !== "status" && i.key === team.project);
    if (!items.length) log("Nothing on the team server waits on you.");
    // Open questions first, then the other asks for you.
    for (const i of [...items.filter((x) => x.id.startsWith("oq-")), ...items.filter((x) => !x.id.startsWith("oq-"))]) log(`${i.title}  ${team.server}${i.href}`);
    return 0;
  }
  if (sub === "pull") {
    const kept = readKept(view);
    const open = new Set(questionRows(existsSync(join(root, config.logs.openQuestions)) ? readText(join(root, config.logs.openQuestions)) : "").map((r) => r.id));
    let brought = 0;
    for (const qid of Object.keys(kept)) {
      if (!open.has(qid) || kept[qid].pulled) continue;
      const got = await pullOne(team, root, config, view, kept, qid, log);
      if (got.brought) brought++;
      if (got.state === null) log(`${qid}: npx wf question publish ${qid} sends it again.`);
    }
    if (!brought) log("No new answers to this branch's open questions on the team server.");
    return 0;
  }
  if (sub === "publish" && /^Q-\d+$/.test(String(args[0] ?? ""))) {
    const qid = args[0];
    const text = existsSync(join(root, config.logs.openQuestions)) ? readText(join(root, config.logs.openQuestions)) : "";
    const row = questionRows(text).find((r) => r.id === qid);
    if (!row) throw new Error(`${qid} is not in ${config.logs.openQuestions}`);
    // An answer already given there comes in first: a changed page starts without it.
    const kept = readKept(view);
    const got = await pullOne(team, root, config, view, kept, qid, log);
    // A page another branch's question of the same ID took is never published over.
    if (got.foreign) {
      log(`${qid}: not sent, so that page stays as it is.`);
      return 1;
    }
    // Passed on to another role: sent once the row says so, not again to the role that passed it on.
    if (got.brought && got.value?.decide === "later" && got.value.for && got.value.for !== row.needs) return 0;
    // What the page said with the question, the options it was asked with and the note, stays; the log's words and Needs are the new ones.
    const before = got.state === null ? null : readSpec(view, kept[qid]?.page ?? questionPage(qid));
    const detail = before?.questions?.[0]?.detail ?? null;
    if (!detail) log(`${qid}: no page of it was published from here, so it goes with the log's words and note.`);
    const there = got.state !== undefined && kept[qid]?.page === questionPage(qid) ? got.state : undefined;
    const { address, unchanged } = await publishQuestion({ root, view, config, kinds: kindsFor(config), team }, { qid, role: row.needs, question: { text: row.question, options: [] }, note: detail ? "" : questionNote(text, qid), from: row.from, detail, there });
    log(unchanged ? `${qid}: already on the team server as it is, for ${row.needs}, at ${address}` : `${qid}: on the team server for ${row.needs}, at ${address}`);
    return 0;
  }
  log("Usage: wf question inbox | pull | publish <Q-ID>   (with a team server)");
  return 2;
}
