// The shared ID counter: the last number each series was given, kept on origin in the ref refs/wf/ids, so branches made
// side by side never take the same one. The ref is no branch and no tag: a clone or a pull leaves it out, no pull
// request touches it, and rules on branches and tags do not cover it (tried on GitHub, 2026-12-22).
//
// To reserve, a run reads the counter, writes the next one on top as a commit holding ids.json, and pushes it on the
// condition that the ref has not moved (--force-with-lease). When another run got there first the push is refused, and
// this one reads again. Each commit holds a random word: two runs writing the same commit in the same second would
// otherwise push one and the same object, and git tells both that theirs is in.
//
// It never stops the work. With no origin, no network, no right to push, or a busy counter, the number is the next one
// past everything in sight (seen.mjs), with a line saying it is not reserved; `wf id --clashes` still checks it. It does
// stop when it cannot read what is in sight and the caller knows no number either: any ID it gave could be taken here.

import { randomBytes } from "node:crypto";

import { gitIn, numbersSeen } from "./seen.mjs";

/** The counter on origin, and the last one this clone read, for when origin cannot be reached. */
export const COUNTER = "refs/wf/ids";
const KNOWN = "refs/wf/known";
const FILE = "ids.json";

// No new try starts past this. Only a counter that moved is tried again, and a number not reserved is a clash waiting, so
// it is long: with three clones at once on GitHub, 10 seconds left one without (2026-12-22). Anything else stops at once.
const TRY_FOR = 60_000;
// A series is letters, digits, and dashes, or none for a chunk such as 37n; a number past this is no count of IDs.
const SERIES = /^[A-Z0-9-]{0,40}$/;
const MOST = 9_999_999;
// A number in a file past this is a slip, such as Q-9999999, not the last of a series.
const MOST_SEEN = 999_999;

/** An ID from its series and number, at least `width` digits: Q and 7 give Q-007. */
export const idOf = ({ series, width }, number) => `${series ? `${series}-` : ""}${String(number).padStart(series ? width : 1, "0")}`;

/** What reserving asks for: `count` IDs of a kind, from `next` or later, the caller's own next number, or null when it knows none. */
export const want = (kind, series, { count = 1, next = null } = {}) => ({ kind, series, count, next, width: ["decision", "question", "finding"].includes(kind) ? 3 : 2 });

/** Lists of IDs in words: Q-012, D-GM-034 to D-GM-036. */
const spans = (lists) => lists.map((list) => (list.length > 1 ? `${list[0]} to ${list.at(-1)}` : list[0])).join(", ");

const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Git's words with the sign-in cut from any address in them: a token can stand there as the user. */
const clean = (text) => text.replace(/\/\/[^/@\s]*@/g, "//");
const said = (res) => clean( String(res.stderr || res.stdout || res.error?.message || `exit ${res.status}`).trim().split("\n").filter((line) => !/^(To |Done$)/.test(line)).pop() ?? "");

/** The counter a commit holds, as a Map of series to last number, or an error when it is not one. */
function read(root, commit) {
  const counts = new Map();
  if (!commit) return counts;
  let held;
  try {
    held = JSON.parse(gitIn(root, ["show", `${commit}:${FILE}`]).stdout);
  } catch {
    held = null;
  }
  if (!held || typeof held !== "object" || Array.isArray(held)) throw new Error(`${COUNTER} on origin does not hold a counter; delete it with git push origin :${COUNTER}, and the next run starts it again`);
  for (const [series, last] of Object.entries(held)) {
    if (!SERIES.test(series) || !Number.isInteger(last) || last < 0 || last > MOST) throw new Error(`${COUNTER} on origin holds ${JSON.stringify(series)}: ${JSON.stringify(last)}, which is no count`);
    counts.set(series, last);
  }
  return counts;
}

const timedOut = (res) => res.error?.code === "ETIMEDOUT";

