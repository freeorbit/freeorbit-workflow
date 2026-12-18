// Desktop notifications from the ask-pages server. A page in Claude's
// built-in browser pane, or any browser that refuses web notifications,
// still gets told: the page asks the server, which runs on the same machine,
// and the server shows the notification through the operating system.
//
// Linux uses notify-send (libnotify). macOS uses terminal-notifier when it is
// installed, else osascript, whose notifications macOS shows as Script
// Editor's, so Script Editor must be allowed in System Settings, Notifications.
// Windows shows a toast through PowerShell, under PowerShell's own name.
// Elsewhere, or with no such program, there is none, and the page falls back
// to the browser's own. `wf view notify` sends one to try it.

import { execFile, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

import { powershellArgs, powershellProgram, powershellText } from "../../../../shared/windows.mjs";

const onPath = (name, env) => (env.PATH ?? "").split(delimiter).filter(Boolean).map((dir) => join(dir, name)).find((file) => existsSync(file)) ?? null;

// Text from a page goes into a notification only as plain, short text.
const plain = (text, max) => String(text ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** macOS's own notifier, always there: osascript. */
export function osascriptCommand(env = process.env) {
  const file = existsSync("/usr/bin/osascript") ? "/usr/bin/osascript" : onPath("osascript", env);
  // The text goes in as arguments, never into the script, so no quote in it can change what runs.
  return file ? { file, name: "osascript", args: (title, body) => ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, body] } : null;
}

/**
 * The command that shows a notification on this machine, as `{ file, name,
 * args: (title, body) => [...], fallback }`, or null when there is none. A
 * `fallback` is tried when the command fails: terminal-notifier exits 3 when
 * macOS has not allowed its notifications, and osascript may still show one.
 */
export function desktopCommand({ platform = process.platform, env = process.env } = {}) {
  if (platform === "linux") {
    const file = onPath("notify-send", env);
    // A daemon may read the body as markup, so its <, >, and & are written as text.
    const text = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return file ? { file, name: "notify-send", args: (title, body) => ["--app-name=Workflow asks", "--", title, text(body)] } : null;
  }
  if (platform === "win32") return { file: powershellProgram(env), name: "PowerShell", args: (title, body) => powershellArgs(toastScript(title, body)) };
  if (platform === "darwin") {
    const notifier = onPath("terminal-notifier", env);
    const osascript = osascriptCommand(env);
    if (notifier) return { file: notifier, name: "terminal-notifier", args: (title, body) => ["-title", title, "-message", body || " ", "-group", "wf-ask"], fallback: osascript };
    return osascript;
  }
  return null;
}

// PowerShell's own app ID, which Windows lets a script's toast show under.
const POWERSHELL_APP = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

/**
 * The PowerShell script that shows a toast. The title and text go in as
 * single-quoted strings (powershellText), so nothing in them runs, and the
 * script goes in encoded, so the command line reads no quote in it.
 */
export function toastScript(title, body) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
    "$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
    "$text = $xml.GetElementsByTagName('text')",
    `[void]$text.Item(0).AppendChild($xml.CreateTextNode(${powershellText(title)}))`,
    `[void]$text.Item(1).AppendChild($xml.CreateTextNode(${powershellText(body || " ")}))`,
    `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier(${powershellText(POWERSHELL_APP)}).Show([Windows.UI.Notifications.ToastNotification]::new($xml))`,
  ].join("\n");
}

/** What to do when a notification does not appear, for this machine. */
export function desktopHelp(command, platform = process.platform) {
  if (!command) {
    if (platform === "linux") return ["No notify-send: install libnotify (such as libnotify-bin, or libnotify), and a notification daemon if the desktop has none.", "Until then, the page uses the browser's own notifications, which Claude's built-in browser pane does not show."];
    return ["This machine has no desktop notifier the kit knows. The page uses the browser's own notifications, which Claude's built-in browser pane does not show."];
  }
  if (command.name === "osascript") {
    return [
      "macOS shows osascript's notifications as Script Editor's. If none appeared: System Settings, Notifications, Script Editor, then Allow notifications.",
      "Script Editor is listed there only after it first asks; opening Script Editor once and running display notification \"hi\" makes it ask.",
      "Or install terminal-notifier (brew install terminal-notifier); the kit uses it when it is there, under its own name.",
      "Focus or Do Not Disturb hides them too.",
    ];
  }
  if (command.name === "PowerShell") return ["If none appeared: Settings, System, Notifications, then turn on notifications and Windows PowerShell. Do Not Disturb or Focus hides them too."];
  if (command.name === "terminal-notifier") return ["If none appeared: System Settings, Notifications, terminal-notifier, then Allow notifications. Focus or Do Not Disturb hides them too."];
  return ["If none appeared, check that the desktop's notification daemon runs, and that Do Not Disturb is off."];
}

/**
 * Show one notification now, trying each notifier in turn as the server's
 * notifier does: terminal-notifier, then osascript on macOS. Gives whether
 * one showed, the last notifier tried, and a line for each try (TA-5).
 */
export function notifyNow(command, title, body, run = spawnSync) {
  const lines = [];
  let last = command;
  for (let each = command; each; each = each.fallback) {
    last = each;
    const ran = run(each.file, each.args(plain(title, 120), plain(body, 240)), { encoding: "utf8", timeout: 10000 });
    if (ran.status === 0) return { sent: true, last, lines: [...lines, `Sent a test notification with ${each.name} (${each.file}).`] };
    lines.push(`${each.name} failed: ${String(ran.stderr || ran.error?.message || `exit ${ran.status}`).trim()}`);
  }
  return { sent: false, last, lines };
}

/**
 * A function that shows `title` and `body` as a desktop notification and
 * says whether it did, or null when this machine has no way. One a second at
 * most, and the same one once a minute, so a page that misbehaves cannot
 * flood the screen.
 */
export function desktopNotifier({ command = desktopCommand(), run = execFile, now = Date.now, log = () => {} } = {}) {
  if (!command) return null;
  let last = -Infinity;
  let current = command;
  const recent = new Map();
  return (title, body) => {
    const t = plain(title, 120);
    const b = plain(body, 240);
    if (!t) return false;
    const at = now();
    const key = `${t}\u0000${b}`;
    if (at - last < 1000 || at - (recent.get(key) ?? -Infinity) < 60_000) return false;
    last = at;
    recent.set(key, at);
    for (const [k, when] of recent) if (at - when >= 60_000) recent.delete(k);
    const attempt = (cmd) => run(cmd.file, cmd.args(t, b), { timeout: 5000, windowsHide: true }, (error, stdout, stderr) => {
      if (!error) return;
      log(`ask-pages: the desktop notification did not show (${cmd.name}: ${String(stderr || error.message).trim().slice(0, 200)})${cmd.fallback ? `; trying ${cmd.fallback.name}` : "; npx wf view notify says what to check"}`);
      // Once the first notifier has failed, the fallback is the notifier from then on.
      if (cmd.fallback) {
        current = cmd.fallback;
        attempt(cmd.fallback);
      }
    });
    attempt(current);
    return true;
  };
}
