// Fails when a shipped mascot (assets/<name>/pack.json) lacks a state, level or
// frame the default mascot (assets/goku) has: `node scripts/checkPacks.ts`.
// (A test can't import JSON, so this is a script.)

import { existsSync, readdirSync, readFileSync } from 'node:fs'

// Frames still to be drawn, taken off this list as they arrive.
const PENDING: Record<string, string[]> = { cat: [1, 2, 3, 4, 5, 6, 7].map(n => `level${n}-b`) }

const names = (folder: string) => readdirSync(folder).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4))
const expected = names('assets/goku')
let failed = false

for (const id of readdirSync('assets').filter(id => id !== 'goku' && existsSync(`assets/${id}/pack.json`))) {
  const pack = JSON.parse(readFileSync(`assets/${id}/pack.json`, 'utf8'))
  const has = [
    ...Object.entries<unknown[]>(pack.states).flatMap(([name, frames]) => frames.map((_, i) => (i === 0 ? name : `${name}-b`))),
    ...(pack.levels as unknown[][]).flatMap((frames, level) => frames.map((_, i) => `level${level + 1}${i === 0 ? '' : '-b'}`)),
  ]
  const missing = expected.filter(name => !has.includes(name) && !PENDING[id]?.includes(name))

  if (missing.length > 0) {
    console.error(`${id} lacks: ${missing.join(', ')}`)
    failed = true
  }
}

process.exit(failed ? 1 : 0)
