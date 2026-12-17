// `wf app press <keys>`: one key, or a combination, sent to whatever has the
// focus, as a person's keyboard sends it (#219):
//
//   press Enter · press Tab · press Shift+Tab · press Escape · press ArrowDown
//   press Control+A · press Meta+Z · press a · press Space
//
// A key is a name below, in any case, or one character. Control, Shift, Alt,
// and Meta, joined by "+", are held while it goes down and up. It never
// copies, cuts, or pastes: in a browser with a window that is the person's own
// clipboard, which the app is not to read or fill. It needs Chromium's own
// keys, so a web app: a Tauri app's WebKit inspector has none, and there the
// step fails and says so.

/** The named keys, as Chromium's key events give them: the key, its code, its key code, and the text it types, if any. */
export const NAMED = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Delete: { key: "Delete", code: "Delete", keyCode: 46 },
  Space: { key: " ", code: "Space", keyCode: 32, text: " " },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  Home: { key: "Home", code: "Home", keyCode: 36 },
  End: { key: "End", code: "End", keyCode: 35 },
  PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
  PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
};

/** Other names a person writes for a key. */
const ALIASES = { return: "Enter", esc: "Escape", del: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", pgup: "PageUp", pgdn: "PageDown" };

/** The keys held for a combination, by their bit in Chromium's modifiers, in the order they go down. */
const MODIFIERS = {
  Alt: { bit: 1, key: "Alt", code: "AltLeft", keyCode: 18 },
  Control: { bit: 2, key: "Control", code: "ControlLeft", keyCode: 17 },
  Meta: { bit: 4, key: "Meta", code: "MetaLeft", keyCode: 91 },
  Shift: { bit: 8, key: "Shift", code: "ShiftLeft", keyCode: 16 },
};
const MODIFIER_ALIASES = { ctrl: "Control", cmd: "Meta", command: "Meta", option: "Alt", opt: "Alt" };

/**
 * The editing a shortcut stands for on macOS, where Chromium runs none from a
 * sent key alone: Meta with A, Z, Shift+Z, or Y. Elsewhere the key itself does
 * it, as Control+A, Control+Z, Control+Y, and Control+Shift+Z do in Chromium.
 */
const MAC_EDITING = { a: "selectAll", z: "undo", Z: "redo", y: "redo" };

/** The letters that copy, cut, and paste with Control or Meta: the clipboard is the person's, never the app's to read or fill. */
const CLIPBOARD = new Set(["c", "x", "v"]);

const NAMES = `${Object.keys(NAMED).join(", ")}, or one character`;

/** A name, in any case, as its entry in a table with aliases; undefined when it is none. */
function lookUp(name, table, aliases) {
  const lower = name.toLowerCase();
  const found = Object.keys(table).find((each) => each.toLowerCase() === lower) ?? aliases[lower];
  return found ? table[found] : undefined;
}

/**
 * One character as its key: its code and key code where it has them, and the
 * text it types. A letter is in the case written, or upper with Shift; with
 * Control, Alt, or Meta and no Shift it is lower, as a person's keyboard
 * gives it, so a page's `e.key === "k"` sees Control+K.
 */
export function character(ch, { shift = false, held = false } = {}) {
  const letter = /^[a-z]$/i.test(ch);
  const digit = /^[0-9]$/.test(ch);
  const key = !letter ? ch : shift ? ch.toUpperCase() : held ? ch.toLowerCase() : ch;
  return {
    key,
    code: letter ? `Key${ch.toUpperCase()}` : digit ? `Digit${ch}` : "",
    keyCode: letter || digit ? ch.toUpperCase().charCodeAt(0) : 0,
    text: key,
  };
}

/** The key that types `ch` in a field: Enter for a line break, else the character itself. */
export const keyFor = (ch) => (ch === "\n" ? NAMED.Enter : character(ch));

/** The step's words as the keys held and the key pressed; "+" alone, or after another "+", is the plus key. */
function split(combo) {
  const text = String(combo ?? "").trim();
  if (text === "+") return { holds: [], last: "+" };
  const plus = text.endsWith("++");
  const parts = (plus ? text.slice(0, -2) : text).split("+");
  const last = plus ? "+" : parts.pop();
  if (!last || parts.some((part) => !part)) throw new Error(`usage: press <key>, such as press Enter or press Shift+Tab; keys are ${NAMES}`);
  return { holds: parts, last };
}

/**
 * The key events for `combo`, such as "Shift+Tab" or "Control+A", in order:
 * each held key down, the key down and up, then each held key up. Throws on a
 * key it does not know, on Shift with a character Shift would change, so the
 * step names that character itself, and on copy, cut, or paste.
 */
export function keyEvents(combo, platform = process.platform) {
  const { holds, last } = split(combo);
  const held = holds.map((name) => {
    const modifier = lookUp(name, MODIFIERS, MODIFIER_ALIASES);
    if (!modifier) throw new Error(`"${name}" is not a key to hold; hold Control, Shift, Alt, or Meta`);
    return modifier;
  });
  const modifiers = held.reduce((bits, each) => bits | each.bit, 0);
  const shift = Boolean(modifiers & MODIFIERS.Shift.bit);
  const command = Boolean(modifiers & (MODIFIERS.Control.bit | MODIFIERS.Meta.bit));
  const others = Boolean(modifiers & ~MODIFIERS.Shift.bit);
  const named = lookUp(last, NAMED, ALIASES);
  if (!named && [...last].length !== 1) throw new Error(`no key "${last}"; keys are ${NAMES}`);
  if (command && CLIPBOARD.has(last.toLowerCase())) throw new Error(`press does not copy, cut, or paste: the clipboard is the person's, so type the text instead`);
  // On another keyboard Shift+1 may not be "!", so the step says the character meant.
  if (!named && shift && !/^[a-z]$/i.test(last)) throw new Error(`press Shift+${last} types what the keyboard says; press the character itself, such as press !`);
  const target = named ?? character(last, { shift, held: others });
  // With Control, Alt, or Meta held, a key types nothing: Control+A selects, it does not write an "a".
  const typed = others ? undefined : target.text;
  const editing = platform === "darwin" && modifiers & MODIFIERS.Meta.bit ? MAC_EDITING[shift ? last.toUpperCase() : last.toLowerCase()] : undefined;
  const event = (type, k, bits, extra = {}) => ({ type, key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, modifiers: bits, ...extra });
  const events = [];
  let down = 0;
  for (const each of held) {
    down |= each.bit;
    events.push(event("rawKeyDown", each, down));
  }
  events.push(event(typed ? "keyDown" : "rawKeyDown", target, modifiers, { ...(typed ? { text: typed, unmodifiedText: typed } : {}), ...(editing ? { commands: [editing] } : {}) }));
  events.push(event("keyUp", target, modifiers));
  for (const each of [...held].reverse()) {
    down &= ~each.bit;
    events.push(event("keyUp", each, down));
  }
  return events;
}

/** Press `combo` on whatever has the focus; throws on a Tauri app, which has no keys to send. */
export async function pressKeys(p, combo, web) {
  const events = keyEvents(combo);
  if (!web) throw new Error("press needs a web app's browser, which takes keys; a Tauri app's WebKit inspector has none, so use type or click there");
  // Sent together and awaited once: the connection keeps their order.
  await Promise.all(events.map((event) => p.call("Input.dispatchKeyEvent", event)));
}
