// HTML the kit writes: the ask pages, the board's comments, and the design sheets' pages.

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/**
 * Text made safe inside an HTML element. Quotes stay as they are: inside an
 * element they need no escaping, and the board's comparison of a comment
 * with what monday kept (plainOfHtml in lib/board/items.mjs) decodes only
 * the three entities this writes.
 */
export const escapeHtml = (text) => String(text).replace(/[&<>]/g, (c) => ENTITIES[c]);

/** Text made safe inside a double-quoted HTML attribute too. */
export const escapeAttribute = (text) => String(text).replace(/[&<>"]/g, (c) => ENTITIES[c]);

/** A value as JSON for a `<script type="application/json">`: no < to close the tag, and no line separator that ends a line. */
export const jsonForScript = (value) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
