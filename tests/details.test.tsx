import { expect, test } from 'claude-code/testing'

import { agentStatusText, modelLabel, tokensLabel } from '../hooks/details'
import { agentRowsOf } from '../hooks/features/activity'
import { contextDetailOf, mcpServers } from '../hooks/features/usage'
import { fakeEngine } from './engine'

const MINUTE = 60_000

test('token counts read short', () => {
  expect(tokensLabel(512)).toBe('512')
  expect(tokensLabel(84_012)).toBe('84.0k')
  expect(tokensLabel(1_200_000)).toBe('1.2M')
})

test('model ids read as names', () => {
  expect(modelLabel('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelLabel('claude-sonnet-4-5-20250929')).toBe('Sonnet 4.5')
  expect(modelLabel('claude-opus-4-20250514')).toBe('Opus 4')
  expect(modelLabel('claude-haiku-5-5[1m]')).toBe('Haiku 5.5')
  expect(modelLabel('gpt-x')).toBe('gpt-x')
  expect(modelLabel(null)).toBe(null)
})

test('a running agent says how long it has run', () => {
  expect(agentStatusText('running', 0, 3 * MINUTE + 5000)).toBe('running 3m')
  expect(agentStatusText('running', 0, 75 * MINUTE)).toBe('running 1h 15m')
  expect(agentStatusText('completed', 0, 3 * MINUTE)).toBe('completed')
})

// Busy agents first, then the newest; what one is doing is its latest
// progress summary, else its task.
test('agents list busy first, with what they are doing', () => {
  const agent = { type: 'Explore', label: '', description: 'Find the cache code', tokenCount: 0 }
  const rows = agentRowsOf([
    { ...agent, id: 'a', status: 'completed', startTime: 3 },
    { ...agent, id: 'b', status: 'running', startTime: 1, model: 'claude-haiku-5-5', label: 'Reading usage.ts\n', tokenCount: 12_000 },
    { ...agent, id: 'c', status: 'completed', startTime: 5 },
  ])

  expect(rows.map(r => r.id)).toEqual(['b', 'c', 'a'])
  expect(rows[0]).toEqual({ id: 'b', type: 'Explore', model: 'claude-haiku-5-5', doing: 'Reading usage.ts', status: 'running', startTime: 1, tokens: 12_000 })
  expect(rows[1]?.doing).toBe('Find the cache code')
  expect(rows[1]?.model).toBe(null)
})

// Every connected server lists its tools in /context, loaded or deferred.
test('MCP servers group their tools', () => {
  expect(
    mcpServers([
      { serverName: 'grafana', tokens: 300, isLoaded: false },
      { serverName: 'linear', tokens: 500, isLoaded: true },
      { serverName: 'grafana', tokens: 200, isLoaded: true },
    ]),
  ).toEqual([
    { name: 'grafana', tools: 2, loaded: 1, tokens: 500 },
    { name: 'linear', tools: 1, loaded: 1, tokens: 500 },
  ])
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
      { name: 'MCP tools', tokens: 12_000, color: 'ide', isDeferred: true },
      { name: 'Skills', tokens: 0, color: 'warning', isDeferred: false },
      { name: 'System prompt', tokens: 30_000, color: 'promptBorder', isDeferred: false },
    ],
    mcpTools: [{ name: 'mcp__linear__create_issue', serverName: 'linear', tokens: 800, isLoaded: false }],
  }

  expect(contextDetailOf({ tokens: 90_000, window: 1_000_000, breakdown } as never)).toEqual({
    tokens: 90_000,
    window: 400_000,
    categories: [
      { name: 'Messages', tokens: 60_000, color: 'claude' },
      { name: 'System prompt', tokens: 30_000, color: 'promptBorder' },
    ],
    mcp: [{ name: 'linear', tools: 1, loaded: 0, tokens: 800 }],
  })
  expect(contextDetailOf({ window: 1_000_000 })).toBe(null)
})

const PANE = {
  plugin: 'leo-mods',
  component: 'Pane',
  requestId: 'session-details',
  props: { title: 'Session details', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

// /session-details opens the pane; it draws on both surfaces.
test('the details pane opens and draws on both surfaces', async ($, on) => {
  const { opened } = fakeEngine(on, { branch: 'main', worktree: false })
  on('turn.complete', () => ({ text: '' }))
  on('agent.list', () => ({
    value: [{ id: 'a1', type: 'Explore', model: 'claude-haiku-5-5', label: 'Reading usage.ts', description: 'Find the cache code', status: 'running', startTime: 0, tokenCount: 12_000 }] as never,
  }))

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ answer: 'Done.', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  await $.command.run({ command: 'session-details', args: '' } as never)
  expect(opened).toEqual(['session-details'])

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    for (const title of ['Context', 'Agents', 'MCP servers']) {
      expect((await ui.find({ type: 'Text', text: title }))?.text).toBe(title)
    }

    expect((await ui.find({ type: 'Text', text: 'Haiku 5.5' }))?.text).toBe('Haiku 5.5')
    expect((await ui.find({ type: 'Text', text: /Reading usage\.ts/ }))?.text).toContain('Reading usage.ts')
    await ui.unmount()
  }
})

// On the desktop a click on the dog opens the pane.
test('clicking the dog opens the pane', async ($, on) => {
  const { opened } = fakeEngine(on, { branch: 'main', worktree: false })

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const line = await $.ui.mount({
    plugin: 'leo-mods',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} },
  })

  await line.pointer({ type: 'down', x: 1, y: 0, button: 'left' })
  expect(opened).toEqual([])
  await line.pointer({ type: 'up', x: 1, y: 0, button: 'left' })
  expect(opened).toEqual(['session-details'])
})
