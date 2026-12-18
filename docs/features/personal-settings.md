# Each person's own settings

Each person on an ask page or the team server keeps their own settings: how pages look and read, what their inbox shows, and what they are told. A person's settings change only their own view and what they are told. They never change the page, its questions, or its answers. Research, 2026-12-19; nothing here is built yet.

## What there is today

- **Three kept settings**, in `features/ask/lib/view/settings.mjs`:
  - `wf-ask:look`: theme, accent, light or dark, text size, density, separation, motion, fold, zoom, compare, and the question list;
  - `wf-ask:inbox`: filters and grouping;
  - `wf-ask:notify`: on or off.

  The ⋯ menu sets them, and "Reset settings" puts them back.
- **On the local hub**, they are one file for the machine's user, `ask-settings.json` in the state folder.
- **On the team server**, they stay in each browser. The server passes no `settings` to `serve()`, so `POST /__hub/settings` is taken and thrown away (`features/team/lib/server.mjs`). `docs/features/team-server.md` lists this under "Not in this version".
- **What only a page or the project can switch.** A page's `off` list and the project's `ask.off` turn off features such as bulk, outline, palette, motion, notify, the tab count, and the waiting pill. A person can't turn any of these off for themself.
- **What doesn't exist.** There is nothing per person for read or unread, snooze, mute, or Done. Archive is for everyone. The page has no language setting, and its keyboard shortcuts are fixed.
- **The kit's own settings are the project's.** `ask.notify`, `ask.remind`, and `ask.open` are in `.workflow/config.json`, though each is a matter of taste.

## How others do it

- **GitHub** sets, for each person:
  - where they are told (web, email), separately for "participating" and "watching";
  - per repository: watch, participating only, custom, or ignore;
  - their own saved filters.
- **Linear** gives each person's inbox:
  - which fields a line shows, and unread first;
  - show snoozed or not;
  - the Priority view;
  - keyboard triage.

  A snoozed item comes back early when something changes on it.
- **Slack** mutes a channel, for an hour or until tomorrow. A mention still shows.

The rule all three follow: a person's settings change their view and what reaches them, and never the shared item.

## The design

### Kept per person on the team server

- **Where.** A file per member, `team/settings/<name>.json`, beside `members.json`.
- **How.** The hub's `settings` hook becomes per caller: `serve({ settings: { read: (who) => …, write: (who, changed) => … } })`. The page code doesn't change: it already reads the server's copy first.
- **What changes for a person.** The same look, inbox, and notify keys then follow them from browser to browser.
- **Limits.** The same 16 KB cap, and the same rate limit as an answer. The client gets settings too, kept to look and notify.

### What a person can switch

Every switch below changes only that person's view or what they are told:

| Group | Switches | Today |
| --- | --- | --- |
| Look | Theme, accent, light or dark, size, density, separation, motion | Kept |
| Reading | Open every option's Why; open Details (`more`); **hide the recommendation until I pick**, so it doesn't anchor; go to the next question after an answer; ask before Send | New, except auto-advance |
| Page tools | The question list, the command palette, bulk select, the tab count, the waiting pill, the keyboard shortcuts | Page or project only today |
| Working together | Show who is on the page, follow, show typing | New |
| Inbox | Group by (source, asker, branch, session, none); hide answered; show questions left for later; unread first; default filter, Me | Filters kept; the rest new |
| Notifications | On or off; only what is for me, or everything waiting; questions left for later; when I'm assigned or named; quiet hours; snooze an item until it changes or a date | On or off only |
| Language and dates | Date format, and later the page's language | New |

- **Precedence.** A person can only turn something off or change its look. The project's `ask.off` wins over the page's `off`, which wins over the person. A person can't turn on what the page turned off.
- **Which features a person may switch.** Each `FEATURES` entry in `features/ask/lib/blocks.mjs` gets a `personal` mark for whether it only changes the view. `motion`, `tabcount`, `waiting`, `palette`, `outline`, `bulk`, and `notify` do. `followups`, `owners`, `more`, and `replies` don't, because they change what a page asks or offers.
- **"Hide the recommendation until I pick"** is the one switch that changes what a person sees before they answer. That is the point of it. The recommendation, its reason, and "Take recommendations" come back after the first pick.

### Per-person state on each item

- **For each item:** read or unread, snoozed until (a date, or "until it changes"), muted, and Done, kept in the same settings file.
- **Archive** stays for everyone, as today. Done hides an item from one person only.

### The kit's own settings, per person

- **A user layer.** `~/.config/freeorbit-workflow/config.json`, or `$XDG_CONFIG_HOME`, takes only the keys marked personal:
  - `ask.notify`, `ask.remind`, `ask.open`;
  - the hub's port.

  The project's `.workflow/config.json` still wins for any key it sets explicitly.
- **Any other key** in the user layer fails, as an unknown key does now, so a project's behaviour never depends on whose machine runs it.

### Where a person sets them

- **"Your settings"** on `/__team/account`, and in the ⋯ menu of the page and the inbox, in the groups of the table above.
- **"Reset settings"** keeps its Undo.

## Trade-offs

- **The server keeps preferences.** It's a small file per member, read once and kept in memory as the rest of the server is. Taking a member's access away (revoke) keeps the file; removing the member removes it.
- **Hiding the recommendation.** A project might want everyone to see it. Make it a switch a page or project can turn off (`off: ["blindpick"]`), like the others.
- **A user config layer.** It adds a second place to look. Limiting it to keys marked personal, and `wf config --explain` saying where each value came from, keeps it findable.

## Recommendation

1. **Keep the three settings per member on the team server.** It closes the "Not in this version" item, and the page code needn't change.
2. **The Reading and Notification switches**, with the `personal` mark on `FEATURES` and the precedence rule. "Only what is for me" and "questions left for later" also fix the notification noise found in [later-questions.md](later-questions.md).
3. **Per-person read, snooze, and Done** in the inbox.
4. **The kit's own settings per person**, last, because it touches config loading.

## Decisions for the kit owner

1. Is "hide the recommendation until I pick" a personal switch?
2. Can a person switch off what the project left on, such as the waiting pill or the command palette (recommended: yes for view-only features), or is that the project's choice alone?
3. Should there be a user layer of the kit's config now, or only settings on the team server?
