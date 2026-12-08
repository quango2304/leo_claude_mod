// Draws docs/preview.png, the README's picture of the desktop line, from the
// plugin's own drawing code: the same meters, labels and colors, fed sample
// readings, in the dark and light themes. Run it with `bun scripts/preview.ts`;
// the pre-commit hook (.githooks/pre-commit) runs it when the drawing changes.
//
// Needs Google Chrome (headless) for the screenshot; CHROME overrides its path.
import { plugin } from 'bun'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The features import the engine's state helpers, which only exist inside
// Claude Code; the formatters this script calls never use them.
plugin({
  name: 'claude-code stub',
  setup(build) {
    build.module('claude-code', () => ({
      exports: { atom: () => ({}), read: async () => undefined, update: async () => undefined },
      loader: 'object',
    }))
  },
})

const { agentsLabel } = await import('../hooks/features/activity')
const { cacheMeter, costColor, costLabel, usageMeters } = await import('../hooks/features/usage')
const { BRANCH_COLOR, ICON_SIZE, meterAlt, meterSize, PLACEHOLDER_METERS, SUMMARY_GRAY, svgBranchMark, svgMeter, WORKTREE_COLOR } = await import('../hooks/meters')
type Meter = import('../hooks/meters').Meter

const ROOT = join(import.meta.dir, '..')
const OUT = join(ROOT, 'docs', 'preview.png')
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const MINUTE = 60_000
const HOUR = 60 * MINUTE

// Fixed local times, so the picture only changes when the drawing does.
const now = new Date(2026, 9, 2, 13, 0).getTime()
const at = (date: Date) => date.toISOString()

type Line = { cost: number; agents: number; branch: string; worktree: boolean; meters: Meter[] }

const LINES: Line[] = [
  // A new session, before its first response.
  { cost: 0, agents: 0, branch: 'main', worktree: false, meters: PLACEHOLDER_METERS },
  // Mid-session.
  {
    cost: 0.13,
    agents: 0,
    branch: 'main',
    worktree: false,
    meters: [
      cacheMeter(42 * MINUTE, HOUR)!,
      ...usageMeters(42, [
        { kind: 'five_hour', percentUsed: 23, resetsAt: at(new Date(now + 80 * MINUTE)) },
        { kind: 'seven_day', percentUsed: 12, resetsAt: at(new Date(2026, 9, 3, 21, 0)) },
      ], now),
    ],
  },
  // Near the limits, the cache gone cold, subagents running, in a worktree.
  {
    cost: 64.2,
    agents: 2,
    branch: 'feat/W-1920-tripwire-mailbox-assign',
    worktree: true,
    meters: [
      cacheMeter(0, HOUR)!,
      ...usageMeters(85, [
        { kind: 'five_hour', percentUsed: 92, resetsAt: at(new Date(now + 12 * MINUTE)) },
        { kind: 'seven_day', percentUsed: 64, resetsAt: at(new Date(2026, 9, 7, 9, 30)) },
      ], now),
    ],
  },
]

const THEMES = [
  { name: 'dark', background: '#262626' },
  { name: 'light', background: '#f5f5f5' },
]

function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function img(source: string, alt: string, size: { width: number; height: number }) {
  return `<img width="${size.width}" height="${size.height}" alt="${escapeHtml(alt)}" src="data:image/svg+xml;utf8,${encodeURIComponent(source)}">`
}

// The band as register.tsx lays it out: the summary (the app's Text there,
// HTML here: a branch too long for the room ends in "…") at the left, the
// meters at the right.
function band(line: Line, background: string) {
  const cost = costLabel(line.cost)
  const agents = agentsLabel(line.agents)
  const color = line.worktree ? WORKTREE_COLOR : BRANCH_COLOR
  const branch =
    line.branch === null
      ? ''
      : `<div class="row" style="color:${color};font-weight:600">${img(svgBranchMark(color), '', { width: ICON_SIZE, height: ICON_SIZE })}` +
        `<span class="name">${escapeHtml(line.branch)}</span>${line.worktree ? '<span class="tag">worktree</span>' : ''}</div>`
  const summary =
    `<div class="summary">${branch}<div class="row"><b style="color:${costColor(line.cost)}">${escapeHtml(cost)}</b>` +
    `${agents === null ? '' : `<span style="color:${SUMMARY_GRAY}">&nbsp;· ${escapeHtml(agents)}</span>`}</div></div>`
  const meters = line.meters.map(m => img(svgMeter(m), meterAlt(m), meterSize(m))).join('')

  return `<div class="band" style="background:${background}">${summary}<div class="meters">${meters}</div></div>`
}

const BAND_HEIGHT = meterSize(PLACEHOLDER_METERS[0]!).height + 20
const GAP = 10
const PADDING = 16
const WIDTH = 700
const height = PADDING * 2 + THEMES.length * LINES.length * (BAND_HEIGHT + GAP) - GAP

const html =
  `<!doctype html><meta charset="utf-8"><style>` +
  `body{margin:0;padding:${PADDING}px;background:#111;font:13px -apple-system,BlinkMacSystemFont,system-ui,sans-serif;font-variant-numeric:tabular-nums}` +
  `.band{box-sizing:border-box;height:${BAND_HEIGHT}px;display:flex;justify-content:space-between;align-items:center;gap:24px;padding:0 16px;border-radius:12px;margin-bottom:${GAP}px}` +
  `.meters{display:flex;gap:14px;flex-shrink:0}img{display:block;flex-shrink:0}` +
  `.summary{min-width:0;font-size:12px;line-height:17px}.row{display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap}` +
  `.name{overflow:hidden;text-overflow:ellipsis}.tag{font-size:10px}` +
  `</style>` +
  THEMES.map(t => LINES.map(l => band(l, t.background)).join('')).join('')

const dir = mkdtempSync(join(tmpdir(), 'leo-mods-preview-'))
const page = join(dir, 'preview.html')
await Bun.write(page, html)

const chrome = Bun.spawnSync([
  CHROME,
  '--headless',
  '--hide-scrollbars',
  '--force-device-scale-factor=2',
  `--window-size=${WIDTH},${height}`,
  `--screenshot=${OUT}`,
  `file://${page}`,
])
rmSync(dir, { recursive: true, force: true })

if (!chrome.success) {
  console.error(`Chrome failed (${CHROME}):\n${chrome.stderr.toString()}`)
  process.exit(1)
}

console.log(`wrote ${OUT}`)
