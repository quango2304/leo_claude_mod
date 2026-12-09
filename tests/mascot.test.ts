import { expect, test } from 'claude-code/testing'

import { moodAt, powerLevelAt, type MascotFacts } from '../hooks/features/mascot'
import { frameCount, getSpritePack, levelOf, moodLabel, svgMascot } from '../hooks/mascot'
import type { Mood } from '../types'

const quiet: MascotFacts = {
  status: 'idle',
  keyAt: -Infinity,
  chargeAt: -Infinity,
  thinking: false,
  compacting: false,
  doneAt: -Infinity,
  doneKind: 'done',
}

test('moodAt follows priority and timing rules', () => {
  expect(moodAt(quiet, 1000)).toBe('idle')

  // Typing outranks everything for 500 ms
  expect(moodAt({ ...quiet, keyAt: 900 }, 1000)).toBe('typing')
  expect(moodAt({ ...quiet, keyAt: 900 }, 1500)).toBe('idle')
  expect(moodAt({ ...quiet, keyAt: 900, status: 'busy', compacting: true }, 1000)).toBe('typing')
  expect(moodAt({ ...quiet, keyAt: 900, status: 'waiting', waitingFor: 'permission prompt' }, 1000)).toBe('typing')

  // Waiting splits into permission vs question
  expect(moodAt({ ...quiet, status: 'waiting', waitingFor: 'permission prompt' }, 1000)).toBe('permission')
  expect(moodAt({ ...quiet, status: 'waiting', waitingFor: 'sandbox request' }, 1000)).toBe('permission')
  expect(moodAt({ ...quiet, status: 'waiting', waitingFor: 'ask user' }, 1000)).toBe('question')
  expect(moodAt({ ...quiet, status: 'waiting' }, 1000)).toBe('question')

  // Compacting outranks busy
  expect(moodAt({ ...quiet, compacting: true, status: 'busy' }, 1000)).toBe('compacting')

  // Busy: charging (first 1.2s), thinking, else working
  expect(moodAt({ ...quiet, status: 'busy', chargeAt: 500 }, 1000)).toBe('charging')
  expect(moodAt({ ...quiet, status: 'busy', chargeAt: 500, thinking: true }, 1000)).toBe('charging')
  expect(moodAt({ ...quiet, status: 'busy', chargeAt: 500, thinking: true }, 2000)).toBe('thinking')
  expect(moodAt({ ...quiet, status: 'busy', chargeAt: 500, thinking: false }, 2000)).toBe('working')

  // Post-turn outcomes last 2s
  expect(moodAt({ ...quiet, doneAt: 900, doneKind: 'done' }, 1000)).toBe('done')
  expect(moodAt({ ...quiet, doneAt: 900, doneKind: 'error' }, 1000)).toBe('error')
  expect(moodAt({ ...quiet, doneAt: 900, doneKind: 'aborted' }, 1000)).toBe('aborted')
  expect(moodAt({ ...quiet, doneAt: 900, doneKind: 'done' }, 3000)).toBe('idle')
})

test('moodLabel includes level for working and charging', () => {
  expect(moodLabel('idle', 2)).toBe('idle')
  expect(moodLabel('working', 0)).toBe('working, level 1')
  expect(moodLabel('working', 2)).toBe(`working, level ${levelOf(2)}`)
  expect(moodLabel('charging', 1)).toBe(`charging, level ${levelOf(1)}`)
})

const ALL_MOODS: Mood[] = [
  'idle',
  'typing',
  'thinking',
  'charging',
  'working',
  'permission',
  'question',
  'done',
  'error',
  'aborted',
  'compacting',
]

function assertValidSvg(svg: string) {
  expect(svg.startsWith('<svg')).toBe(true)
  expect(svg.endsWith('</svg>')).toBe(true)
  expect(svg).toContain('shape-rendering="crispEdges"')
  expect(svg).not.toContain('undefined')
  expect(svg).not.toContain('NaN')
}

