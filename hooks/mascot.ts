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

export const MASCOT_WIDTH = 65
export const MASCOT_HEIGHT = 65

// Timer ticks (200 ms, features/mascot.ts) each animation frame stays.
export const FRAME_TICKS: Record<Mood, number> = {
  idle: 2,
  typing: 1,
  thinking: 2,
  charging: 1,
  working: 1,
  permission: 3,
  question: 3,
  done: 1,
  error: 2,
  aborted: 2,
  compacting: 2,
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

// A pack is usable when every frame decodes: sizes, a pixel string of the
// right length, and a palette.
const isFrame = (f: unknown): boolean => {
  if (typeof f !== 'object' || f === null) return false
  const s = f as Record<string, unknown>
  return (
    typeof s.w === 'number' && typeof s.h === 'number' && s.w > 0 && s.h > 0 &&
    typeof s.px === 'string' && s.px.length === s.w * s.h &&
    Array.isArray(s.colors) && s.colors.every(c => typeof c === 'string')
  )
}

export function isValidSpritePack(value: unknown): value is SpritePack {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  if (typeof v.states !== 'object' || v.states === null || !Array.isArray(v.levels)) return false
  const states = v.states as Record<string, unknown>
  if (!Array.isArray(states.idle) || states.idle.length === 0) return false
  const lists = [...Object.values(states), ...v.levels]
  return lists.every(list => Array.isArray(list) && list.length > 0 && list.every(isFrame))
}

export function levelOf(agents: number, pack: SpritePack = activePack): number {
  const max = Math.max(1, pack.levels.length)
  return Math.min(max, 1 + Math.max(0, Math.floor(agents)))
}

export function moodLabel(mood: Mood, agents = 0, pack: SpritePack = activePack, levelOverride?: number): string {
  const lvl = levelOverride !== undefined ? levelOverride : (mood === 'working' || mood === 'charging' ? levelOf(agents, pack) : 0)
  return lvl > 0 && (mood === 'working' || mood === 'charging')
    ? `${MOOD_TEXT[mood]}, level ${lvl}`
    : MOOD_TEXT[mood]
}

// The sprites a mood shows, falling back to the nearest state the pack has.
function resolveFrames(mood: Mood, agents: number, pack: SpritePack): SpriteFrame[] {
  const s = pack.states
  const idle = s.idle ?? DEFAULT_SPRITE_PACK.states.idle!
  const typing = s.typing ?? idle
  const question = s.question ?? idle
  const error = s.error ?? idle

  switch (mood) {
    case 'idle':
      return idle
    case 'typing':
      return typing
    case 'thinking':
      return s.thinking ?? idle
    case 'charging':
      return s.charging ?? typing
    case 'working':
      return pack.levels[levelOf(agents, pack) - 1] ?? idle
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
      return s.compacting ?? s['idle-blink'] ?? idle
  }
}

// Each mood's animation: how many frames its loop has, and how the sprite
// moves in each (dx, dy in sprite pixels; up and down only, as a sideways
// shake reads as jitter at this size). A pack's own extra frames
// (`<state>-b.png`) alternate every two of these.
type Motion = { frames: number; dx?: number[]; dy?: number[] }
const MOTION: Record<Mood, Motion> = {
  idle: { frames: 10, dy: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1] },
  typing: { frames: 4, dy: [0, 1, 1, 0] },
  thinking: { frames: 6, dy: [0, 0, 0, -1, -1, -1] },
  charging: { frames: 6, dy: [0, -1, 0, -1, -1, -1] },
  working: { frames: 6, dy: [0, 0, -1, -1, -1, 0] },
  permission: { frames: 4 },
  question: { frames: 4 },
  done: { frames: 6, dy: [0, -2, -3, -2, 0, 0] },
  error: { frames: 6, dy: [0, 0, 0, 1, 1, 1] },
  aborted: { frames: 4, dy: [-2, -1, 0, 0] },
  compacting: { frames: 6, dy: [0, -1, -1, -1, 0, 0] },
}

