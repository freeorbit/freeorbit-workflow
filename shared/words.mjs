// Words the choice pages share, and text from others made safe to print.

/** A count with its noun: "1 commit", "3 commits". */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Text someone else wrote as one printable line: control characters cannot move the terminal, set a link, or fake a line. */
export const printable = (text) => String(text ?? "").replace(/\s+/g, " ").replace(/[\x00-\x1f\x7f-\x9f]/g, "\uFFFD");
