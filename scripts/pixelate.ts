// Turns generated art (a big image on a flat magenta background) into the
// 48x48 transparent PNGs a sprite pack is built from. All images share one
// crop, so the head keeps its place from one state to the next. Needs
// ImageMagick (`magick`).
//
// Usage:
//   node scripts/pixelate.ts <raw-folder> assets/<name>

import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync } from 'node:fs'
import { join, parse } from 'node:path'

const SIZE = 48

const [from, to] = process.argv.slice(2)
if (!from || !to) {
  console.error('Usage: node scripts/pixelate.ts <raw-folder> <out-folder>')
  process.exit(1)
}

const magick = (args: string[]) => execFileSync('magick', args, { encoding: 'utf8' })
// The art must not use magenta or purple itself.
const key = ['-alpha', 'set', '-fuzz', '42%', '-transparent', '#FF00FF']
const images = readdirSync(from).filter(f => /\.(png|jpe?g|webp)$/i.test(f))

let [left, top, right, bottom] = [Infinity, Infinity, 0, 0]
for (const file of images) {
  const box = magick([join(from, file), ...key, '-format', '%@', 'info:'])
  const [w, h, x, y] = box.split(/[x+]/).map(Number) as [number, number, number, number]
  left = Math.min(left, x)
  top = Math.min(top, y)
  right = Math.max(right, x + w)
  bottom = Math.max(bottom, y + h)
}

// The smallest square around every image's figure.
const side = Math.max(right - left, bottom - top)
const x = Math.round((left + right - side) / 2)
const y = Math.round((top + bottom - side) / 2)

mkdirSync(to, { recursive: true })
for (const file of images) {
  magick([
    join(from, file), ...key,
    '-background', 'none', '-extent', `${side}x${side}${x < 0 ? x : `+${x}`}${y < 0 ? y : `+${y}`}`,
    '-filter', 'point', '-resize', `${SIZE}x${SIZE}`,
    '-channel', 'A', '-threshold', '50%', '+channel',
    // The background bleeds into the outline: purple pixels go dark.
    '-channel', 'RGB', '-fx', '(u.g < 0.5 * min(u.r, u.b) && u.b > 0.12) ? u.g : u', '+channel',
    // JPEG noise gives hundreds of shades; a sprite holds fewer.
    '+dither', '-colors', '48',
    `PNG32:${join(to, `${parse(file).name}.png`)}`,
  ])
}

console.log(`Wrote ${images.length} sprites to ${to}`)
