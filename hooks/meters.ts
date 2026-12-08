// How the line is drawn on the desktop: SVG throughout, so every size is ours
// (the app's Text has one font size). The summary (the git branch over cost
// and agents) at the left; one SVG per meter, its name (left, in the bar's color)
// and reset time (right) over a rounded bar with the number inside. In the
// terminal a meter is a row of blocks. Each meter has its own color until it
// gets high, then amber, then red.

// `text` replaces the drawn percentage and `color` the level color, for a
// meter that isn't a usage percentage (the cache countdown). `detail` is drawn
// dim at the label's right end (when a rate-limit window resets).
export type Meter = { name: string; percent: number; text?: string; color?: string; detail?: string }

// Every size below is a base size times SCALE: change SCALE to grow or shrink
// the whole line at once.
const SCALE = 0.95
const px = (base: number) => Math.round(base * SCALE * 10) / 10

// A desktop meter keeps its size, placeholder or not, so the line never moves:
// wide enough for "week Sat 12:00 PM" over the bar; cache and context, with
// no reset time, narrower.
const WIDTH = px(116)
const NARROW: Record<string, number> = { cache: px(81), context: px(81) }
const LABEL_PX = px(11)
const LABEL_HEIGHT = px(14)
const GAP = px(3)
const BAR_HEIGHT = px(13)
const NUMBER_PX = px(9.5)
const HEIGHT = LABEL_HEIGHT + GAP + BAR_HEIGHT
// The summary's two rows, as tall as a meter so the line's edges align.
const SUMMARY_PX = px(13)
const SUMMARY_CHAR_PX = px(7.4)
const CELLS = 5
const FONT = '-apple-system, BlinkMacSystemFont, system-ui, sans-serif'
// The reset time's gray, secondary on dark and light backgrounds alike: the
// SVG can't follow the app's theme.
const LABEL_COLOR = '#8e8e93'
const NUMBER_ON_FILL = '#111827'

// Soft 400-weight hues that read on both dark and light backgrounds.
const COLORS: Record<string, string> = {
  context: '#60a5fa',
  '5h': '#a78bfa',
  week: '#2dd4bf',
}

const WARN = '#fbbf24'
const DANGER = '#f87171'

function meterColor(name: string, percent: number) {
  if (percent >= 80) {
    return DANGER
  }

  return percent >= 50 ? WARN : (COLORS[name] ?? '#9ca3af')
}

// Two digits ("05%"), so the line doesn't shift as the numbers change.
export function meterText(meter: Meter) {
  return meter.text ?? `${String(Math.round(meter.percent)).padStart(2, '0')}%`
}

function escapeXml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function svgText(text: string, attributes: string) {
  return `<text font-family="${FONT}" style="font-variant-numeric: tabular-nums" ${attributes}>${escapeXml(text)}</text>`
}

// The meter as one drawing: the label row (the name in the bar's color), then the bar with its number
// centered inside, in the bar's color over the empty track and near-black
// over the fill (clipped to it), so it reads on both.
// `width` stretches the bar past the line's fixed size (the details pane).
export function svgMeter(meter: Meter, width?: number) {
  const WIDTH = width ?? meterSize(meter).width
  const p = Math.min(100, Math.max(0, meter.percent))
  const fill = p === 0 ? 0 : Math.max(BAR_HEIGHT, (WIDTH * p) / 100)
  const r = BAR_HEIGHT / 2
  const top = LABEL_HEIGHT + GAP
  const color = meter.color ?? meterColor(meter.name, p)
  const id = `fill-${meter.name.replace(/[^a-z0-9]/gi, '')}`
  const label = (fillColor: string) => `font-size="${LABEL_PX}" y="${LABEL_HEIGHT - px(3)}" fill="${fillColor}"`
  const number = (fillColor: string) =>
    svgText(meterText(meter), `x="${WIDTH / 2}" y="${top + r}" dy="0.35em" text-anchor="middle" font-size="${NUMBER_PX}" font-weight="600" fill="${fillColor}"`)

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">` +
    `<defs><clipPath id="${id}"><rect y="${top}" width="${fill.toFixed(1)}" height="${BAR_HEIGHT}" rx="${r}"/></clipPath></defs>` +
    svgText(meter.name, `x="1" font-weight="600" ${label(color)}`) +
    (meter.detail === undefined ? '' : svgText(meter.detail, `x="${WIDTH - 1}" text-anchor="end" ${label(LABEL_COLOR)}`)) +
    `<rect y="${top}" width="${WIDTH}" height="${BAR_HEIGHT}" rx="${r}" fill="${color}" fill-opacity="0.18"/>` +
    number(color) +
    `<g clip-path="url(#${id})"><rect y="${top}" width="${WIDTH}" height="${BAR_HEIGHT}" fill="${color}"/>${number(NUMBER_ON_FILL)}</g>` +
    `</svg>`
  )
}