/** Origin's counter now, { commit, stale }: "" before the first one; with `branches`, origin's are fetched too, and `stale` says they could not be. */
function fetchCounter(root, branches) {
  // A name of its own, so two runs in one clone never write one ref.
  const mine = `refs/wf/read-${randomBytes(6).toString("hex")}`;
  const tracked = branches ? gitIn(root, ["config", "--get-all", "remote.origin.fetch"]).stdout.split("\n").filter(Boolean) : [];
  // As a pattern, a ref not there yet is no error.
  const fetch = (specs, timeout) => gitIn(root, ["fetch", "--quiet", "--no-tags", "--no-auto-maintenance", "--no-write-fetch-head", "--no-recurse-submodules", "origin", ...specs, `+${COUNTER}*:${mine}/ids*`], { timeout });
  let res = fetch(tracked, 15_000);
  let stale = false;
  if (res.status !== 0 && tracked.length) {
    // Another run in this clone holds a branch's lock, and fetches them itself; the counter alone needs none. Or origin
    // has more new than 15 seconds bring, which the counter coming at once tells from an origin that does not answer.
    const slow = timedOut(res);
    res = fetch([], slow ? 5_000 : 15_000);
    if (slow && res.status === 0) {
      const all = fetch(tracked, 90_000);
      if (all.status === 0) res = all;
      else stale = true;
    }
  }
  if (res.status !== 0) throw new Error(said(res));
  const commit = gitIn(root, ["rev-parse", "--verify", "--quiet", `${mine}/ids`]).stdout.trim();
  for (const ref of gitIn(root, ["for-each-ref", "--format=%(refname)", mine]).stdout.split("\n").filter(Boolean)) gitIn(root, ["update-ref", "-d", ref]);
  return { commit, stale };
}

/** Git's output, or an error that says what failed. */
function must(root, args, options) {
  const res = gitIn(root, args, options);
  if (res.status !== 0) throw new Error(`git ${args[0]} failed: ${said(res)}`);
  return res.stdout.trim();
}

/** A commit on top of `parent` that holds these counts, none that `read` would refuse, which would stop everyone. */
function commitOf(root, parent, counts, words) {
  for (const [series, last] of counts) if (!SERIES.test(series) || last > MOST) throw new Error(`${idOf({ series, width: 1 }, last)} is no ID the counter keeps`);
  const text = `${JSON.stringify(Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`;
  const blob = must(root, ["hash-object", "-w", "--stdin"], { input: text });
  const tree = must(root, ["mktree"], { input: `100644 blob ${blob}\t${FILE}\n` });
  // No one's name goes in: the counter says what was taken, not who by.
  const env = { GIT_AUTHOR_NAME: "wf", GIT_AUTHOR_EMAIL: "wf@localhost", GIT_COMMITTER_NAME: "wf", GIT_COMMITTER_EMAIL: "wf@localhost" };
  return must(root, ["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", `${words}\n\n${randomBytes(12).toString("hex")}`], { env });
}

/** Whether a push was refused because the counter moved, which another try mends, and nothing else is. */
export const moved = (out) => /^!\t.*\[rejected\]/m.test(out) || /\[remote rejected\].*(?:cannot lock ref|failed to update ref|already exists|incorrect old value)/m.test(out);

