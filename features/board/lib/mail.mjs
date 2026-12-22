// An email file taken apart: who it says it is from, when, its subject, and
// its text, the thread under it too. Which words are the writer's own is the
// reader's to judge: every mail program marks a thread its own way, in its
// own language, and a rule that cut one lost words of the client's. It is outside
// text of any shape, so its size, headers, depth, and parts are bounded and
// each pass over it is linear, and nothing in it is run, fetched, or written
// down (SEC-PARSE). An attachment is only counted. A From line proves
// nothing: anyone can write one.

/** The largest file read, and how deep and how many its parts may be. */
export const MAIL_BYTES = 10 * 1024 * 1024;
const DEPTH = 8;
const PARTS = 200;
/** The most characters of one header, and of the text looked through; past either the rest is left out, and the text says so. */
const HEADER_MAX = 2000;
const TEXT_MAX = 200_000;
const NAME_MAX = 100;

/** Bytes as text in the charset a mail names, or as Windows-1252, which every byte has a letter in, when it names one unknown. */
function decoded(bytes, charset) {
  try {
    return new TextDecoder(charset || "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const quotedPrintable = (text) => Buffer.from(text.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))), "latin1");

/** A header as text: its encoded words, =?utf-8?B?…?= and =?utf-8?Q?…?=, and plain UTF-8, which a mail program may leave as it is. */
const headerText = (value) =>
  (/[\x80-\xff]/.test(value) ? decoded(Buffer.from(value, "latin1"), "utf-8") : value)
    .replace(/(\?=)\s+(?==\?)/g, "$1")
    .replace(/=\?([\w-]{1,40})(?:\*[\w-]{0,40})?\?([BbQq])\?([^?\s]*)\?=/g, (_, charset, how, text) => decoded(/b/i.test(how) ? Buffer.from(text, "base64") : quotedPrintable(text.replaceAll("_", " ")), charset));

/** One part's headers, by name in lower case, the first of each, cut at HEADER_MAX, and its body, both as Latin-1, a character a byte. */
function split(raw) {
  const headers = new Map();
  // A part may have none, and then starts with the blank line that would end them.
  const none = raw.match(/^\r?\n/);
  if (none) return { headers, body: raw.slice(none[0].length) };
  const end = raw.match(/\r?\n\r?\n/);
  const head = end ? raw.slice(0, end.index) : raw;
  let name = null;
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line)) {
      if (name && headers.get(name).length < HEADER_MAX) headers.set(name, `${headers.get(name)} ${line.trim()}`.slice(0, HEADER_MAX));
      continue;
    }
    const at = line.indexOf(":");
    const next = at > 0 && at < 100 ? line.slice(0, at).trim().toLowerCase() : "";
    // A header given twice: the first counts, and the second's folded lines are not added to it.
    name = next && !headers.has(next) ? next : null;
    // One cut short keeps its whole length, so what reads it can tell.
    if (name) headers.set(name, line.length - at - 1 > HEADER_MAX ? line.slice(at + 1, at + 1 + HEADER_MAX) : line.slice(at + 1).trim());
  }
  return { headers, body: end ? raw.slice(end.index + end[0].length) : "" };
}

