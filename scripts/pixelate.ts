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
// Magenta is keyed out wherever it shows (the art must not use it or purple
// itself). Art drawn on another flat color loses it from the corner inward.
const key = (path: string) => {
  const [r, g, b] = magick([path, '-format', '%[fx:p{0,0}.r] %[fx:p{0,0}.g] %[fx:p{0,0}.b]', 'info:']).split(' ').map(Number) as [number, number, number]

  return r > 0.8 && g < 0.2 && b > 0.8
    ? ['-alpha', 'set', '-fuzz', '42%', '-transparent', '#FF00FF']
    : ['-alpha', 'set', '-fuzz', '8%', '-fill', 'none', '-floodfill', '+0+0', `rgb(${[r, g, b].map(c => Math.round(c * 255))})`]
}
const images = readdirSync(from).filter(f => /\.(png|jpe?g|webp)$/i.test(f))

let [left, top, right, bottom] = [Infinity, Infinity, 0, 0]
for (const file of images) {
  const box = magick([join(from, file), ...key(join(from, file)), '-format', '%@', 'info:'])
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
    join(from, file), ...key(join(from, file)),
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

// A second frame (<name>-b) keeps the first one's picture but for the mouth,
// so nothing else flickers as the two take turns.
for (const file of images) {
  const { name } = parse(file)
  if (!name.endsWith('-b')) continue

  const first = join(to, `${name.slice(0, -2)}.png`)
  const second = join(to, `${name}.png`)
  const [w, h, x, y] = magick([first, '-format', '%@', 'info:']).split(/[x+]/).map(Number) as [number, number, number, number]
  const [mw, mh] = [Math.round(w * 0.44), Math.round(h * 0.37)]
  const [mx, my] = [x + Math.round(w * 0.28), y + Math.round(h * 0.55)]
  magick([first, '(', second, '-crop', `${mw}x${mh}+${mx}+${my}`, '+repage', ')', '-geometry', `+${mx}+${my}`, '-compose', 'copy', '-composite', `PNG32:${second}`])
}

console.log(`Wrote ${images.length} sprites to ${to}`)