export function frameCount(mood: Mood, agents = 0, pack: SpritePack = activePack): number {
  return Math.max(MOTION[mood].frames, resolveFrames(mood, agents, pack).length * 2)
}

function spriteAt(mood: Mood, frames: SpriteFrame[], index: number, pack: SpritePack): SpriteFrame {
  const count = frameCount(mood, 0, pack)

  // Resting blinks on the loop's last frame.
  if (mood === 'idle' && index % count === count - 1 && pack.states['idle-blink'] !== undefined) {
    return pack.states['idle-blink'][0]!
  }

  return frames[Math.floor(Math.abs(index) / 2) % frames.length]!
}

const hexRgb = (hex: string): [number, number, number] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const luminance = ([r, g, b]: [number, number, number]) => 0.299 * r + 0.587 * g + 0.114 * b

function lightenHex(hex: string, amount = 0.55): string {
  const [r, g, b] = hexRgb(hex)
  const lift = (v: number) => Math.min(255, Math.round(v + (255 - v) * amount))
  return `#${((1 << 24) + (lift(r) << 16) + (lift(g) << 8) + lift(b)).toString(16).slice(1)}`
}

// What a sprite works out to once: its aura color (the hair's strongest
// color, from the top of the head) and whether it is dark overall.
type Look = { aura: string; isDark: boolean }
const looks = new WeakMap<SpriteFrame, Look>()

function lookOf(sprite: SpriteFrame): Look {
  const known = looks.get(sprite)
  if (known !== undefined) return known

  const top = Math.max(1, Math.floor(sprite.h * 0.45))
  const score = new Map<string, number>()
  let lit = 0
  let count = 0

  for (let i = 0; i < sprite.px.length; i++) {
    const ci = CHAR_INDEX.get(sprite.px[i]!)
    const hex = ci === undefined ? undefined : sprite.colors[ci]
    if (hex === undefined) continue
    const rgb = hexRgb(hex)
    lit += luminance(rgb)
    count += 1
    if (Math.floor(i / sprite.w) >= top) continue
    const max = Math.max(...rgb)
    const sat = max === 0 ? 0 : (max - Math.min(...rgb)) / max
    if (max >= 110 && sat >= 0.3) {
      score.set(hex, (score.get(hex) ?? 0) + sat * (max / 255))
    }
  }

  const best = [...score].sort((a, b) => b[1] - a[1])[0]?.[0]
  const look = { aura: best ?? sprite.aura ?? '#ffffff', isDark: count > 0 && lit / count < 100 }
  looks.set(sprite, look)
  return look
}

// The box every frame of a pack fits in, so the transparent margin around
// the head is cut off and the head draws as large as the space allows, and
// changing state never shifts it.
type Box = { x: number; y: number; w: number; h: number }
const boxes = new WeakMap<SpritePack, Box>()

function boxOf(pack: SpritePack): Box {
  const known = boxes.get(pack)
  if (known !== undefined) return known

  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const frame of [...Object.values(pack.states), ...pack.levels].flat()) {
    for (let i = 0; i < frame.px.length; i++) {
      if (frame.px[i] === '.') continue
      const [x, y] = [i % frame.w, Math.floor(i / frame.w)]
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    }
  }

  const box = x1 < x0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
  boxes.set(pack, box)
  return box
}

type Cells = (string | null)[][]
const grid = (w: number, h: number): Cells => Array.from({ length: h }, () => Array<string | null>(w).fill(null))

function rectRuns(rows: Cells, opacity?: number): string {
  let out = ''
  const opAttr = opacity !== undefined ? ` opacity="${opacity}"` : ''
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y]!
    let x = 0
    while (x < row.length) {
      const col = row[x]
      if (col === null || col === undefined) {
        x++
        continue
      }
      let end = x + 1
      while (end < row.length && row[end] === col) end++
      out += `<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${col}"${opAttr}/>`
      x = end
    }
  }
  return out
}

