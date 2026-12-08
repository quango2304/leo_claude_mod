import { expect, test } from 'claude-code/testing'

import { moodAt } from '../hooks/features/mascot'
import { FRAMES, svgMascot } from '../hooks/mascot'

const quiet = { status: 'idle', keyAt: -Infinity, doneAt: -Infinity } as const

// Typing outranks everything (even mid-turn), then waiting on you, then a
// busy session, then a finished turn; else she dozes. The short moods run out.
test('the mood follows what the session is doing', () => {
  expect(moodAt(quiet, 1000)).toBe('idle')
  expect(moodAt({ ...quiet, keyAt: 900 }, 1000)).toBe('typing')
  expect(moodAt({ ...quiet, keyAt: 900 }, 1700)).toBe('idle')
  expect(moodAt({ ...quiet, keyAt: 900, status: 'busy' }, 1000)).toBe('typing')
  expect(moodAt({ ...quiet, keyAt: 900, status: 'waiting' }, 1000)).toBe('typing')
  expect(moodAt({ ...quiet, status: 'waiting' }, 1000)).toBe('waiting')
  expect(moodAt({ ...quiet, status: 'busy' }, 1000)).toBe('working')
  expect(moodAt({ ...quiet, doneAt: 900 }, 1000)).toBe('done')
  expect(moodAt({ ...quiet, doneAt: 900 }, 4000)).toBe('idle')
  expect(moodAt({ ...quiet, status: 'busy', doneAt: 900 }, 1000)).toBe('working')
  expect(moodAt({ ...quiet, status: 'waiting', doneAt: 900 }, 1000)).toBe('waiting')
})

test('every frame of every mood draws a transparent pixel svg', () => {
  for (const mood of Object.keys(FRAMES) as (keyof typeof FRAMES)[]) {
    FRAMES[mood].forEach((_, i) => {
      const svg = svgMascot(mood, i)
      expect(svg.startsWith('<svg')).toBe(true)
      expect(svg.endsWith('</svg>')).toBe(true)
      expect(svg).not.toContain('undefined')
      expect(svg).not.toContain('NaN')
    })
  }
})
