// Desktop mascot renderer: draws a user-supplied sprite pack (loaded from
// ~/.claude/leo-mods/sprites.json on session.start, falling back to the bundled
// DEFAULT_SPRITE_PACK) as a crisp-edged SVG of run-length pixel rects, with
// procedural aura, flames, lightning, sweat, "?", sparkles, and frame bob/jitter.

import type { Mood } from '../types'
import { DEFAULT_SPRITE_PACK } from './defaultSprites'

export type SpriteFrame = {
  w: number
  h: number
  colors: string[]
  px: string
  aura: string
}

export type SpritePack = {
  states: Record<string, SpriteFrame[]>
  levels: SpriteFrame[][]
}

// Safe single-character palette alphabet (must match scripts/sprites.ts).
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+,-/:;<=>?@[]^_{|}~'
const CHAR_INDEX = new Map<string, number>([...ALPHABET].map((ch, i) => [ch, i]))

export const MASCOT_WIDTH = 44
export const MASCOT_HEIGHT = 44

export const FRAME_TICKS: Record<Mood, number> = {
  idle: 4,
  typing: 1,
  thinking: 3,
  charging: 1,
  working: 2,
  permission: 3,
  question: 3,
  done: 2,
  error: 3,
  aborted: 2,
  compacting: 4,
}

const MOOD_TEXT: Record<Mood, string> = {
  idle: 'idle',
  typing: 'typing',
  thinking: 'thinking',
  charging: 'charging',
  working: 'working',
  permission: 'permission',
  question: 'question',
  done: 'done',
  error: 'error',
  aborted: 'aborted',
  compacting: 'compacting',
}

let activePack: SpritePack = DEFAULT_SPRITE_PACK

export function setSpritePack(pack: SpritePack) {
  activePack = pack
}

export function getSpritePack(): SpritePack {
  return activePack
}

export function isValidSpritePack(value: unknown): value is SpritePack {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  if (typeof v.states !== 'object' || v.states === null || !Array.isArray(v.levels)) return false
  const states = v.states as Record<string, unknown>
  if (!Array.isArray(states.idle) || states.idle.length === 0) return false
  return true
}

export function levelOf(agents: number, pack: SpritePack = activePack): number {
  const max = Math.max(1, pack.levels.length)
  return Math.min(max, 1 + Math.max(0, Math.floor(agents)))
}

export function moodLabel(mood: Mood, agents = 0, pack: SpritePack = activePack): string {
  return mood === 'working' || mood === 'charging'
    ? `${MOOD_TEXT[mood]}, level ${levelOf(agents, pack)}`
    : MOOD_TEXT[mood]
}

function resolveFrames(mood: Mood, agents: number, pack: SpritePack): SpriteFrame[] {
  const s = pack.states
  const idle = s.idle ?? DEFAULT_SPRITE_PACK.states.idle!
  const idleBlink = s['idle-blink'] ?? idle
  const typing = s.typing ?? idle
  const question = s.question ?? idle
  const error = s.error ?? idle

  switch (mood) {
    case 'idle':
      return idle.length > 1 ? idle : [idle[0]!, idle[0]!, idle[0]!, idleBlink[0]!]
    case 'typing':
      return typing
    case 'thinking':
      return s.thinking ?? idle
    case 'charging':
      return s.charging ?? typing
    case 'working': {
      const lvl = levelOf(agents, pack)
      return pack.levels[lvl - 1] ?? idle
    }
    case 'permission':
      return s.permission ?? question
    case 'question':
      return question
    case 'done':
      return s.done ?? idle
    case 'error':
      return error
    case 'aborted':
      return s.aborted ?? error
    case 'compacting':
      return s.compacting ?? idleBlink
  }
}

export function frameCount(mood: Mood, agents = 0, pack: SpritePack = activePack): number {
  if (mood === 'working' || mood === 'charging' || mood === 'done' || mood === 'typing') {
    return Math.max(2, resolveFrames(mood, agents, pack).length)
  }
  return Math.max(1, resolveFrames(mood, agents, pack).length)
}

