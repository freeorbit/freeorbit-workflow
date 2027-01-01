// Words the choice pages share, and text from others made safe to print.

/** A count with its noun: "1 commit", "3 commits". */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A text without its characters that do not show, which could hide a word, turn the text around, or move a terminal. */
export const seen = (text) => String(text ?? "").replace(/[\p{C}\p{Default_Ignorable_Code_Point}]/gu, "");

/** Text someone else wrote as one printable line: control characters cannot move the terminal, set a link, or fake a line. */
export const printable = (text) => String(text ?? "").replace(/\s+/g, " ").replace(/[\x00-\x1f\x7f-\x9f]/g, "\uFFFD");

/** A line the kit laid out itself, with text from a project's docs in it: that text without what does not show, the line's own spaces kept. */
export const cleanLaid = (text) => seen(String(text ?? "").replace(/[\t\r\n\v\f]/g, " "));

/** printable, for text or a file's name from a project's docs: its characters that do not show taken out first. */
export const cleanLine = (text) => printable(seen(String(text ?? "").replace(/\s+/g, " ")));
