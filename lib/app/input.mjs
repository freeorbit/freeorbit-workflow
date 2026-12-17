// How `wf app` clicks and types: only what a person could. A disabled button,
// one hidden, or one under something else fails its step with why, rather
// than being pressed by a script no person has. On a web app the press is
// Chromium's own mouse and keys (Input.dispatchMouseEvent and
// dispatchKeyEvent), so a field's maxlength holds and the page sees focus,
// keys, and a click as it would from a person. A list or a picker, such as a
// date, is chosen from, not typed in, so its value is set as a person's choice
// sets it. A Tauri app's WebKit inspector has no such input, so there the
// element's own click() and value are used, after the same checks.

import { FIND, FOCUS, SET, TARGET } from "./page.mjs";

/** Why a person could not press `label`, from TARGET's answer; null when they could. */
function refusal(label, at) {
  if (at.missing) return `nothing clickable with text "${label}"`;
  if (at.disabled) return `"${label}" is disabled, so a person's click does nothing`;
  if (at.hidden) return `"${label}" is not shown, so a person cannot click it`;
  if (at.covered) return `"${label}" is under ${at.covered}, so a person's click lands there`;
  return null;
}

/** Click what a person would see as `label`, beside the group `within` when given; throws why when they could not. */
export async function pressClick(p, label, within, web) {
  const at = JSON.parse(await p.evaluate(TARGET(label, within)));
  const why = refusal(label, at);
  if (why) throw new Error(within && at.missing ? `${why} in ${within}` : why);
  if (!web) {
    await p.evaluate(`(() => { ${FIND(label, within)}.click(); })()`);
    return;
  }
  const mouse = (type) => p.call("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
  await mouse("mouseMoved");
  await mouse("mousePressed");
  await mouse("mouseReleased");
}

/** The key event for one character: Enter for a line break, else the character itself. */
const keyOf = (ch) => (ch === "\n" ? { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" } : { key: ch, text: ch, unmodifiedText: ch });

/** Why a person could not type in `label`, from FOCUS's answer; null when they could. */
function fieldRefusal(label, field) {
  if (field.missing) return `no field labelled "${label}"`;
  if (field.disabled) return `"${label}" is disabled, so a person cannot type in it`;
  if (field.readOnly) return `"${label}" is read-only, so a person cannot type in it`;
  if (field.hidden) return `"${label}" is not shown or takes no caret, so a person cannot type in it`;
  if (field.notText) return `"${label}" is a ${field.notText} input, which is clicked, not typed in`;
  return null;
}

/** Type `value` into the field labelled `label`, in place of what it holds; throws why when a person could not. */
export async function pressType(p, label, value, web) {
  const field = JSON.parse(await p.evaluate(FOCUS(label, web)));
  const why = fieldRefusal(label, field);
  if (why) throw new Error(why);
  if (!web || field.kind === "choice") {
    await p.evaluate(SET(label, value));
    return;
  }
  const key = (event) => p.call("Input.dispatchKeyEvent", event);
  // The field's text is selected, so the first key replaces it; with nothing to type, Backspace clears it.
  if (!value && field.filled) {
    const back = { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 };
    await key({ type: "keyDown", ...back });
    await key({ type: "keyUp", ...back });
  }
  // Sent together and awaited once: the connection keeps their order, and a long value takes one wait, not two a key.
  const sent = [];
  for (const ch of value) {
    const event = keyOf(ch);
    sent.push(key({ type: "keyDown", ...event }), key({ type: "keyUp", key: event.key, code: event.code }));
  }
  await Promise.all(sent);
}