test('every state renders valid crisp-edged SVG', () => {
  for (const mood of ALL_MOODS) {
    const count = frameCount(mood, 0)
    for (let f = 0; f < count; f++) {
      assertValidSvg(svgMascot(mood, f, 0))
    }
  }
})

test('every working level renders valid crisp-edged SVG', () => {
  const maxLevels = Math.max(1, getSpritePack().levels.length)
  for (let agents = 0; agents < maxLevels; agents++) {
    const count = frameCount('working', agents)
    for (let f = 0; f < count; f++) {
      assertValidSvg(svgMascot('working', f, agents))
    }
  }
})

test('every charging level renders valid crisp-edged SVG', () => {
  const maxLevels = Math.max(1, getSpritePack().levels.length)
  for (let agents = 0; agents < maxLevels; agents++) {
    const count = frameCount('charging', agents)
    for (let f = 0; f < count; f++) {
      assertValidSvg(svgMascot('charging', f, agents))
    }
  }
})

// Every state moves, not just a still picture: its loop has several frames
// and they don't all draw the same.
test('every state animates', () => {
  const moods: Mood[] = ['idle', 'typing', 'thinking', 'charging', 'working', 'permission', 'question', 'done', 'error', 'aborted', 'compacting']

  for (const mood of moods) {
    const count = frameCount(mood, 0)
    const drawn = new Set(Array.from({ length: count }, (_, f) => svgMascot(mood, f, 0)))
    expect(count).toBeGreaterThanOrEqual(4)
    expect(drawn.size).toBeGreaterThan(1)
  }
})

// Level 1 crackles with lightning like level 2; lightning is the only light
// cyan in the picture.
test('level 1 works like level 2', () => {
  const pack = getSpritePack()
  const two = { ...pack, levels: [pack.levels[0]!, pack.levels[0]!] }

  for (const agents of [0, 1]) {
    expect(svgMascot('working', 0, agents, two)).toContain('#e0f7ff')
  }
})

// A dark sprite gets a light rim so it doesn't sink into a dark background.
test('a dark sprite gets a light rim', () => {
  const dark = { w: 2, h: 2, colors: ['#0d0b09'], px: '0000', aura: '#ffffff' }
  const pack = { states: { idle: [dark] }, levels: [] }

  expect(svgMascot('idle', 0, 0, pack)).toContain('#e9e4f5')
})

// Sparks rise through the aura from level 3 up, not below.
test('sparks rise from level 3', () => {
  const pack = getSpritePack()
  const levels = [pack.levels[0]!, pack.levels[0]!, pack.levels[0]!, pack.levels[0]!]
  const deep = { ...pack, levels }
  const sparked = (agents: number) => Array.from({ length: 6 }, (_, f) => svgMascot('working', f, agents, deep)).some(svg => svg.includes('#fffdf5'))

  expect(sparked(1)).toBe(false)
  expect(sparked(2)).toBe(true)
  expect(sparked(3)).toBe(true)
})

test('typing and other moods keep Super Saiyan level while powered', () => {
  expect(powerLevelAt(quiet, 1000, 0)).toBe(0)
  expect(powerLevelAt({ ...quiet, status: 'busy' }, 1000, 0)).toBe(1)
  expect(powerLevelAt({ ...quiet, status: 'busy' }, 1000, 2)).toBe(3)
  expect(powerLevelAt({ ...quiet, status: 'waiting' }, 1000, 1)).toBe(2)
  expect(powerLevelAt({ ...quiet, doneAt: 900 }, 1000, 0)).toBe(1)
  expect(powerLevelAt({ ...quiet, doneAt: 900 }, 4000, 0)).toBe(0)

  const pack = getSpritePack()
  const ssjAura = pack.levels[0]![0]!.aura
  const typingPowered = svgMascot('typing', 0, 0, pack, 1)
  assertValidSvg(typingPowered)
  expect(typingPowered).toContain(ssjAura)
  assertValidSvg(svgMascot('done', 0, 1, pack, 2))
  assertValidSvg(svgMascot('permission', 0, 2, pack, 3))
})