/** Push a counter on the condition that origin's is still `was`: "" once it is in, "moved", or an error with git's words. */
function push(root, commit, was) {
  // The project's pre-push hook runs its checks on a branch; a counter has nothing to check.
  const res = gitIn(root, ["push", "--porcelain", "--no-verify", "--no-follow-tags", "--no-signed", "--no-recurse-submodules", `--force-with-lease=${COUNTER}:${was}`, "origin", `${commit}:${COUNTER}`]);
  if (res.status === 0) return "";
  if (moved(res.stdout)) return "moved";
  throw new Error(clean(/^!\t.*?(\[.*)$/m.exec(res.stdout)?.[1] ?? said(res)));
}

/** An address without what may differ between two for one repository: how it is reached, who by, and a .git at its end. */
const place = (url) => url.trim().replace(/^[a-z+]+:\/\//i, "").replace(/^[^@/]*@/, "").replace(/^([^/:]+):(?!\d+\/)/, "$1/").replace(/(\.git)?\/*$/, "").toLowerCase();

/** Whether origin is pushed to where it is fetched from; a fork pushed to has a counter of its own, which no one shares. */
export const onePlace = (fetched, pushed) => place(fetched) === place(pushed);

/** Each want's first number, past the floor and the counts, which move on to the last one given. */
function give(wants, floor, counts) {
  return wants.map(({ series, count, next }) => {
    const first = Math.max((next ?? 1) - 1, floor.get(series) ?? 0, counts.get(series) ?? 0) + 1;
    counts.set(series, first + count - 1);
    return first;
  });
}

/**
 * Reserve numbers: { ids, reserved, note }, `ids` one list of IDs for each want (see `want`). `reserved` is false when
 * they are only the next in sight, and `note` then says why (it can hold a warning on reserved ones too), but for a project with no origin or with ids.shared off,
 * where there is nothing to say. Throws when nothing says which numbers are taken.
 */
export function reserve(root, config, wants, { tryFor = TRY_FOR } = {}) {
  const lists = (firsts) => wants.map((each, i) => Array.from({ length: each.count }, (_, n) => idOf(each, firsts[i] + n)));
  const highest = () => new Map([...numbersSeen(root, config, wants)].map(([series, numbers]) => [series, [...numbers].reduce((a, b) => (b <= MOST_SEEN && b > a ? b : a), 0)]));
  // The caller's own next numbers still hold when the branches cannot be read; with none, nothing does.
  let unread = null;
  const inSight = () => {
    try {
      // One that failed is not tried again: it may have used its whole time.
      if (unread) throw unread;
      return highest();
    } catch (err) {
      if (wants.some((each) => each.next === null)) throw new Error(`cannot tell which IDs are taken: ${err.message}`, { cause: err });
      return new Map();
    }
  };
  const origin = gitIn(root, ["remote", "get-url", "origin"]);
  if (origin.status !== 0 || config.ids?.shared !== true) return { ids: lists(give(wants, inSight(), new Map())), reserved: false, note: "" };
  const until = Date.now() + tryFor;
  let floor = null;
  let note = "";
  let why = "other branches kept taking numbers first";
  let counts = new Map();
  // What this clone last read, which holds when origin's counter is out of reach, or was deleted.
  let known;
  try {
    known = read(root, gitIn(root, ["rev-parse", "--verify", "--quiet", KNOWN]).stdout.trim());
  } catch {
    known = new Map();
  }
  const past = (seen) => new Map([...new Set([...seen.keys(), ...known.keys()])].map((series) => [series, Math.max(seen.get(series) ?? 0, known.get(series) ?? 0)]));
  try {
    if (!onePlace(origin.stdout, gitIn(root, ["remote", "get-url", "--push", "origin"]).stdout)) throw new Error("origin is pushed to another place than it is fetched from");
    for (let tries = 0; !tries || Date.now() < until; tries += 1) {
      const { commit: was, stale } = fetchCounter(root, tries === 0);
      if (stale) note = "Origin's branches took too long to fetch, so an ID someone took by hand since the last fetch is not seen. Run npx wf id --clashes before the pull request.";
      counts = read(root, was);
      // Read after the fetch, so a branch pushed since is in it; once, since the counter holds what is taken from here on.
      if (!floor) {
        try {
          floor = past(highest());
        } catch (err) {
          unread = err;
          // The counter still says what was reserved, so for a series it holds only one taken by hand is missed.
          if (!wants.every((each) => counts.has(each.series))) throw err;
          floor = past(new Map());
          note = `The branches could not be read (${err.message}), so an ID someone took by hand is not seen. Run npx wf id --clashes before the pull request.`;
        }
      }
      const next = new Map(counts);
      const firsts = give(wants, floor, next);
      const ids = lists(firsts);
      const commit = commitOf(root, was, next, spans(ids));
      if (push(root, commit, was) === "") {
        gitIn(root, ["update-ref", KNOWN, commit]);
        return { ids, reserved: true, note };
      }
      wait(Math.random() * Math.min(1500, 300 * 2 ** tries));
    }
  } catch (err) {
    why = err.message;
  }
  const ids = lists(give(wants, floor ?? past(inSight()), new Map(counts)));
  return { ids, reserved: false, note: `${spans(ids)} ${ids.flat().length === 1 ? "is" : "are"} not reserved (${why}), so another branch could take the same. Run npx wf id --clashes before the pull request.` };
}

/** reserve, with its note on stderr, so what a command prints stays the IDs: one list of IDs for each want. */
export function takeIds(root, config, wants) {
  const { ids, note } = reserve(root, config, wants);
  if (note) console.error(note);
  return ids;
}

/**
 * A way to take IDs one at a time that reserves them all at the first: `counts` gives the wants to expect, asked only
 * then. One not expected is reserved alone.
 */
export function idBatch(root, config, counts = () => []) {
  let ready = null;
  return (kind, series, next) => {
    if (!ready) {
      const wants = counts().map((each) => (each.series === series ? { ...each, next: Math.max(each.next, next) } : each));
      ready = new Map(wants.length ? takeIds(root, config, wants).map((ids, i) => [wants[i].series, ids]) : []);
    }
    const id = ready.get(series)?.shift();
    // One below what the caller holds, from a folder git cannot read, is taken there already.
    return id && Number(id.slice(id.lastIndexOf("-") + 1)) >= next ? id : takeIds(root, config, [want(kind, series, { next })])[0][0];
  };
}
