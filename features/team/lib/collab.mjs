// Working together on a team server's ask page: one shared answer per
// question, saved as it is made and pushed to every open page; who is on the
// page, where, and typing; threads under a question; who a question is
// assigned to; who has marked their part done; who sent it; and what
// happened. The design is docs/features/team-server.md, "Working together".
//
//   ask/<id>/working.json   { answers, by, at }   the shared answers before Send, by question
//   ask/<id>/collab.json    { threads, assign, done, sent, activity }
//
// Only the team server writes them, so a page's state is read once and kept
// in memory while it is used; a page no one has open goes from memory once
// more than COLLAB_LIMITS.pages are. Its files are written a second after a
// change, all of a second's changes at once. Each open page holds one event
// stream (Server-Sent Events); a save names the connection it came from,
// which is not told it back.
//
// Its state is in two parts, in collab/: pages.mjs, each page's kept state
// and its files; and streams.mjs, the open streams and who is where.

import { checkAnswers } from "../../ask/lib/life/answers.mjs";
import { RULES } from "../../ask/lib/rules.mjs";
import { samePeople } from "../../ask/lib/life/store.mjs";
import { collabPages } from "./collab/pages.mjs";
import { collabStreams } from "./collab/streams.mjs";

export const COLLAB_LIMITS = {
  thread: 2000, // characters in a line
  threads: 200, // lines under a question
  talk: 400_000, // characters in all of a page's lines
  activity: 200,
  conns: 50, // open streams on a page
  connsPerson: 5, // a person's open streams on a page
  connsPersonAll: 20, // a person's open streams in all
  pages: 100, // pages kept in memory with no stream open
  recheckMs: 10_000, // how often an open stream's session and page are checked again
  backlog: 1_000_000, // bytes a stream that does not read may hold before it is closed
};
const QID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The working and collab state of each page, its open streams, and who is where. `viewOf(key)` is a project's folder. */
export function openCollab(viewOf) {
  const live = collabStreams(COLLAB_LIMITS, (key, id) => kept.load(key, id));
  const kept = collabPages(viewOf, live.isOpen, COLLAB_LIMITS);
  const { load, save, happened, summarize } = kept;
  const { tell } = live;

  /**
   * Save answers to some questions, each a value or null to clear it: checked
   * with the rest, as a whole page's answers are, so a follow-up an answer no
   * longer asks goes. The last save wins. Tells the other open pages what
   * changed, and the person who assigned a question when someone else answers it.
   */
  function change(key, id, spec, kinds, who, updates, conn = "") {
    for (const question of Object.keys(updates)) if (!spec.questions.some((q) => q.id === question)) throw new Error(`${question} is not a question on this page`);
    const page = load(key, id, spec);
    const { working, collab } = page;
    const next = { ...working.answers };
    for (const [question, value] of Object.entries(updates)) {
      if (value == null) delete next[question];
      else next[question] = value;
    }
    const { answers, problems } = checkAnswers(spec, { id: spec.id, hash: spec.hash, answers: next }, kinds);
    if (problems) throw new Error(problems.join("; "));
    const at = new Date().toISOString();
    const now = answers.answers;
    const changes = {};
    for (const q of new Set([...Object.keys(working.answers), ...Object.keys(now)])) if (!same(working.answers[q], now[q])) changes[q] = now[q] ?? null;
    const by = {};
    const when = {};
    for (const q of Object.keys(now)) {
      const giver = q in updates ? who.name : working.by[q];
      const time = q in updates ? at : working.at[q];
      if (giver) by[q] = giver;
      if (time) when[q] = time;
    }
    page.working = { answers: now, by, at: when };
    save(key, id, "working");
    for (const question of Object.keys(updates)) happened(key, id, who.name, "answer", { question });
    save(key, id, "collab");
    const pick = (map) => Object.fromEntries(Object.keys(changes).filter((q) => map[q]).map((q) => [q, map[q]]));
    if (Object.keys(changes).length) tell(key, id, "working", { changes, by: pick(by), at: pick(when), changed: Object.keys(updates)[0], who: who.name }, conn);
    // Whoever assigned a question is told once when someone else answers it, not at each change after.
    for (const [question, value] of Object.entries(updates)) {
      const assigned = collab.assign[question];
      const first = working.answers[question] == null || working.by[question] !== who.name;
      if (assigned && value != null && assigned.by !== who.name && first) tell(key, id, "answered", { question, by: who.name, to: assigned.by });
    }
    return { at, changes, by: pick(by), when: pick(when) };
  }

  return {
    /** The page's shared answers and its collab state, for drawing it. */
    state(key, id, spec = null) {
      const { working, collab } = load(key, id, spec);
      return { working, collab };
    },

    /** Whom a page's questions are assigned to, and who sent it, for the inbox: from memory, or its file once. */
    brief: kept.brief,

    /**
     * The shared answers a page published again with other questions starts
     * from: those the new page still asks, kept to what it takes (the page's
     * own rule, carry in features/ask/lib/browser/state.js), each with who gave it and
     * when. Null when none is left, and when the page is now for other people
     * than it was: answers, notes, and names made for one audience are not
     * shown to another (SECURITY.md, a client sees only the pages for the client).
     * Each answer passes the check every save passes, alone and then together,
     * so the page never starts from answers a later save would be refused for.
     */
    carried(key, id, before, spec, kinds, replied = []) {
      if (!samePeople(before, spec)) return null;
      const { working } = load(key, id);
      const check = (answers) => checkAnswers(spec, { id: spec.id, hash: spec.hash, answers }, kinds);
      // A question left for later that was reworded since asks something else: it starts empty.
      const reworded = (q) => Boolean(spec.later?.questions && before?.later?.questions) && Object.hasOwn(spec.later.questions, q) && Object.hasOwn(before.later.questions, q) && before.later.questions[q].text !== spec.later.questions[q].text;
      const still = Object.fromEntries(Object.entries(working.answers ?? {}).filter(([q]) => !reworded(q)));
      const fits = Object.entries(RULES.carry(still, spec.questions, replied)).filter(([q, v]) => !check({ [q]: v }).problems);
      const answers = check(Object.fromEntries(fits)).answers?.answers ?? {};
      const of = (map) => Object.fromEntries(Object.keys(answers).filter((q) => map?.[q] != null).map((q) => [q, map[q]]));
      return Object.keys(answers).length ? { answers, by: of(working.by), at: of(working.at) } : null;
    },

    /**
     * Forget a page's state in memory, when it is published again with other
     * questions, and close its streams: each open page reloads, and starts
     * from what `carried` kept. Removed, the page says it is gone instead.
     */
    forget(key, id, { removed = false } = {}) {
      tell(key, id, removed ? "removed" : "replaced", {});
      live.closeAll(key, id);
      kept.forget(key, id);
    },

    /** Save one question's answer, or clear it with null. */
    answer: (key, id, spec, kinds, who, question, value, conn = "") => change(key, id, spec, kinds, who, { [question]: value }, conn),

    /**
     * Take a whole page's answers as one person's, as a Send carries them:
     * each that differs from the shared one is saved as theirs, all at once,
     * and a question they left empty keeps the shared answer. Gives the answers now.
     */
    adopt(key, id, spec, kinds, who, sent) {
      const { working } = load(key, id, spec);
      const updates = Object.fromEntries(Object.entries(sent ?? {}).filter(([q, v]) => !same(working.answers[q], v)));
      if (Object.keys(updates).length) change(key, id, spec, kinds, who, updates);
      return load(key, id).working;
    },

    /** A line under a question, from anyone who sees the page. */
    thread(key, id, spec, who, question, text) {
      if (!spec.questions.some((q) => q.id === question)) throw new Error(`${question} is not a question on this page`);
      const said = String(text ?? "").trim();
      if (!said || said.length > COLLAB_LIMITS.thread) throw new Error(`a line is 1 to ${COLLAB_LIMITS.thread} characters`);
      const { collab } = load(key, id, spec);
      const all = Object.values(collab.threads).flat().reduce((n, t) => n + t.text.length, 0);
      if (all + said.length > COLLAB_LIMITS.talk) throw new Error("this page's discussion is full; take it elsewhere");
      const entry = { by: who.name, text: said, at: new Date().toISOString() };
      collab.threads[question] = [...(collab.threads[question] ?? []), entry].slice(-COLLAB_LIMITS.threads);
      happened(key, id, who.name, "thread", { question });
      save(key, id, "collab");
      tell(key, id, "thread", { question, entry });
      return entry;
    },

    /** Assign a question to a person who sees the page, or no one with null; a team member's act. */
    assign(key, id, spec, who, question, name, people) {
      if (who.client) throw new Error("the team assigns questions");
      if (!QID.test(String(question)) || !spec.questions.some((q) => q.id === question)) throw new Error(`${question} is not a question on this page`);
      if (name != null && !people.some((p) => p.name === name)) throw new Error(`${name} cannot see this page`);
      const { collab } = load(key, id, spec);
      if (name == null) delete collab.assign[question];
      else collab.assign[question] = { name, by: who.name, at: new Date().toISOString() };
      happened(key, id, who.name, "assign", { question, ...(name ? { to: name } : {}) });
      save(key, id, "collab");
      summarize(key, id, collab);
      tell(key, id, "assign", { assign: collab.assign });
    },

    /** Mark a person's part done, or not. */
    done(key, id, who, done) {
      const { collab } = load(key, id);
      if (done) collab.done[who.name] = new Date().toISOString();
      else delete collab.done[who.name];
      happened(key, id, who.name, done ? "done" : "not done");
      save(key, id, "collab");
      tell(key, id, "done", { done: collab.done });
    },

    /** The page was sent to the agent: who sent it, and when. */
    sent(key, id, who) {
      const { collab } = load(key, id);
      collab.sent = { by: who.name, at: new Date().toISOString() };
      happened(key, id, who.name, "sent");
      save(key, id, "collab");
      summarize(key, id, collab);
      tell(key, id, "sent", { sent: collab.sent });
      return collab.sent;
    },

    open: live.open,
    presence: live.presence,
    people: live.people,
    flush: kept.flush,
  };
}
