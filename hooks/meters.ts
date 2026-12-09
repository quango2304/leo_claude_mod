// How the line is drawn on the desktop. The summary (the git branch over cost
// and agents) at the left, in the app's own Text, so a long branch ends in "…"
// where room runs out rather than scaling down as a squeezed SVG does; one SVG
// per meter, whose sizes are all ours, its name (left, in the bar's color)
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

// The summary at the line's left (register.tsx lays it out). In a git
// repository the branch is its title (gray, or orange with a "worktree" tag in
// a linked worktree) over the cost and running agents; outside one, the cost
// (bold, in its color) and the agents (gray).
export type Summary = { cost: string; costColor: string; agents: string | null; branch: string | null; worktree: boolean }

export const BRANCH_COLOR = '#9ca3af'
export const WORKTREE_COLOR = '#fb923c'
export const SUMMARY_GRAY = LABEL_COLOR
export const ICON_SIZE = px(11)

// "⎇ main (worktree)", the branch as plain text: the terminal's line and the
// summary's alt text.
export function branchText(summary: Pick<Summary, 'branch' | 'worktree'>) {
  return summary.branch === null ? null : `⎇ ${summary.branch}${summary.worktree ? ' (worktree)' : ''}`
}

export function summaryText(summary: Summary) {
  return [branchText(summary), summary.cost, summary.agents].filter(Boolean).join(' · ')
}

// A git-branch mark, drawn so it doesn't hang on a font having "⎇": two
// commits on a line and a third forking off to the right.
export function svgBranchMark(color: string) {
  const u = ICON_SIZE / 12
  const at = (n: number) => (n * u).toFixed(2)

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_SIZE}" height="${ICON_SIZE}" viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}">` +
    `<g fill="none" stroke="${color}" stroke-width="${at(1.4)}" stroke-linecap="round">` +
    `<circle cx="${at(3)}" cy="${at(2.2)}" r="${at(1.7)}"/><circle cx="${at(3)}" cy="${at(9.8)}" r="${at(1.7)}"/><circle cx="${at(9.5)}" cy="${at(3.6)}" r="${at(1.7)}"/>` +
    `<path d="M${at(3)} ${at(3.9)}V${at(8.1)}M${at(9.5)} ${at(5.3)}C${at(9.5)} ${at(7.4)} ${at(3)} ${at(6.6)} ${at(3)} ${at(8.1)}"/>` +
    `</g></svg>`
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


// The details pane's context bar: one rounded bar split into each part's
// share of `total`, in its color (a faint one, `opacity` under 1, for the
// buffer and the free space), a hairline between parts. Drawn at `width`, the
// pane scales it down to its column.
export type StackPart = { color: string; tokens: number; opacity?: number }

export function svgStack(parts: readonly StackPart[], total: number, width: number, height = 10) {
  const r = height / 2
  const shown = parts.filter(part => part.tokens > 0)
  let x = 0
  const rects = shown.map((part, i) => {
    const w = total <= 0 ? 0 : (width * part.tokens) / total
    const gap = i < shown.length - 1 && w > 2 ? 1 : 0
    const rect = `<rect x="${x.toFixed(1)}" width="${Math.max(0, w - gap).toFixed(1)}" height="${height}" fill="${part.color}" fill-opacity="${part.opacity ?? 1}"/>`
    x += w

    return rect
  })

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><clipPath id="stack"><rect width="${width}" height="${height}" rx="${r}"/></clipPath></defs>` +
    `<rect width="${width}" height="${height}" rx="${r}" fill="${LABEL_COLOR}" fill-opacity="0.15"/>` +
    `<g clip-path="url(#stack)">${rects.join('')}</g>` +
    `</svg>`
  )
}

// A small bar for a row's share of the largest beside it (an MCP server's
// tokens, a prompt part's): a faint track and the share in `color`.
export const SHARE_WIDTH = 44
export const SHARE_HEIGHT = 6

export function svgShare(fraction: number, color: string) {
  const f = Math.min(1, Math.max(0, fraction))
  const r = SHARE_HEIGHT / 2
  const fill = f === 0 ? 0 : Math.max(SHARE_HEIGHT, SHARE_WIDTH * f)

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHARE_WIDTH}" height="${SHARE_HEIGHT}" viewBox="0 0 ${SHARE_WIDTH} ${SHARE_HEIGHT}">` +
    `<rect width="${SHARE_WIDTH}" height="${SHARE_HEIGHT}" rx="${r}" fill="${color}" fill-opacity="0.18"/>` +
    (fill === 0 ? '' : `<rect width="${fill.toFixed(1)}" height="${SHARE_HEIGHT}" rx="${r}" fill="${color}"/>`) +
    `</svg>`
  )
}
