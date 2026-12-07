import { expect, test } from 'claude-code/testing'

import { contextFill, resetTimeLabel, usageMeters } from '../hooks/features/usage'

// The weekly window shows when it resets, in local time; the 5-hour one
// keeps its countdown.
test('the weekly window shows its reset day and time', async () => {
  expect(resetTimeLabel(new Date(2026, 9, 3, 21, 0).getTime())).toBe('Sat 9:00 PM')
  expect(resetTimeLabel(new Date(2026, 9, 5, 0, 5).getTime())).toBe('Mon 12:05 AM')
  expect(resetTimeLabel(new Date(2026, 9, 5, 12, 30).getTime())).toBe('Mon 12:30 PM')

  const now = new Date(2026, 9, 2, 10, 0).getTime()
  const meters = usageMeters(null, [
    { kind: 'five_hour', percentUsed: 23, resetsAt: new Date(now + 80 * 60_000).toISOString() },
    { kind: 'seven_day', percentUsed: 12, resetsAt: new Date(2026, 9, 3, 21, 0).toISOString() },
  ], now)

  expect(meters).toEqual([
    { name: '5h', percent: 23, detail: '1h20m' },
    { name: 'week', percent: 12, detail: 'Sat 9:00 PM' },
  ])
})

// The context meter measures against the auto-compaction window, as /context
// does, not the model's whole window.
test('the context meter reads against the auto-compact window', async () => {
  const breakdown = { rawMaxTokens: 400_000, maxTokens: 400_000, totalTokens: 362_500, percentage: 91, autocompactSource: 'settings' }

  expect(contextFill({ tokens: 280_000, window: 1_000_000, percent: 28, breakdown } as never)).toBe(91)
  expect(contextFill({ tokens: 280_000, window: 1_000_000, percent: 28, breakdown: { ...breakdown, percentage: 104 } } as never)).toBe(100)
  expect(contextFill({ tokens: 280_000, window: 1_000_000, percent: 28 })).toBe(28)
  expect(contextFill({ window: 1_000_000 })).toBe(null)
  expect(contextFill({ window: 1_000_000, breakdown } as never)).toBe(null)
})