// The summary at the line's left. In a git repository the branch is its
// title (gray, or orange with a "worktree" tag in a linked worktree) over the
// cost and running agents; outside one, the cost (bold, in its color) over
// the agents (gray). Its width follows its
// longer row; text runs from the left edge, so a generous width costs nothing.
export type Summary = { cost: string; costColor: string; agents: string | null; branch: string | null; worktree: boolean }

const BRANCH_COLOR = '#9ca3af'
const WORKTREE_COLOR = '#fb923c'
const ICON_SIZE = px(11)
const ICON_GAP = px(5)
const TAG_PX = px(9.5)
const TAG_CHAR_PX = px(5.9)
const TAG_PAD = px(4.5)
const TAG_GAP = px(6)
const TAG_HEIGHT = px(13)
const TAG = 'worktree'

// "⎇ main (worktree)", the branch as plain text: the terminal's line and the
// drawing's alt text.
export function branchText(summary: Pick<Summary, 'branch' | 'worktree'>) {
  return summary.branch === null ? null : `⎇ ${summary.branch}${summary.worktree ? ' (worktree)' : ''}`
}

export function summaryText(summary: Summary) {
  return [branchText(summary), summary.cost, summary.agents].filter(Boolean).join(' · ')
}

// How wide a summary row draws, by the kind of each character (in ems of
// the system font): the tag has to sit right after the branch name, and a
// name like "feat/login-flow" is mostly narrow letters, far under a flat
// guess that would push the meters aside.
function textWidth(text: string) {
  const ems = [...text].reduce((sum, c) => sum + (/[fijlrt.,:;'|!/\\ -]/.test(c) ? 0.32 : /[mwMW]/.test(c) ? 0.88 : /[A-Z]/.test(c) ? 0.7 : 0.62), 0)

  return ems * SUMMARY_PX
}

function tagWidth() {
  return TAG.length * TAG_CHAR_PX + TAG_PAD * 2
}

export function summarySize(summary: Summary) {
  if (summary.branch === null) {
    const first = summary.cost.length * SUMMARY_CHAR_PX
    const second = (summary.agents?.length ?? 0) * SUMMARY_CHAR_PX

    return { width: Math.ceil(Math.max(first, second)) + 2, height: HEIGHT }
  }

  const first = ICON_SIZE + ICON_GAP + textWidth(summary.branch) + (summary.worktree ? TAG_GAP + tagWidth() : 0)
  const second = textWidth([summary.cost, summary.agents].filter(Boolean).join(' · '))

  return { width: Math.ceil(Math.max(first, second)) + 2, height: HEIGHT }
}

// A git-branch mark, drawn so it doesn't hang on a font having "⎇": two
// commits on a line and a third forking off to the right.
function svgBranchIcon(x: number, y: number, color: string) {
  const u = ICON_SIZE / 12
  const at = (n: number) => (n * u).toFixed(2)

  return (
    `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="${at(1.4)}" stroke-linecap="round">` +
    `<circle cx="${at(3)}" cy="${at(2.2)}" r="${at(1.7)}"/><circle cx="${at(3)}" cy="${at(9.8)}" r="${at(1.7)}"/><circle cx="${at(9.5)}" cy="${at(3.6)}" r="${at(1.7)}"/>` +
    `<path d="M${at(3)} ${at(3.9)}V${at(8.1)}M${at(9.5)} ${at(5.3)}C${at(9.5)} ${at(7.4)} ${at(3)} ${at(6.6)} ${at(3)} ${at(8.1)}"/>` +
    `</g>`
  )
}

export function svgSummary(summary: Summary) {
  const { width } = summarySize(summary)
  const row = `font-size="${SUMMARY_PX}"`
  const top = HEIGHT / 2 - 2
  const bottom = HEIGHT - 2
  const text = (attributes: string, body: string) => `<text font-family="${FONT}" style="font-variant-numeric: tabular-nums" ${row} ${attributes}>${body}</text>`
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}">`
  const cost = `<tspan font-weight="700" fill="${summary.costColor}">${escapeXml(summary.cost)}</tspan>`
  const agents = summary.agents === null ? '' : `<tspan fill="${LABEL_COLOR}">${escapeXml(summary.agents)}</tspan>`

  if (summary.branch === null) {
    return open + text(`x="0" y="${top}"`, cost) + text(`x="0" y="${bottom}"`, agents) + `</svg>`
  }

  const color = summary.worktree ? WORKTREE_COLOR : BRANCH_COLOR
  const nameX = ICON_SIZE + ICON_GAP
  const tagX = nameX + textWidth(summary.branch) + TAG_GAP
  const tagTop = top - TAG_HEIGHT + px(3)
  const tag = summary.worktree
    ? `<rect x="${tagX.toFixed(1)}" y="${tagTop.toFixed(1)}" width="${tagWidth().toFixed(1)}" height="${TAG_HEIGHT}" rx="${px(3.5)}" fill="${color}" fill-opacity="0.18"/>` +
      svgText(TAG, `x="${(tagX + tagWidth() / 2).toFixed(1)}" y="${(tagTop + TAG_HEIGHT / 2).toFixed(1)}" dy="0.35em" text-anchor="middle" font-size="${TAG_PX}" font-weight="600" fill="${color}"`)
    : ''

  return (
    open +
    svgBranchIcon(0, top - ICON_SIZE + px(1), color) +
    text(`x="${nameX}" y="${top}" font-weight="600" fill="${color}"`, escapeXml(summary.branch)) +
    tag +
    text(`x="0" y="${bottom}"`, summary.agents === null ? cost : `${cost}<tspan fill="${LABEL_COLOR}"> · </tspan>${agents}`) +
    `</svg>`
  )
}

// What the drawing says, for a reader that can't see it.
export function meterAlt(meter: Meter) {
  return [meter.name, meterText(meter), meter.detail].filter(Boolean).join(' ')
}

export function textMeter(percent: number) {
  const filled = Math.round((Math.min(100, Math.max(0, percent)) / 100) * CELLS)

  return '▰'.repeat(filled) + '▱'.repeat(CELLS - filled)
}

export function meterSize(meter: Meter) {
  return { width: NARROW[meter.name] ?? WIDTH, height: HEIGHT }
}

// Until the first response (a new session, before its first turn) the line
// keeps its shape: the same meters at the same size, with empty bars, zeroed
// numbers and a $0.00 cost.
export const PLACEHOLDER_METERS: Meter[] = [
  { name: 'cache', percent: 0, text: '00m', color: '#34d399' },
  { name: 'context', percent: 0 },
  { name: '5h', percent: 0, detail: '0h00m' },
  { name: 'week', percent: 0, detail: '--- -:-- --' },
]

