# leo_claude_mod

Leo's personal mods for Claude Code (terminal and the desktop app's Code tab), packaged as one plugin with the ID `leo-mods`.

## Features

One clean line of live session info. In the desktop app it sits above the prompt: a mascot and, beside it, the git branch over the cost at the left, and a bar for each meter at the right, its name over it in its color and the number inside. Here it is before the first response, mid-session and near the limits in a worktree, in the dark and light themes:

![The usage line in the desktop app](docs/preview.png)

### Mascots

The mascot acts out what the session is doing and powers up, through seven levels, as more subagents run. Pick one in the details pane (click the mascot). Each row below is idle, waiting for permission, done and error, then levels 1 to 7:

![The mascots](docs/mascots.png)

In the terminal it's one footer label, with text bars:

```
⎇ main · 2 agents · cache ▰▰▰▰▱ 42m · context ▰▰▱▱▱ 42% · 5h ▰▱▱▱▱ 23% 1h20m · week ▱▱▱▱▱ 12% Sat 9:00 PM · $0.13
```

The desktop app doesn't draw a mod's footer labels, so there the line goes above the prompt instead.

| Part | What it shows | File |
| --- | --- | --- |
| `⎇ main` | The git branch of the session's directory (the short commit on a detached HEAD). On the desktop it is the app's own text, cut with `…` only where the room beside the meters runs out (as beside an open pane), never scaled down; in the terminal it is cut past 32 characters. In a linked worktree (`git worktree add`, as Claude's worktree sessions use) it turns orange with a `worktree` tag on the desktop, `(worktree)` in the terminal. Hidden outside a git repository. Read when the session starts, after each turn, and every 10 seconds, so a checkout made in another terminal shows up too. | `hooks/features/git.ts` |
| `2 agents` | Subagents running right now; hidden when none are. | `hooks/features/activity.ts` |
| `cache` | How long the prompt cache stays warm: a bar that drains (green, then amber under 40% left, red under 15%) and the minutes left, or a red `cold` once it expired. | `hooks/features/usage.ts` |
| `context` | How full the context window is, measured like `/context`: against the auto-compact window when one is set (`CLAUDE_CODE_AUTO_COMPACT_WINDOW` or the `autoCompactWindow` setting), else the model's whole window. Near 100%, the conversation gets compacted. | `hooks/features/usage.ts` |
| `5h` / `week` | How much of your subscription's 5-hour and weekly usage limits you've used, and when each resets: the time left for the 5-hour window (`1h20m`, ticks every minute), the day and local time for the weekly one (`Sat 9:00 PM`). Hidden off a subscription (API key). | `hooks/features/usage.ts` |
| `$0.13` | The session's total cost, in dollars and cents: green under $50, amber under $100, red from $100. | `hooks/features/usage.ts` |

Each bar has its own color (context blue, 5h violet, week teal), then turns amber from 50% and red from 80% (`hooks/meters.ts`).

**Details pane.** Click the mascot in the desktop app (click it again to close it), or run `/session-details` anywhere, for what the line doesn't show: the context by category (the rows `/context` lists, as one bar split in their colors, each with its share of the window), the prompt the model gets, the session's agents (type, model, what each is doing, how long it has run, its tokens), and the MCP servers connected (their tools, how many are loaded, their schemas' tokens with a small bar of each one's share; click one to list its tools; every server's and tool's name reads in snake_case, `claude_code_ios_simulator`). A claude.ai connector comes to a plugin under its id, not the name the app shows, so its name is guessed from its tools' descriptions (`$.tool.list()`): the word most of them capitalize mid-sentence (`context7` from "... from Context7"), else the start of its id; the desktop app's own `ccd_*` servers are left out. **Prompt** lays the request out part by part, in the order the model reads it: the system prompt's sections by their ids (`$.prompt.compose()`), the tools (those sent in full apart from those the model finds by name through ToolSearch, as the reminders announce them), and the messages (`$.session.messages({ as: 'api' })`): the first one, whose `<system-reminder>` blocks carry the session's context (environment, model, agent types, skills, CLAUDE.md, the date...), each named by its first line; the conversation since, counted by kind (tool calls by tool, reminders by kind); and the latest message. Click a part for its first lines and what it holds; on the desktop a copy button (⧉) shows beside a part's tokens while the pointer is on its row, and copies its whole text as the request holds it then (a reminder in its tags, messages under who wrote them), read afresh, since the pane keeps no text. No section name is written into the plugin, so what a newer Claude Code adds shows up as it is; tokens are estimates (4 characters a token), but for the tools, which go by `/context`'s categories (`hooks/prompt.ts`). Nothing in it is worked out while it's closed: it is, as it opens and after each response while it stays open (`hooks/features/details.ts`, `hooks/details.ts`; the click lands on a see-through `Client` over the mascot, `hooks/mascotHit.tsx`, since an SVG takes no presses).

**The mascot.** On the desktop a pixel sprite sits at the line's left (loaded from `~/.claude/leo-mods/sprites.json`, or the bundled default character when absent) and reacts to the session: `typing` while you edit the prompt, `permission` or `question` while waiting on you, `compacting` during compaction, `charging` at turn start and when subagents spawn, `thinking` while streaming thinking, `working` at `level 1..N` based on running subagents, and `done` / `error` / `aborted` for 2 seconds after a turn completes (`hooks/features/mascot.ts`, `hooks/mascot.ts`). You can build your own pack from a folder of PNGs with `node scripts/sprites.ts <png-folder>`. The details pane has a **Mascot** section to pick among Songoku (the default), the mascots shipped in `assets/<name>/pack.json`, and your own pack; the choice is kept across sessions, and until you pick, your own pack is shown if you have one. A shipped mascot is made from generated art with `node scripts/pixelate.ts <raw-folder> assets/<name>`, then `node scripts/sprites.ts assets/<name> --out assets/<name>/pack.json`. Every state animates (breathing and a blink at rest, shaking while you type, an aura with flames and lightning while working, from level 1 on, and sparks rising through it from level 3), the transparent margin around the pack's frames is cropped so the head fills the 48px box, and a dark sprite gets a thin light rim so it stands out on a dark background.

Usage numbers are read when the session starts and updated after each turn; the 5-hour countdown ticks every minute. Numbers keep a fixed width (`05%`, `07m`, `1h20m`, `$0.00`) so the line doesn't shift. Until the first response, a new session shows the line with empty bars and zeros (`00m`, `00%`, `0h00m`, `--- -:-- --`, `$0.00`).

**How the cache countdown works.** Each response from the main conversation restarts the prompt cache's timer, and the bar stays full while a turn runs. The TTL follows Claude Code's own rule: `CLAUDE_CODE_PROMPT_CACHE_TTL`, then the `promptCacheTtl` setting, then **1 hour** on a Claude subscription within its usage limits and **5 minutes** on an API key, Bedrock or Vertex. The countdown keeps running while the session sits idle (re-checked every 15 seconds against the clock, so it's right after the Mac wakes too), and the last-refresh time is saved per session, so a restarted or resumed session picks it back up. It's an estimate from the client side: the API doesn't report when an entry expires. The agent count refreshes when a subagent starts and when a turn ends, and every 2 seconds while any are running.

The cost is the same estimate `/cost` shows, priced at API list rates. On a Pro/Max subscription it is not what you pay.

## Install

From a terminal:

```bash
claude plugin marketplace add quango2304/leo_claude_mod
```

```bash
claude plugin install leo-mods@quango2304
```

Or inside an interactive `claude` session: `/plugin marketplace add quango2304/leo_claude_mod`, then `/plugin install leo-mods@quango2304`.

Start a new session (in the terminal or the desktop app's Code tab). The line appears right away, zeroed until the first response: in the footer in the terminal, above the prompt in the desktop app.

**Update** to the latest version:

```bash
claude plugin marketplace update quango2304
```

```bash
claude plugin update leo-mods@quango2304
```

**Uninstall:**

```bash
claude plugin uninstall leo-mods@quango2304
```

## Develop

Clone the repo and load it straight from disk instead of the installed copy, by adding it to the `env` block of `~/.claude/settings.json`:

```json
"env": {
  "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/leo_claude_mod",
  "CLAUDE_CODE_PLUGIN_DIR_WATCH": "1"
}
```

`CLAUDE_CODE_PLUGIN_DIR_WATCH` makes edits reload in a running session; without it, changes apply from the next new session. Don't have the installed plugin enabled at the same time, or both copies load and the usage line shows twice (`claude plugin disable leo-mods@quango2304`).

The README's picture (`docs/preview.png`) is drawn from the plugin's own code by `bun scripts/preview.ts` (needs [Bun](https://bun.sh) and Google Chrome). A pre-commit hook redraws and stages it whenever a commit touches `hooks/`; turn it on once per clone:

```bash
git config core.hooksPath .githooks
```

To publish a change, bump `version` in `.claude-plugin/plugin.json` so `claude plugin update` picks it up.

## Layout

```
leo_claude_mod/
├── .claude-plugin/
│   ├── plugin.json              manifest (plugin ID "leo-mods")
│   └── marketplace.json         makes this repo installable as marketplace "quango2304"
├── .githooks/pre-commit         redraws docs/preview.png when the drawing code changes
├── hooks/
│   ├── hooks.json               points to register.tsx
│   ├── register.tsx             wires up the features and draws their labels
│   ├── meters.ts                draws a percentage as a bar (SVG on desktop, ▰▱ in the terminal)
│   ├── details.ts               the details pane's words
│   ├── pane.tsx                 draws the details pane: section titles with totals, rows with their figures in a column
│   ├── prompt.ts                the details pane's Prompt section: the request part by part
│   ├── mascotHit.tsx            catches a click on the mascot, to open or close the details pane
│   └── features/
│       ├── usage.ts             cache countdown, context %, usage limits and resets, cost, alerts
│       ├── git.ts               current branch, worktree or not
│       ├── details.ts           the details pane and /session-details
│       ├── mascot.ts            the mascot's mood, from the session's state
│       └── activity.ts          running subagents
├── docs/preview.png             the picture above, drawn by scripts/preview.ts
├── scripts/preview.ts           draws docs/preview.png from the plugin's own code (bun scripts/preview.ts)
├── tests/                       plugin tests (claude plugin test .)
├── types/index.d.ts             declares every value the plugin stores ($.state)
└── tsconfig.json                editor typings (the engine writes them to .claude-plugin/types)
```

## Writing mods

See the Claude Code docs on mods: https://code.claude.com/docs/en/plugins/mods
