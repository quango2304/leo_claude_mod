// Converts a folder of PNG sprites into ~/.claude/leo-mods/sprites.json (or a
// TypeScript module with `--ts <out.ts>`). Uses only Node built-ins.
//
// Usage:
//   node scripts/sprites.ts <png-folder>
//   node scripts/sprites.ts <png-folder> --ts hooks/defaultSprites.ts
//   node scripts/sprites.ts assets/<name> --out assets/<name>/pack.json

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'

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

const BASE_STATES = [
  'idle',
  'idle-blink',
  'typing',
  'thinking',
  'charging',
  'permission',
  'question',
  'done',
  'error',
  'aborted',
  'compacting',
] as const

// Safe single-character palette alphabet (excludes '.' which means transparent).
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+,-/:;<=>?@[]^_{|}~'

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function decodePng(buf: Buffer): { w: number; h: number; rgba: Uint8Array } {
  const sig = '89504e470d0a1a0a'
  if (buf.subarray(0, 8).toString('hex') !== sig) {
    throw new Error('Not a valid PNG file')
  }

  let w = 0
  let h = 0
  let bitDepth = 0
  let colorType = 0
  let palette: Uint8Array | null = null
  let trns: Uint8Array | null = null
  const idatChunks: Buffer[] = []

  let off = 8
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.subarray(off + 4, off + 8).toString('ascii')
    const data = buf.subarray(off + 8, off + 8 + len)
    off += 12 + len

    if (type === 'IHDR') {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
      bitDepth = data[8]!
      colorType = data[9]!
      const interlace = data[12]!
      if (bitDepth !== 8) throw new Error(`Unsupported PNG bit depth: ${bitDepth} (expected 8)`)
      if (interlace !== 0) throw new Error('Interlaced PNGs are not supported')
    } else if (type === 'PLTE') {
      palette = new Uint8Array(data)
    } else if (type === 'tRNS') {
      trns = new Uint8Array(data)
    } else if (type === 'IDAT') {
      idatChunks.push(data)
    } else if (type === 'IEND') {
      break
    }
  }

  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0
  if (bpp === 0) throw new Error(`Unsupported PNG color type: ${colorType}`)

  const raw = inflateSync(Buffer.concat(idatChunks))
  const stride = w * bpp
  const recon = new Uint8Array(h * stride)

  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)]!
    const rowStart = y * (stride + 1) + 1
    const outStart = y * stride
    const prevStart = (y - 1) * stride

    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + x]!
      const a = x >= bpp ? recon[outStart + x - bpp]! : 0
      const b = y > 0 ? recon[prevStart + x]! : 0
      const c = y > 0 && x >= bpp ? recon[prevStart + x - bpp]! : 0

      let u = val
      if (filter === 1) u = (val + a) & 0xff
      else if (filter === 2) u = (val + b) & 0xff
      else if (filter === 3) u = (val + ((a + b) >> 1)) & 0xff
      else if (filter === 4) u = (val + paeth(a, b, c)) & 0xff
      recon[outStart + x] = u
    }
  }

  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const dst = i * 4
    if (colorType === 6) {
      rgba[dst] = recon[dst]!
      rgba[dst + 1] = recon[dst + 1]!
      rgba[dst + 2] = recon[dst + 2]!
      rgba[dst + 3] = recon[dst + 3]!
    } else if (colorType === 2) {
      const src = i * 3
      rgba[dst] = recon[src]!
      rgba[dst + 1] = recon[src + 1]!
      rgba[dst + 2] = recon[src + 2]!
      rgba[dst + 3] = 255
    } else if (colorType === 3) {
      if (!palette) throw new Error('Indexed PNG missing PLTE chunk')
      const idx = recon[i]!
      rgba[dst] = palette[idx * 3] ?? 0
      rgba[dst + 1] = palette[idx * 3 + 1] ?? 0
      rgba[dst + 2] = palette[idx * 3 + 2] ?? 0
      rgba[dst + 3] = trns && idx < trns.length ? trns[idx]! : 255
    } else if (colorType === 4) {
      const src = i * 2
      const g = recon[src]!
      rgba[dst] = g
      rgba[dst + 1] = g
      rgba[dst + 2] = g
      rgba[dst + 3] = recon[src + 1]!
    } else {
      const g = recon[i]!
      rgba[dst] = g
      rgba[dst + 1] = g
      rgba[dst + 2] = g
      rgba[dst + 3] = 255
    }
  }

  return { w, h, rgba }
}

const toHex = (r: number, g: number, b: number) =>
  `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`

function pickAura(w: number, h: number, rgba: Uint8Array): string {
  const topRows = Math.max(1, Math.floor(h * 0.4))
  const counts = new Map<string, number>()

  for (let y = 0; y < topRows; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (rgba[i + 3]! < 128) continue
      const r = rgba[i]!
      const g = rgba[i + 1]!
      const b = rgba[i + 2]!
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const sat = max === 0 ? 0 : (max - min) / max
      if (sat >= 0.25 && max >= 55) {
        const hex = toHex(r, g, b)
        counts.set(hex, (counts.get(hex) ?? 0) + 1)
      }
    }
  }

  let best = '#ffffff'
  let bestCount = 0
  for (const [hex, count] of counts) {
    if (count > bestCount) {
      best = hex
      bestCount = count
    }
  }
  return best
}