function lightenHex(hex: string, amount = 0.55): string {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  const lr = Math.min(255, Math.round(r + (255 - r) * amount))
  const lg = Math.min(255, Math.round(g + (255 - g) * amount))
  const lb = Math.min(255, Math.round(b + (255 - b) * amount))
  return `#${((1 << 24) + (lr << 16) + (lg << 8) + lb).toString(16).slice(1)}`
}

function rectRuns(rows: (string | null)[][], ox = 0, oy = 0, opacity?: number): string {
  let out = ''
  const opAttr = opacity !== undefined ? ` opacity="${opacity}"` : ''
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y]!
    let x = 0
    while (x < row.length) {
      const col = row[x]
      if (col === null) {
        x++
        continue
      }
      let end = x + 1
      while (end < row.length && row[end] === col) end++
      out += `<rect x="${x + ox}" y="${y + oy}" width="${end - x}" height="1" fill="${col}"${opAttr}/>`
      x = end
    }
  }
  return out
}

function buildAura(sprite: SpriteFrame, pad: number, frame: number, intense: boolean): string {
  const bw = sprite.w + pad * 2
  const bh = sprite.h + pad * 2
  const solid = Array.from({ length: bh }, () => Array<boolean>(bw).fill(false))

  for (let y = 0; y < sprite.h; y++) {
    for (let x = 0; x < sprite.w; x++) {
      if (sprite.px[y * sprite.w + x] !== '.') {
        solid[y + pad]![x + pad] = true
      }
    }
  }

  const inner: (string | null)[][] = Array.from({ length: bh }, () => Array<string | null>(bw).fill(null))
  const outer: (string | null)[][] = Array.from({ length: bh }, () => Array<string | null>(bw).fill(null))
  const innerCol = lightenHex(sprite.aura, 0.58)
  const outerCol = sprite.aura

  const hasNeighbor = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx === 0 && dy === 0) continue
        if (Math.abs(dx) + Math.abs(dy) > r + 1) continue
        if (solid[y + dy]?.[x + dx]) return true
      }
    }
    return false
  }

  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      if (solid[y]![x]) continue
      if (hasNeighbor(x, y, 1)) {
        inner[y]![x] = innerCol
      } else if (hasNeighbor(x, y, 2) && ((x + y + frame) % 2 === 0 || intense)) {
        outer[y]![x] = outerCol
      }
    }
  }

  // Flames rising from the top silhouette
  for (let x = pad; x < bw - pad; x++) {
    let topY = -1
    for (let y = pad; y < bh - pad; y++) {
      if (solid[y]![x]) {
        topY = y
        break
      }
    }
    if (topY > 3 && (x + frame) % 3 === 0) {
      const flameH = intense ? 3 + ((x + frame) % 2) : 2
      for (let f = 1; f <= flameH; f++) {
        const fy = topY - f
        if (fy >= 0) {
          outer[fy]![x] = f === 1 ? innerCol : outerCol
        }
      }
    }
  }

  return rectRuns(outer, 0, 0, intense ? 0.78 : 0.6) + rectRuns(inner, 0, 0, 0.9)
}

function drawLightning(bw: number, bh: number, frame: number): string {
  const c1 = '#e0f7ff'
  const c2 = '#7dd3fc'
  const pts: [number, number, string][] =
    frame % 2 === 0
      ? [
          [4, 10, c1], [3, 12, c2], [5, 13, c1], [4, 15, c2],
          [bw - 5, 16, c1], [bw - 4, 18, c2], [bw - 6, 19, c1], [bw - 5, 21, c2],
        ]
      : [
          [5, 22, c1], [4, 24, c2], [6, 25, c1], [5, 27, c2],
          [bw - 4, 8, c1], [bw - 5, 10, c2], [bw - 3, 11, c1], [bw - 4, 13, c2],
        ]
  return pts
    .filter(([x, y]) => x >= 0 && x < bw && y >= 0 && y < bh)
    .map(([x, y, fill]) => `<rect x="${x}" y="${y}" width="1" height="2" fill="${fill}"/>`)
    .join('')
}