const dot = (x: number, y: number, fill: string, w = 1, h = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`

// Cells next to the sprite's outline (within `reach`), for the aura and the
// rim; `solid` marks the sprite's own cells on the board.
function ring(solid: boolean[][], x: number, y: number, reach: number) {
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if ((dx !== 0 || dy !== 0) && Math.abs(dx) + Math.abs(dy) <= reach + 1 && solid[y + dy]?.[x + dx]) return true
    }
  }
  return false
}

// How far each empty cell is from the sprite, measured with the distance
// upward counted short, so the glow stands taller over the head than at the
// sides, like a flame.
const REACH = 6

function fieldOf(solid: boolean[][]): Float32Array {
  const bh = solid.length
  const bw = solid[0]!.length
  const field = new Float32Array(bw * bh).fill(Infinity)
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      if (!solid[y]![x]) continue
      for (let dy = -REACH; dy <= REACH; dy++) {
        for (let dx = -REACH; dx <= REACH; dx++) {
          const [cx, cy] = [x + dx, y + dy]
          if (cx < 0 || cy < 0 || cx >= bw || cy >= bh) continue
          const d = Math.hypot(dx, dy < 0 ? dy * 0.55 : dy * 1.3)
          if (d < field[cy * bw + cx]!) field[cy * bw + cx] = d
        }
      }
    }
  }
  return field
}

// The aura, in three layers from the sprite out: a bright edge, the level's
// color, and a faint outer glow. Tongues of flame rise over the head and
// travel across it frame by frame, and the whole aura swells and settles.
// `strength` 0 is a thin flickering glow (straining, gathering), 1 the full
// aura (powered up).
function drawAura(solid: boolean[][], color: string, frame: number, strength: 0 | 1): string {
  const bh = solid.length
  const bw = solid[0]!.length
  const field = fieldOf(solid)
  const edge = grid(bw, bh)
  const body = grid(bw, bh)
  const glow = grid(bw, bh)
  const light = lightenHex(color, 0.6)
  const tops = Array.from({ length: bw }, (_, x) => solid.findIndex(row => row[x]))
  const head = tops.filter(t => t >= 0)
  const crown = head.length > 0 ? Math.min(...head) : 0

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const d = field[y * bw + x]!
      if (solid[y]![x] || d === Infinity) continue

      if (strength === 0) {
        if (d <= 1.5 && (frame + x + y) % 4 !== 0) edge[y]![x] = light
        continue
      }

      // Above the head, a tongue of flame where the wave crests: tall where
      // sin peaks, moving one way across the head as the frames go.
      const above = tops[x]! >= 0 ? y < tops[x]! : y < crown
      const wave = Math.max(0, Math.sin(x * 0.75 - frame * 1.1)) ** 2
      const swell = frame % 4 < 2 ? 0.6 : 0
      const reach = 2.6 + swell + (above ? wave * 4.2 : 0)

      if (d <= 1.4) edge[y]![x] = light
      else if (d <= reach * 0.75) body[y]![x] = color
      else if (d <= reach) glow[y]![x] = color
    }
  }

  return rectRuns(glow, 0.5) + rectRuns(body, 0.85) + rectRuns(edge, strength === 1 ? 0.95 : 0.6)
}

// A thin light rim around a dark sprite, so dark hair and outlines don't sink
// into the app's dark background.
function drawRim(solid: boolean[][]): string {
  const rim = grid(solid[0]!.length, solid.length)
  solid.forEach((row, y) => row.forEach((isSolid, x) => {
    const touches = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solid[y + dy!]?.[x + dx!] === true)
    if (!isSolid && touches) rim[y]![x] = '#e9e4f5'
  }))
  return rectRuns(rim, 0.55)
}

// Lightning crackling at the sides, switching sides each frame.
function drawLightning(bw: number, bh: number, frame: number): string {
  const bolt = (x: number, y: number, flip: number) =>
    [[0, 0], [1, 1], [0, 2], [1, 3], [0, 4], [1, 5]].map(([dx, dy], i) => dot(x + dx! * flip, y + dy!, i % 2 === 0 ? '#e0f7ff' : '#7dd3fc')).join('')
  const ys = [Math.round(bh * 0.2), Math.round(bh * 0.45), Math.round(bh * 0.65)]
  return frame % 2 === 0
    ? bolt(1, ys[frame % 3]!, 1) + bolt(bw - 2, ys[(frame + 1) % 3]!, -1)
    : bolt(2, ys[(frame + 2) % 3]!, 1) + bolt(bw - 3, ys[frame % 3]!, -1)
}

function drawQuestionMark(bw: number, frame: number): string {
  const [ox, oy] = [bw - 6, 1 + (frame % 2)]
  return [[1, 0], [2, 0], [3, 0], [0, 1], [4, 1], [3, 2], [2, 3], [2, 5]].map(([dx, dy]) => dot(ox + dx!, oy + dy!, '#f6b94d')).join('')
}

function drawExclamation(bw: number, frame: number): string {
  const [ox, oy] = [bw - 4, 1 + (frame === 0 ? 0 : 1)]
  return dot(ox, oy, '#ff5d5d', 2, 4) + dot(ox, oy + 5, '#ff5d5d', 2, 2)
}

function drawSweat(bw: number, bh: number, frame: number): string {
  const [x, y] = [bw - 5, Math.round(bh * 0.3) + (frame % 3)]
  return dot(x, y, '#e0f7ff') + dot(x, y + 1, '#7dd3fc', 2, 2)
}

function drawSparkles(bw: number, bh: number, frame: number): string {
  const stars: [number, number, string][] =
    frame % 2 === 0
      ? [[3, 4, '#f6b94d'], [bw - 4, 7, '#ffffff'], [4, bh - 8, '#ffffff'], [bw - 4, bh - 7, '#f6b94d']]
      : [[6, 2, '#ffffff'], [bw - 6, 4, '#f6b94d'], [2, bh - 11, '#f6b94d'], [bw - 3, bh - 11, '#ffffff']]
  return stars.map(([cx, cy, fill]) => dot(cx - 1, cy, fill, 3, 1) + dot(cx, cy - 1, fill, 1, 3)).join('')
}

// Three dots rising to the top right, lit one after another.
function drawThought(bw: number, frame: number): string {
  return [[bw - 9, 6, 1], [bw - 6, 3, 2], [bw - 3, 0, 2]]
    .map(([x, y, size], i) => dot(x!, y!, i === frame % 3 ? '#c4b5fd' : '#6b6f85', size!, size!))
    .join('')
}

// Stars circling over the head.
function drawDizzy(bw: number, top: number, frame: number): string {
  return [0, 1, 2]
    .map(i => {
      const a = ((frame + i * 2) / 6) * Math.PI * 2
      return dot(Math.round(bw / 2 + Math.cos(a) * bw * 0.3), Math.max(0, Math.round(top + Math.sin(a) * 2)), i === 0 ? '#ffffff' : '#f6b94d', 2, 2)
    })
    .join('')
}

// Motes drawn in from the corners toward the head, like being gathered up.
function drawGather(bw: number, bh: number, frame: number): string {
  const t = 1 - (frame % 3) / 3
  const [cx, cy] = [bw / 2, bh / 2]
  return [[0, 0], [bw - 1, 0], [0, bh - 1], [bw - 1, bh - 1]]
    .map(([x, y]) => dot(Math.round(cx + (x! - cx) * t * 0.95), Math.round(cy + (y! - cy) * t * 0.95), '#c4b5fd'))
    .join('')
}

// Sparks rising through the aura from level 3 up, more of them the higher
// the level: each climbs from the chin past the top of the head, a few
// cells a frame, and starts again.
export const SPARK_LEVEL = 3
const SPARK_WHITE = '#fffdf5'

function drawSparks(solid: boolean[][], color: string, level: number, frame: number): string {
  const bh = solid.length
  const bw = solid[0]!.length
  const count = Math.min(14, 6 + 2 * (level - SPARK_LEVEL))
  const span = bh - 3
  const light = lightenHex(color, 0.5)
  let out = ''

  for (let i = 0; i < count; i++) {
    // Up the sides of the aura, alternating left and right, a few columns in.
    const inset = 1 + ((i * 5) % (PAD + 1))
    const x = i % 2 === 0 ? inset : bw - 1 - inset
    const y = bh - 3 - ((frame * 3 + i * 9) % span)
    const tail: [number, string, number][] = [[0, i % 3 === 0 ? SPARK_WHITE : light, 1], [1, light, 0.7], [2, light, 0.35]]

    for (const [dy, fill, opacity] of tail) {
      // Over the aura, never over the figure itself.
      if (solid[y + dy]?.[x] === false) out += `<rect x="${x}" y="${y + dy}" width="1" height="1" fill="${fill}"${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`
    }
  }

  return out
}

// Find the chin row (bottom-most solid pixel in the central face band) so
// expressions align even when long hair (e.g. SSJ3) hangs below the chin.
function chinOf(sprite: SpriteFrame): { cx: number; chinY: number } {
  const x0 = Math.floor(sprite.w * 0.35)
  const x1 = Math.ceil(sprite.w * 0.65)
  let chinY = sprite.h - 1
  for (let y = sprite.h - 1; y >= 0; y--) {
    let found = false
    for (let x = x0; x <= x1; x++) {
      if (sprite.px[y * sprite.w + x] !== '.') {
        found = true
        break
      }
    }
    if (found) {
      chinY = y
      break
    }
  }
  return { cx: Math.floor(sprite.w / 2), chinY }
}

// Overlay the facial expression from `exprSprite` onto the transformed hair/head
// of `levelSprite`, keeping the transformation's silhouette and hair color.
function composeTransformed(levelSprite: SpriteFrame, exprSprite: SpriteFrame): SpriteFrame {
  const lc = chinOf(levelSprite)
  const ec = chinOf(exprSprite)
  const dx = lc.cx - ec.cx
  const dy = lc.chinY - ec.chinY
  const palette = [...levelSprite.colors]
  const colorToChar = new Map<string, string>(palette.map((c, i) => [c, ALPHABET[i]!]))
  const chars = [...levelSprite.px]

  for (let y = ec.chinY - 12; y <= ec.chinY - 1; y++) {
    for (let x = ec.cx - 6; x <= ec.cx + 6; x++) {
      const nx = x + dx
      const ny = y + dy
      if (x < 0 || x >= exprSprite.w || y < 0 || y >= exprSprite.h) continue
      if (nx < 0 || nx >= levelSprite.w || ny < 0 || ny >= levelSprite.h) continue
      const ch = exprSprite.px[y * exprSprite.w + x]!
      if (ch === '.' || levelSprite.px[ny * levelSprite.w + nx] === '.') continue
      const ci = CHAR_INDEX.get(ch)
      const hex = ci === undefined ? undefined : exprSprite.colors[ci]
      if (!hex) continue
      // Skip dark hair bangs at the top of the expression window
      const r = parseInt(hex.slice(1, 3), 16)
      const g = parseInt(hex.slice(3, 5), 16)
      const b = parseInt(hex.slice(5, 7), 16)
      if (y < ec.chinY - 9 && Math.max(r, g, b) < 45) continue

      let outCh = colorToChar.get(hex)
      if (outCh === undefined && palette.length < ALPHABET.length) {
        outCh = ALPHABET[palette.length]!
        palette.push(hex)
        colorToChar.set(hex, outCh)
      }
      if (outCh !== undefined) {
        chars[ny * levelSprite.w + nx] = outCh
      }
    }
  }

  return { ...levelSprite, colors: palette, px: chars.join('') }
}

// Room around the head for the aura, flames, lightning and marks.
const PAD = 6

// One frame as an SVG: the pack's sprite for the mood, cropped to the pack's
// box, moved by the mood's motion, with its aura (or a light rim when it is
// dark) behind and its marks in front. `agents` is how many subagents run:
// the working level. Level 1 crackles like level 2; from level 3 sparks rise
// through the aura.
export function svgMascot(mood: Mood, index: number, agents = 0, pack: SpritePack = activePack, levelOverride?: number): string {
  const level = levelOverride !== undefined ? levelOverride : levelOf(agents, pack)
  const powered = level > 0 && (levelOverride !== undefined || mood === 'working' || mood === 'charging')
  const frames = resolveFrames(mood, agents, pack)
  const exprSprite = spriteAt(mood, frames, index, pack)
  const levelFrames = powered ? (pack.levels[level - 1] ?? frames) : frames
  const levelSprite = spriteAt(mood, levelFrames, index, pack)
  const sprite = powered && mood !== 'working' ? composeTransformed(levelSprite, exprSprite) : (powered ? levelSprite : exprSprite)

  const box = boxOf(pack)
  const bw = box.w + PAD * 2
  const bh = box.h + PAD * 2
  const motion = MOTION[mood]
  const step = Math.abs(index) % motion.frames
  const dx = motion.dx?.[step] ?? 0
  const dy = motion.dy?.[step] ?? 0
  const target = powered ? (pack.levels[level - 1]?.[0] ?? levelSprite) : sprite

  const cells = grid(bw, bh)
  const solid = Array.from({ length: bh }, () => Array<boolean>(bw).fill(false))
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const [sx, sy] = [x + box.x, y + box.y]
      if (sx >= sprite.w || sy >= sprite.h) continue
      const ci = CHAR_INDEX.get(sprite.px[sy * sprite.w + sx]!)
      const fill = ci === undefined ? undefined : sprite.colors[ci]
      const [bx, by] = [x + PAD + dx, y + PAD + dy]
      if (fill !== undefined && cells[by]?.[bx] !== undefined) {
        cells[by]![bx] = fill
        solid[by]![bx] = true
      }
    }
  }

  let behind = ''
  if (powered) {
    behind = drawAura(solid, lookOf(target).aura, index, mood === 'charging' && step < 2 ? 0 : 1)
  } else if (mood === 'typing' || mood === 'compacting') {
    behind = drawAura(solid, '#ffffff', index, 0)
  }
  if (lookOf(sprite).isDark && behind === '') {
    behind = drawRim(solid)
  }

  let front = ''
  if (powered && level >= SPARK_LEVEL && !(mood === 'charging' && step < 2)) {
    front += drawSparks(solid, lookOf(target).aura, level, index)
  }
  if (powered && !(mood === 'charging' && step < 2)) front += drawLightning(bw, bh, index)
  if (mood === 'typing') front += drawSweat(bw, bh, index)
  if (mood === 'thinking') front += drawThought(bw, index)
  if (mood === 'permission' || mood === 'question') front += drawQuestionMark(bw, index)
  if (mood === 'done') front += drawSparkles(bw, bh, index)
  if (mood === 'error') front += drawDizzy(bw, PAD - 2, index)
  if (mood === 'aborted') front += drawExclamation(bw, step) + drawSweat(bw, bh, step)
  if (mood === 'compacting') front += drawGather(bw, bh, index)

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MASCOT_WIDTH}" height="${MASCOT_HEIGHT}" viewBox="0 0 ${bw} ${bh}" shape-rendering="crispEdges">` +
    behind +
    rectRuns(cells) +
    front +
    `</svg>`
  )
}