// A sprite as palette characters. The palette keeps the colors used most
// (with more than the alphabet holds, the rarest are drawn in their nearest
// kept color), so a few stray shades never crowd out the skin or the eyes.
function encodeSprite(pngPath: string): SpriteFrame {
  const { w, h, rgba } = decodePng(readFileSync(pngPath))
  const hexAt = (i: number) => toHex(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!)
  const isOpaque = (i: number) => rgba[i * 4 + 3]! >= 128
  const uses = new Map<string, number>()

  for (let i = 0; i < w * h; i++) {
    if (isOpaque(i)) uses.set(hexAt(i), (uses.get(hexAt(i)) ?? 0) + 1)
  }

  const colors = [...uses].sort((a, b) => b[1] - a[1]).slice(0, ALPHABET.length).map(([hex]) => hex)
  const rgb = colors.map(hex => [1, 3, 5].map(j => parseInt(hex.slice(j, j + 2), 16)))
  const charOf = new Map(colors.map((hex, i) => [hex, ALPHABET[i]!]))
  const nearest = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(j => parseInt(hex.slice(j, j + 2), 16))
    let best = 0
    rgb.forEach(([cr, cg, cb], i) => {
      const [bR, bG, bB] = rgb[best]!
      if ((r! - cr!) ** 2 + (g! - cg!) ** 2 + (b! - cb!) ** 2 < (r! - bR!) ** 2 + (g! - bG!) ** 2 + (b! - bB!) ** 2) best = i
    })
    return ALPHABET[best]!
  }

  if (uses.size > colors.length) {
    console.warn(`${pngPath}: ${uses.size} colors, more than the ${ALPHABET.length} a sprite holds; the rarest are drawn in their nearest kept color`)
  }

  let px = ''
  for (let i = 0; i < w * h; i++) {
    px += isOpaque(i) ? (charOf.get(hexAt(i)) ?? nearest(hexAt(i))) : '.'
  }

  return { w, h, colors, px, aura: pickAura(w, h, rgba) }
}

function loadFrames(folder: string, name: string): SpriteFrame[] | null {
  const a = join(folder, `${name}.png`)
  if (!existsSync(a)) return null
  const frames = [encodeSprite(a)]
  const b = join(folder, `${name}-b.png`)
  if (existsSync(b)) frames.push(encodeSprite(b))
  return frames
}

export function buildPack(folder: string): { pack: SpritePack; found: string[]; missing: string[] } {
  const states: Record<string, SpriteFrame[]> = {}
  const found: string[] = []
  const missing: string[] = []

  for (const name of BASE_STATES) {
    const frames = loadFrames(folder, name)
    if (frames) {
      states[name] = frames
      found.push(`${name}.png${frames.length > 1 ? ` (+${name}-b.png)` : ''}`)
    } else {
      missing.push(`${name}.png`)
    }
  }

  // Discover level1..levelN consecutively (or up to max level found)
  const files = readdirSync(folder)
  const levelNums = files
    .map(f => /^level(\d+)\.png$/.exec(f)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)
    .sort((a, b) => a - b)

  const maxLevel = levelNums.length > 0 ? Math.max(...levelNums) : 0
  const levels: SpriteFrame[][] = []
  for (let i = 1; i <= maxLevel; i++) {
    const frames = loadFrames(folder, `level${i}`)
    if (frames) {
      levels.push(frames)
      found.push(`level${i}.png${frames.length > 1 ? ` (+level${i}-b.png)` : ''}`)
    } else {
      missing.push(`level${i}.png`)
    }
  }

  return { pack: { states, levels }, found, missing }
}

function main() {
  const args = process.argv.slice(2)
  const folderArg = args[0]?.startsWith('--') ? undefined : args[0]
  if (!folderArg) {
    console.error('Usage: node scripts/sprites.ts <png-folder> [--ts <out.ts>]')
    process.exit(1)
  }
  const folder = resolve(folderArg)
  const tsIndex = args.indexOf('--ts')
  const tsOut = tsIndex !== -1 ? args[tsIndex + 1] : undefined

  const outIndex = args.indexOf('--out')
  const jsonOut = outIndex !== -1 ? args[outIndex + 1] : undefined

  const { pack, found, missing } = buildPack(folder)

  console.log(`Found (${found.length}): ${found.join(', ') || 'none'}`)
  console.log(`Missing (${missing.length}): ${missing.join(', ') || 'none'}`)

  if (tsOut) {
    const outPath = resolve(tsOut)
    mkdirSync(dirname(outPath), { recursive: true })
    const content = `// Generated by scripts/sprites.ts — do not edit by hand.\nimport type { SpritePack } from './mascot'\n\nexport const DEFAULT_SPRITE_PACK: SpritePack = ${JSON.stringify(pack)}\n`
    writeFileSync(outPath, content)
    console.log(`Wrote ${outPath}`)
  } else {
    const outPath = jsonOut ? resolve(jsonOut) : join(homedir(), '.claude', 'leo-mods', 'sprites.json')
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, JSON.stringify(pack))
    console.log(`Wrote ${outPath}`)
  }
}

if (import.meta.main) {
  main()
}