/** A header's parameter, its first piece when a long one is split, as filename*0 is, or "". */
const param = (value, name) => value.match(new RegExp(`;\\s*${name}(?:\\*\\d+)?\\*?\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i"))?.slice(1).find((each) => each !== undefined) ?? "";

/** An address of plain letters, and no other. */
const ADDRESS = /^[^\s<>,;:"()@]{1,64}@[^\s<>,;:"()@]{1,255}$/;

/**
 * A From header's { name, address }, read before its words are decoded.
 * Anyone may write an address inside a name, so quoted strings and comments
 * are set aside, and only the one address in angle brackets counts, or with
 * none the header's one word that is an address. Anything less plain, a
 * header cut short too, gives no address, and `several` says there were more.
 */
function sender(value) {
  let bare = "";
  let quoted = "";
  let inside = null;
  for (let i = 0; i < value.length; i += 1) {
    const c = value[i];
    if (c === "\\" && inside) quoted += value[(i += 1)] ?? "";
    else if (inside) {
      if (c === inside) inside = null;
      else quoted += c;
    } else if (c === '"' || c === "(") {
      inside = c === '"' ? '"' : ")";
      // What stood here is not plain, so what is beside it is not one word with it.
      bare += "\"";
    } else bare += c;
  }
  const angled = bare.split("<").slice(1);
  const plain = bare.split("<")[0].replaceAll("\"", " ").trim();
  const one = angled.length ? angled[0].split(">")[0] : bare.replaceAll("\"", " ").trim();
  const several = angled.length > 1 || (!angled.length && plain.split("@").length > 2);
  const address = !several && value.length < HEADER_MAX && ADDRESS.test(one.trim()) ? one.trim().toLowerCase() : "";
  return { name: headerText(quoted.trim() || (plain.includes("@") ? "" : plain)).trim().slice(0, NAME_MAX), address, several };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const BLOCK = /<\/?(?:br|p|div|li|tr|h[1-6]|blockquote|ul|ol|table)\b/iy;
const CELL = /<\/t[dh]\b/iy;
const HIDDEN = /<(script|style|title)\b/iy;
const QUOTE = /<(\/?)blockquote\b/iy;
/** Whether a sticky pattern matches at one place, and its match. */
const atPlace = (pattern, text, at) => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

const entities = (text) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{2,6}));/gi, (whole, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    if (code) return code < 0x110000 && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : "";
    return ENTITIES[name?.toLowerCase()] ?? whole;
  });

/** HTML as the lines it shows, read once from start to end, each line inside a quote after "> ": no tag, script, or style is left. */
export function plainOfMailHtml(html) {
  // Only ASCII is lowered, so a place in one is the same place in the other.
  const lower = html.replace(/[A-Z]+/g, (caps) => caps.toLowerCase());
  const out = [];
  let quotes = 0;
  const line = () => out.push(`\n${"> ".repeat(Math.min(Math.max(quotes, 0), 3))}`);
  for (let at = 0; at < html.length; ) {
    const open = html.indexOf("<", at);
    // Line breaks in the HTML's own text show as spaces.
    out.push(entities(html.slice(at, open < 0 ? html.length : open).replace(/\s+/g, " ")));
    if (open < 0) break;
    const comment = html.startsWith("<!--", open);
    const hidden = comment ? null : atPlace(HIDDEN, html, open)?.[1].toLowerCase();
    // A tag, or a script, that never closes hides the rest, as a browser has it.
    const end = hidden ? lower.indexOf(`</${hidden}`, open) : html.indexOf(comment ? "-->" : ">", open);
    if (end < 0) break;
    if (!comment && atPlace(BLOCK, html, open)) {
      const quote = atPlace(QUOTE, html, open);
      if (quote) quotes += quote[1] ? -1 : 1;
      line();
    } else if (!comment && atPlace(CELL, html, open)) out.push(" | ");
    at = hidden ? html.indexOf(">", end) + 1 || html.length : end + (comment ? 3 : 1);
  }
  return out.join("");
}

/** The parts between a boundary's lines, each a whole line of its own, so one that starts as another does is not taken for it. */
function partsOf(body, boundary) {
  const parts = [];
  let part = null;
  for (const line of body.split("\n")) {
    const bare = line.trimEnd();
    if (bare === `--${boundary}--`) break;
    if (bare === `--${boundary}`) parts.push((part = []));
    else part?.push(line);
  }
  return parts.map((lines) => lines.join("\n"));
}

/** The text of one part and what is under it; `count` is shared by the whole mail. */
function textOf(raw, count, depth = 0) {
  if (depth > DEPTH || (count.parts += 1) > PARTS) throw new Error("the email has too many parts inside one another to read; save its text as a .txt file");
  const { headers, body } = split(raw);
  const type = headers.get("content-type") ?? "text/plain";
  const kind = type.split(";")[0].trim().toLowerCase();
  const placed = headers.get("content-disposition") ?? "";
  // A text with a file's name is a file, whether or not the mail shows it inline.
  const file = /^attachment/i.test(placed) || param(placed, "filename") || param(type, "name");
  if (file || !/^(?:text\/(?:plain|html)|multipart\/)/.test(kind)) {
    count.attachments += 1;
    return { kind, text: "" };
  }
  if (kind.startsWith("multipart/")) {
    const read = partsOf(body, param(type, "boundary")).map((part) => textOf(part, count, depth + 1));
    // The same words twice, plain and as HTML: the plain ones, when there are any.
    if (kind === "multipart/alternative") return read.find((part) => part.kind === "text/plain" && part.text.trim()) ?? read.findLast((part) => part.text.trim()) ?? { kind, text: "" };
    return { kind, text: read.map((part) => part.text).filter((text) => text.trim()).join("\n\n") };
  }
  const how = (headers.get("content-transfer-encoding") ?? "").toLowerCase();
  const bytes = how === "base64" ? Buffer.from(body, "base64") : how === "quoted-printable" ? quotedPrintable(body) : Buffer.from(body, "latin1");
  const text = decoded(bytes, param(type, "charset"));
  return { kind, text: kind === "text/html" ? plainOfMailHtml(text) : text };
}

/** Text at most TEXT_MAX long, with Linux's line endings, and whether any was cut. */
export const within = (text) => ({ text: text.slice(0, TEXT_MAX).replace(/\r\n?/g, "\n"), cut: text.length > TEXT_MAX });

/** An email file's bytes as { id, from: { name, address, several }, date, subject, text, cut, attachments }: `id` its Message-ID or "", `date` as it gives it or "". */
export function readMail(bytes) {
  if (bytes.length > MAIL_BYTES) throw new Error(`the file is over ${MAIL_BYTES / 1024 / 1024} MB; save the email's text as a .txt file`);
  const raw = Buffer.from(bytes).toString("latin1").replace(/^(?:\xef\xbb\xbf)?[\r\n]*/, "");
  const { headers } = split(raw);
  if (!headers.has("from") || !(headers.has("date") || headers.has("message-id") || headers.has("subject"))) throw new Error("the file is not an email with its headers; save it from the mail program as .eml, or its text as .txt");
  const count = { parts: 0, attachments: 0 };
  return {
    id: headers.get("message-id") ?? "",
    from: sender(headers.get("from")),
    date: headers.get("date") ?? "",
    subject: headerText(headers.get("subject") ?? "").trim(),
    ...within(textOf(raw, count).text),
    attachments: count.attachments,
  };
}
