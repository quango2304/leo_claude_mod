// The pixel dog at the desktop line's left. The desktop draws pictures as SVG
// only, so she's a pixel sprite of colored squares, and the animation is a few
// frames swapped on a timer (features/mascot.ts). Each mood is a picture of the
// dog's head (hooks/dogArt.ts, made from assets/dog/*.png by
// scripts/dog-art.ts); a frame is that picture's shift up or sideways plus a
// few loose pixels (a thought, hearts, zzz) around it.

import type { Mood } from '../types'
import { DOG_ART, DOG_KEYS, DOG_PALETTE } from './dogArt'

export const MOOD_LABEL: Record<Mood, string> = {
  idle: 'dozing',
  typing: 'listening to you type',
  working: 'working',
  done: 'cheering, the turn is done',
}

// The picture sits on a board with room around it: the loose pixels float in
// the left and right margins, the top margin is the dog's jump.
const ART_COLS = DOG_ART.idle[0]!.length
const ART_ROWS = DOG_ART.idle.length
const MARGIN_LEFT = 6
const MARGIN_RIGHT = 9
const MARGIN_TOP = 6
const MARGIN_BOTTOM = 1
const COLS = MARGIN_LEFT + ART_COLS + MARGIN_RIGHT
const ROWS = MARGIN_TOP + ART_ROWS + MARGIN_BOTTOM
// CSS pixels per picture cell.
const PIXEL = 0.8
export const MASCOT_WIDTH = Math.round(COLS * PIXEL)
export const MASCOT_HEIGHT = Math.round(ROWS * PIXEL)

// Colors of the loose pixels, by key.
const DOT_COLORS: Record<string, string> = {
  y: '#f6b94d', // sparkles
  r: '#fb7185', // hearts
  c: '#7dd3fc', // sweat
  z: '#9b72e0', // zzz and the lit dot
  d: '#6b6f85', // dim dots
}

type Dot = [x: number, y: number, color: string]
type Frame = { dx?: number; dy?: number; dots?: Dot[] }

// Loose pixels as board cells; the right margin starts at RIGHT, the left one
// at 0.
const RIGHT = COLS - MARGIN_RIGHT + 1
const shape = (rows: string[], x: number, y: number, color: string): Dot[] =>
  rows.flatMap((row, dy) => [...row].flatMap((ch, dx): Dot[] => (ch === '#' ? [[x + dx, y + dy, color]] : [])))

const HEART = ['.#.#.', '#####', '#####', '.###.', '..#..']
const Z = ['#####', '...#.', '..#..', '.#...', '#####']
const DROP = ['.#.', '###', '###', '###', '.#.']
const PLUS = ['..#..', '..#..', '#####', '..#..', '..#..']

const hearts = (step: number) => [...shape(HEART, RIGHT + 1, 26 - 5 * (step % 4), 'r'), ...shape(HEART, 0, 16 - 3 * ((step + 2) % 4), 'r')]
const sparkle = (step: number) => (step % 2 === 0 ? [...shape(PLUS, 0, 6, 'y'), ...shape(PLUS, RIGHT + 2, 20, 'y')] : [...shape(PLUS, 1, 2, 'y'), ...shape(PLUS, RIGHT + 1, 24, 'y')])
const drop = (fall: number) => shape(DROP, RIGHT + 2, 8 + fall * 4, 'c')
const thought = (lit: number) =>
  [[RIGHT + 3, 26, 2], [RIGHT + 2, 18, 3], [RIGHT, 7, 5]].flatMap(([x, y, size], i) => shape(Array.from({ length: size! }, () => '#'.repeat(size!)), x!, y!, i === lit ? 'z' : 'd'))
const zees = (step: number) => [...shape(Z, RIGHT + 1, 18 - (step % 2), 'z'), ...(step >= 2 ? shape(Z, RIGHT, 8, 'z') : [])]

// Each mood's loop, one frame per FRAME_TICKS of the timer (features/mascot.ts).
export const FRAMES: Record<Mood, Frame[]> = {
  // Dozing: slow breathing, zzz drifting up.
  idle: [0, 1, 2, 3, 4, 5].map((i): Frame => ({ dy: i < 3 ? 0 : 1, dots: zees(i % 4) })),
  // Listening: the dog sways toward the text, a thought brightening dot by dot.
  typing: [0, 1, 2, 3, 4, 5, 6, 7].map((i): Frame => ({ dx: i < 4 ? 0 : 1, dy: i % 4 === 3 ? 1 : 0, dots: thought(i % 4) })),
  // Working hard: bouncing, sparkles and a drop of sweat.
  working: [0, 1, 2, 3, 4, 5].map((i): Frame => ({ dx: [-1, 0, 1, 0, -1, 1][i]!, dy: i % 2, dots: [...sparkle(i), ...(i % 3 === 2 ? drop(i % 2) : [])] })),
  // The turn is done: hops with hearts and sparkles around.
  done: [0, 1, 2, 3, 4, 5, 6, 7].map((i): Frame => ({ dx: i % 4 === 1 ? -1 : i % 4 === 3 ? 1 : 0, dy: [0, -3, -5, -3, 0, -3, -5, -3][i]!, dots: [...hearts(i), ...sparkle(i)] })),
}

// Ticks (features/mascot.ts) each frame of a mood stays: the lively moods step
// fast, a sleeping dog breathes slowly.
export const FRAME_TICKS: Record<Mood, number> = {
  idle: 3,
  typing: 2,
  working: 1,
  done: 1,
}

const COLOR_OF = new Map([...DOG_KEYS].map((key, i) => [key, DOG_PALETTE[i]]))

// The frame on the board: a color per cell, or null.
function boardOf(mood: Mood, frame: Frame) {
  const board: (string | null)[][] = Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => null))

  DOG_ART[mood].forEach((row, y) =>
    [...row].forEach((key, x) => {
      const color = COLOR_OF.get(key)

      if (color !== undefined && board[y + MARGIN_TOP + (frame.dy ?? 0)]?.[x + MARGIN_LEFT + (frame.dx ?? 0)] !== undefined) {
        board[y + MARGIN_TOP + (frame.dy ?? 0)]![x + MARGIN_LEFT + (frame.dx ?? 0)] = color
      }
    }),
  )

  for (const [x, y, key] of frame.dots ?? []) {
    if (board[y]?.[x] !== undefined) {
      board[y]![x] = DOT_COLORS[key]!
    }
  }

  return board
}

// One frame as an SVG, in cell units (an integer a cell, scaled through
// width and height) with one path a color, which keeps it small (the desktop
// takes 131072 characters at most); transparent where there is no pixel.
export function svgMascot(mood: Mood, index: number) {
  const frames = FRAMES[mood]
  const paths = new Map<string, string[]>()

  boardOf(mood, frames[index % frames.length]!).forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const color = row[x]
      let end = x

      while (row[end + 1] === color) {
        end += 1
      }

      if (color) {
        paths.set(color, [...(paths.get(color) ?? []), `M${x} ${y}h${end - x + 1}v1h-${end - x + 1}z`])
      }

      x = end + 1
    }
  })

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MASCOT_WIDTH}" height="${MASCOT_HEIGHT}" viewBox="0 0 ${COLS} ${ROWS}" shape-rendering="crispEdges">` +
    [...paths].map(([color, d]) => `<path fill="${color}" d="${d.join('')}"/>`).join('') +
    `</svg>`
  )
}
