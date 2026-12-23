// What changed between two texts, line by line, as a person reads a diff: the
// lines taken out with -, the lines put in with +, and a few unchanged lines
// around them. For a file of a person's, such as the config a command is about
// to write, where git may not have it yet.

/** The most cells the comparison fills, past which the changed middle is shown whole: out, then in. */
const MOST_CELLS = 4_000_000;

/** The lines of a text, its line endings and byte-order mark aside. */
const linesOf = (text) => (text ? text.replace(/^\uFEFF/, "").replace(/\r?\n$/, "").split(/\r?\n/) : []);

/** Each line of the two, as [mark, line]: " " in both, "-" in the first alone, "+" in the second alone. */
function marked(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const [from, to] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  const same = (lines) => lines.map((line) => [" ", line]);
  return [...same(a.slice(0, start)), ...middle(from, to), ...same(a.slice(a.length - end))];
}

/** The part between the first and the last line that differ, by the longest run of lines both keep in order. */
function middle(a, b) {
  const whole = [...a.map((line) => ["-", line]), ...b.map((line) => ["+", line])];
  if (!a.length || !b.length || (a.length + 1) * (b.length + 1) > MOST_CELLS) return whole;
  const width = b.length + 1;
  const longest = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) longest[i * width + j] = a[i] === b[j] ? longest[(i + 1) * width + j + 1] + 1 : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
  }
  const out = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push([" ", a[i]]);
      i += 1;
      j += 1;
    } else if (j >= b.length || (i < a.length && longest[(i + 1) * width + j] >= longest[i * width + j + 1])) {
      out.push(["-", a[i]]);
      i += 1;
    } else {
      out.push(["+", b[j]]);
      j += 1;
    }
  }
  return out;
}

/** The diff's lines, with `around` unchanged lines about each change, and "..." where some are left out; none when the texts have the same lines. */
export function lineDiff(before, after, around = 2) {
  const all = marked(linesOf(before), linesOf(after));
  const near = new Set(all.flatMap(([mark], at) => (mark === " " ? [] : Array.from({ length: 2 * around + 1 }, (_, i) => at - around + i))));
  const out = [];
  let skipped = false;
  all.forEach(([mark, line], at) => {
    if (!near.has(at)) {
      skipped = true;
      return;
    }
    if (skipped && out.length) out.push("...");
    skipped = false;
    out.push(`${mark} ${line}`.trimEnd());
  });
  return out;
}