function drawQuestionMark(bw: number, frame: number): string {
  const ox = bw - 8
  const oy = 3 + (frame % 2)
  const y = '#f6b94d'
  const pts = [
    [1, 0], [2, 0], [3, 0],
    [0, 1], [4, 1],
    [3, 2],
    [2, 3],
    [2, 5],
  ]
  return pts.map(([dx, dy]) => `<rect x="${ox + dx!}" y="${oy + dy!}" width="1" height="1" fill="${y}"/>`).join('')
}

function drawSweat(bw: number, frame: number): string {
  const x = bw - 8
  const y = 14 + (frame % 2)
  return `<rect x="${x}" y="${y}" width="1" height="1" fill="#e0f7ff"/><rect x="${x}" y="${y + 1}" width="2" height="2" fill="#7dd3fc"/>`
}

function drawSparkles(bw: number, bh: number, frame: number): string {
  const y1 = '#f6b94d'
  const y2 = '#ffffff'
  const stars: [number, number, string][] =
    frame % 2 === 0
      ? [[6, 7, y1], [bw - 7, 10, y2], [8, bh - 10, y2], [bw - 8, bh - 9, y1]]
      : [[9, 5, y2], [bw - 9, 7, y1], [5, bh - 12, y1], [bw - 6, bh - 13, y2]]
  return stars
    .map(
      ([cx, cy, fill]) =>
        `<rect x="${cx - 1}" y="${cy}" width="3" height="1" fill="${fill}"/><rect x="${cx}" y="${cy - 1}" width="1" height="3" fill="${fill}"/>`,
    )
    .join('')
}

export function svgMascot(mood: Mood, index: number, agents = 0, pack: SpritePack = activePack): string {
  const frames = resolveFrames(mood, agents, pack)
  const sprite = frames[Math.abs(index) % frames.length]!
  const pad = 6
  const bw = sprite.w + pad * 2
  const bh = sprite.h + pad * 2
  const lvl = levelOf(agents, pack)

  // Small jitter / bob per frame
  let dx = 0
  let dy = 0
  if (mood === 'charging') {
    dx = index % 2 === 0 ? -1 : 1
    dy = (index >> 1) % 2 === 0 ? 0 : -1
  } else if (mood === 'working' || mood === 'done') {
    dy = index % 2 === 0 ? 0 : -1
  } else if (mood === 'typing') {
    dx = index % 2 === 0 ? 0 : 1
  }

  // Sprite pixel rows
  const spriteRows: (string | null)[][] = []
  for (let y = 0; y < sprite.h; y++) {
    const row: (string | null)[] = []
    for (let x = 0; x < sprite.w; x++) {
      const ch = sprite.px[y * sprite.w + x]!
      if (ch === '.') {
        row.push(null)
      } else {
        const ci = CHAR_INDEX.get(ch)
        row.push(ci !== undefined ? (sprite.colors[ci] ?? null) : null)
      }
    }
    spriteRows.push(row)
  }

  let layers = ''
  if (mood === 'charging' || mood === 'working') {
    layers += buildAura(sprite, pad, index, mood === 'charging' || lvl >= 2)
  }
  layers += rectRuns(spriteRows, pad + dx, pad + dy)

  if ((mood === 'working' || mood === 'charging') && lvl >= 2) {
    layers += drawLightning(bw, bh, index)
  }
  if (mood === 'typing') {
    layers += drawSweat(bw, index)
  }
  if (mood === 'permission' || mood === 'question') {
    layers += drawQuestionMark(bw, index)
  }
  if (mood === 'done') {
    layers += drawSparkles(bw, bh, index)
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MASCOT_WIDTH}" height="${MASCOT_HEIGHT}" viewBox="0 0 ${bw} ${bh}" shape-rendering="crispEdges">` +
    layers +
    `</svg>`
  )
}
