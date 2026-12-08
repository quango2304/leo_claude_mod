import { expect, test } from 'claude-code/testing'

import { cacheText, limitResetText, tokensLabel } from '../hooks/details'
import { contextDetailOf } from '../hooks/features/usage'
import { fakeEngine } from './engine'

const MINUTE = 60_000

test('token counts read short', () => {
  expect(tokensLabel(512)).toBe('512')
  expect(tokensLabel(84_012)).toBe('84.0k')
  expect(tokensLabel(1_200_000)).toBe('1.2M')
})

// The 5-hour window shows both the time left and the clock time; the weekly
// one, the day and time.
test('reset times are spelled out', () => {
  const now = new Date(2026, 9, 2, 13, 0).getTime()

  expect(limitResetText({ kind: 'five_hour', percentUsed: 23, resetsAt: new Date(now + 80 * MINUTE).toISOString() }, now)).toBe('1h20m left · Fri 2:20 PM')
  expect(limitResetText({ kind: 'seven_day', percentUsed: 12, resetsAt: new Date(2026, 9, 3, 21, 0).toISOString() }, now)).toBe('resets Sat 9:00 PM')
  expect(limitResetText({ kind: 'five_hour', percentUsed: 23 }, now)).toBe('')
})

test('the prompt cache is described warm, cold or not yet', () => {
  const at = new Date(2026, 9, 2, 13, 0).getTime()

  expect(cacheText(null, null, null)).toBe('no response yet')
  expect(cacheText(at, 60 * MINUTE, 42 * MINUTE)).toBe('warm · 1h TTL · 42m left, cold at Fri 2:00 PM')
  expect(cacheText(at, 5 * MINUTE, 0)).toBe('cold since Fri 1:05 PM · 5m TTL')
})

// The pane lists /context's rows, but deferred tool schemas and empty rows.
test('the context breaks down by category', () => {
  const breakdown = {
    totalTokens: 90_000,
    maxTokens: 400_000,
    rawMaxTokens: 1_000_000,
    percentage: 22,
    categories: [
      { name: 'Messages', tokens: 60_000, color: 'claude', isDeferred: false },
      { name: 'MCP tools', tokens: 12_000, color: 'cyan_FOR_SUBAGENTS_ONLY', isDeferred: true },
      { name: 'Skills', tokens: 0, color: 'warning', isDeferred: false },
      { name: 'System prompt', tokens: 30_000, color: 'promptBorder', isDeferred: false },
    ],
  }

  expect(contextDetailOf({ tokens: 90_000, window: 1_000_000, breakdown } as never)).toEqual({
    tokens: 90_000,
    window: 400_000,
    categories: [
      { name: 'Messages', tokens: 60_000, color: 'claude' },
      { name: 'System prompt', tokens: 30_000, color: 'promptBorder' },
    ],
  })
  expect(contextDetailOf({ window: 1_000_000 })).toBe(null)
})

const PANE = {
  plugin: 'leo-mods',
  component: 'Pane',
  requestId: 'session-details',
  props: { title: 'Session details', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

// /session-details opens the pane; it draws on both surfaces, the branch
// and its folder included.
test('the details pane opens and draws on both surfaces', async ($, on) => {
  const { opened } = fakeEngine(on, { branch: 'feat/login-flow', worktree: true })

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'session-details', args: '' } as never)
  expect(opened).toEqual(['session-details'])

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    for (const title of ['Context', 'Usage limits', 'Prompt cache', 'Cost', 'Git']) {
      expect((await ui.find({ type: 'Text', text: title }))?.text).toBe(title)
    }

    expect((await ui.find({ type: 'Text', text: /feat\/login-flow/ }))?.text).toBe('⎇ feat/login-flow (worktree)')
    expect((await ui.find({ type: 'Text', text: '/repo' }))?.text).toBe('/repo')
    await ui.unmount()
  }
})

test('outside a repository the pane leaves the git section out', async ($, on) => {
  fakeEngine(on, null)

  await $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect(await ui.find({ type: 'Text', text: 'Git' })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: 'Context' }))?.text).toBe('Context')
})

// On the desktop, hovering the line reveals a Details button that opens it.
test("the line's Details button opens the pane", async ($, on) => {
  const { opened } = fakeEngine(on, { branch: 'main', worktree: false })

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const line = await $.ui.mount({
    plugin: 'leo-mods',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
  })

  await line.press({ key: 'details' })
  expect(opened).toEqual(['session-details'])
})
