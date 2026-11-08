// Turns the dog's pixel art (assets/dog/<mood>.png, 64×64, transparent
// background) into hooks/dogArt.ts: a palette and, per mood, rows of palette
// keys that hooks/mascot.ts draws as SVG (the desktop draws only SVG). Run it
// with `bun scripts/dog-art.ts` after changing a picture.
//
// The pictures were made with an AI reference (see assets/dog/README.md) and
// Pixellab; this script only reads the PNGs, so it needs no token and no
// network. Nothing else decodes PNGs here, so a small decoder is included
// (8-bit RGBA or RGB, not interlaced: what Pixellab and Pillow write).
import { inflateSync } from 'node:zlib'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const MOODS = ['idle', 'typing', 'working', 'done'] as const

// Rows of the 64×64 picture from this one down are cut off: the collar's bone
// tag, a few stray pixels that only make the dog taller on the line.
const CUT_FROM_ROW = 55
// Palette keys; '.' is the transparent cell. More colors than keys get
// merged: the rarest into its nearest neighbor.
const KEYS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#%&*+-/:;<=>?@'

type Pixel = [r: number, g: number, b: number] | null
type Picture = { width: number; height: number; pixels: Pixel[][] }

function decodePng(bytes: Uint8Array): Picture {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 8
  let width = 0
  let height = 0
  let channels = 0
  const parts: Uint8Array[] = []

  while (pos < bytes.length) {
    const length = view.getUint32(pos)
    const type = String.fromCharCode(...bytes.slice(pos + 4, pos + 8))
    const data = bytes.slice(pos + 8, pos + 8 + length)

    if (type === 'IHDR') {
      const head = new DataView(data.buffer, data.byteOffset, data.byteLength)
      width = head.getUint32(0)
      height = head.getUint32(4)
      const [depth, color, , , interlace] = [data[8], data[9], data[10], data[11], data[12]]

      if (depth !== 8 || interlace !== 0 || (color !== 6 && color !== 2)) {
        throw new Error(`unsupported PNG (depth ${depth}, color type ${color}, interlace ${interlace}); save it as 8-bit RGBA`)
      }

      channels = color === 6 ? 4 : 3
    } else if (type === 'IDAT') {
      parts.push(data)
    }

    pos += 12 + length
  }

  const raw = inflateSync(Buffer.concat(parts))
  const stride = width * channels
  const out = new Uint8Array(height * stride)

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!

    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i]!
      const left = i >= channels ? out[y * stride + i - channels]! : 0
      const up = y > 0 ? out[(y - 1) * stride + i]! : 0
      const upLeft = y > 0 && i >= channels ? out[(y - 1) * stride + i - channels]! : 0
      const paeth = () => {
        const p = left + up - upLeft
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)]

        return pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      }

      out[y * stride + i] = (x + [0, left, up, (left + up) >> 1, paeth()][filter]!) & 255
    }
  }

  const pixels = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x): Pixel => {
      const at = y * stride + x * channels

      return channels === 3 || out[at + 3]! >= 128 ? [out[at]!, out[at + 1]!, out[at + 2]!] : null
    }),
  )

  return { width, height, pixels }
}

const hex = ([r, g, b]: [number, number, number]) => `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`
const distance = (a: number[], b: number[]) => (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2 + (a[2]! - b[2]!) ** 2

const pictures = await Promise.all(MOODS.map(async mood => decodePng(new Uint8Array(await Bun.file(join(ROOT, 'assets', 'dog', `${mood}.png`)).arrayBuffer()))))

// The box all four moods share, so the dog doesn't jump when the mood changes.
let [left, top, right, bottom] = [Infinity, Infinity, -1, -1]

for (const { pixels } of pictures) {
  pixels.slice(0, CUT_FROM_ROW).forEach((row, y) =>
    row.forEach((pixel, x) => {
      if (pixel) {
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
    }),
  )
}

// Count each color, then fold the rarest into the nearest until the palette fits.
const counts = new Map<string, number>()
const rgbOf = new Map<string, [number, number, number]>()

for (const { pixels } of pictures) {
  for (const row of pixels.slice(top, bottom + 1)) {
    for (const pixel of row.slice(left, right + 1)) {
      if (pixel) {
        const key = hex(pixel)
        counts.set(key, (counts.get(key) ?? 0) + 1)
        rgbOf.set(key, pixel)
      }
    }
  }
}

const merged = new Map<string, string>([...counts.keys()].map(key => [key, key]))
const alive = new Set(counts.keys())

// The generator leaves a few levels of noise (#eeb55d, #f0b55b, #efb765 for one
// fur); colors this close are one color, which also keeps the SVG small.
const SAME_COLOR = 300

const nearestTo = (color: string) =>
  [...alive].filter(other => other !== color).sort((a, b) => distance(rgbOf.get(a)!, rgbOf.get(color)!) - distance(rgbOf.get(b)!, rgbOf.get(color)!))[0]!

while (alive.size > KEYS.length || [...alive].some(color => distance(rgbOf.get(color)!, rgbOf.get(nearestTo(color))!) <= SAME_COLOR && counts.get(nearestTo(color))! >= counts.get(color)!)) {
  const crowded = alive.size > KEYS.length
  const rarest = [...alive]
    .filter(color => crowded || (distance(rgbOf.get(color)!, rgbOf.get(nearestTo(color))!) <= SAME_COLOR && counts.get(nearestTo(color))! >= counts.get(color)!))
    .sort((a, b) => counts.get(a)! - counts.get(b)!)[0]!
  const nearest = nearestTo(rarest)
  alive.delete(rarest)
  counts.set(nearest, counts.get(nearest)! + counts.get(rarest)!)

  for (const [from, to] of merged) {
    if (to === rarest) {
      merged.set(from, nearest)
    }
  }
}

const palette = [...alive].sort((a, b) => counts.get(b)! - counts.get(a)!)
const keyOf = new Map(palette.map((color, i) => [color, KEYS[i]!]))

const rows = pictures.map(({ pixels }) =>
  pixels.slice(top, bottom + 1).map(row =>
    row
      .slice(left, right + 1)
      .map(pixel => (pixel ? keyOf.get(merged.get(hex(pixel))!)! : '.'))
      .join(''),
  ),
)

const body =
  `// Generated by scripts/dog-art.ts from assets/dog/*.png; don't edit it by hand.\n` +
  `// ${right - left + 1}×${bottom - top + 1} cells per mood, ${palette.length} colors. A cell is the\n` +
  `// palette key at its place in DOG_KEYS, or '.' for no pixel.\n\n` +
  `import type { Mood } from '../types'\n\n` +
  `export const DOG_KEYS = ${JSON.stringify(KEYS)}\n\n` +
  `export const DOG_PALETTE = ${JSON.stringify(palette)}\n\n` +
  `export const DOG_ART: Record<Mood, string[]> = {\n` +
  MOODS.map((mood, i) => `  ${mood}: [\n${rows[i]!.map(row => `    '${row}',`).join('\n')}\n  ],\n`).join('') +
  `}\n`

await Bun.write(join(ROOT, 'hooks', 'dogArt.ts'), body)
console.log(`wrote hooks/dogArt.ts: ${right - left + 1}×${bottom - top + 1} cells, ${palette.length} colors`)
