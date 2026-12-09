import { expect, test } from 'claude-code/testing'

import { agentStatusText, connectorName, connectorNamesOf, contextDetailOf, listedMcp, mcpServers, modelLabel, nameWords, snakeCase, tokensLabel } from '../hooks/details'
import { agentRowsOf } from '../hooks/features/activity'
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

// Every connected server lists its tools in /context, loaded or deferred;
// the desktop app's own are left out.
test('MCP servers group their tools', () => {
  expect(
    mcpServers([
      { name: 'mcp__grafana__query_loki', serverName: 'grafana', tokens: 300, isLoaded: false },
      { name: 'mcp__linear__create_issue', serverName: 'linear', tokens: 500, isLoaded: true },
      { name: 'mcp__grafana__list_dashboards', serverName: 'grafana', tokens: 200, isLoaded: true },
      { name: 'mcp__1a59c906-04da-521d-bda7-7f71b9f9e01c__read', serverName: '1a59c906-04da-521d-bda7-7f71b9f9e01c', tokens: 100, isLoaded: false },
      { name: 'mcp__ccd_session__start_session', serverName: 'ccd_session', tokens: 100, isLoaded: false },
    ]),
  ).toEqual([
    { name: 'grafana', tools: 2, loaded: 1, tokens: 500, toolNames: ['list_dashboards', 'query_loki'] },
    { name: '1a59c906-04da-521d-bda7-7f71b9f9e01c', tools: 1, loaded: 0, tokens: 100, toolNames: ['read'] },
    { name: 'linear', tools: 1, loaded: 1, tokens: 500, toolNames: ['create_issue'] },
  ])
})

// Every server's and tool's name reads in one style.
test('MCP names read in snake_case', () => {
  expect(snakeCase('Claude_Code_iOS_Simulator')).toBe('claude_code_ios_simulator')
  expect(snakeCase('claude-artifacts')).toBe('claude_artifacts')
  expect(snakeCase('getDashboard')).toBe('get_dashboard')
  expect(snakeCase('query-docs')).toBe('query_docs')
  expect(snakeCase('list_apps')).toBe('list_apps')
  expect(listedMcp([{ name: 'Claude_Browser', tools: 2, loaded: 0, tokens: 1, toolNames: ['read_page', 'computer-Batch'] }], {})).toEqual([
    { name: 'claude_browser', key: 'Claude_Browser', tools: 2, loaded: 0, tokens: 1, toolNames: ['computer_batch', 'read_page'], connector: false },
  ])
})

// A claude.ai connector goes by its id: the pane names it by what its tools'
// descriptions call it, else the start of its id.
test('connectors are named from their tools', () => {
  const ID = '1a59c906-04da-521d-bda7-7f71b9f9e01c'
  const servers = [
    { name: 'grafana', tools: 2, loaded: 1, tokens: 500, toolNames: [] },
    { name: ID, tools: 2, loaded: 0, tokens: 100, toolNames: ['query-docs'] },
  ]

  expect(nameWords('Retrieves up-to-date documentation from Context7. Returns JSON. Use the API in Markdown.')).toEqual(['Context7'])
  expect(nameWords('Run a PromQL query against Prometheus in Grafana Cloud.')).toEqual(['PromQL', 'Prometheus', 'Grafana', 'Cloud'])
  expect(connectorName({ a: ['Grafana', 'Prometheus'], b: ['Grafana', 'Loki'], c: ['Grafana'] })).toBe('Grafana')
  expect(connectorName({ a: ['Context7'], b: ['Context7'] })).toBe('Context7')
  expect(connectorName({ a: ['Stripe'], b: [] })).toBe(null)
  expect(connectorName({ only: ['Notion'] })).toBe('Notion')
  expect(
    connectorNamesOf([
      { name: `mcp__${ID}__query-docs`, description: 'Retrieves docs from Context7.' },
      { name: `mcp__${ID}__resolve-library-id`, description: 'Returns a Context7-compatible library ID.' },
      { name: 'mcp__grafana__query', description: 'Queries Grafana.' },
      { name: 'Bash', description: 'Runs a command in Bash.' },
    ]),
  ).toEqual({ [ID]: 'Context7' })

  const names = (known: Record<string, string>) => listedMcp(servers, known).map(s => [s.key, s.name, s.connector])
  expect(names({})).toEqual([['grafana', 'grafana', false], [ID, '1a59c906', true]])
  expect(names({ [ID]: 'Context7' })[1]).toEqual([ID, 'context7', true])
})

// The pane lists /context's rows, but deferred tool schemas and empty rows.
test('the context breaks down by category', () => {
  const breakdown = {
    totalTokens: 90_000,
    maxTokens: 400_000,
    rawMaxTokens: 1_000_000,
    percentage: 22,
    categories: [
      { id: 'messages', kind: 'used', name: 'Messages', tokens: 60_000, color: 'claude', isDeferred: false },
      { id: 'mcp_tools_deferred', kind: 'deferred', name: 'MCP tools', tokens: 12_000, color: 'ide', isDeferred: true },
      { id: 'skills', kind: 'used', name: 'Skills', tokens: 0, color: 'warning', isDeferred: false },
      { kind: 'used', name: 'System prompt', tokens: 30_000, color: 'promptBorder', isDeferred: false },
    ],
    mcpTools: [{ name: 'mcp__linear__create_issue', serverName: 'linear', tokens: 800, isLoaded: false }],
  }

  expect(contextDetailOf({ tokens: 90_000, window: 1_000_000, breakdown } as never)).toEqual({
    tokens: 90_000,
    window: 400_000,
    categories: [
      { id: 'messages', kind: 'used', name: 'Messages', tokens: 60_000 },
      { id: null, kind: 'used', name: 'System prompt', tokens: 30_000 },
    ],
    mcp: [{ name: 'linear', tools: 1, loaded: 0, tokens: 800, toolNames: ['create_issue'] }],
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

    for (const title of ['CONTEXT', 'PROMPT', 'AGENTS', 'MCP SERVERS']) {
      expect((await ui.find({ type: 'Text', text: title }))?.text).toBe(title)
    }

    expect((await ui.find({ type: 'Text', text: 'Haiku 5.5' }))?.text).toBe('Haiku 5.5')
    expect((await ui.find({ type: 'Text', text: /Reading usage\.ts/ }))?.text).toContain('Reading usage.ts')
    await ui.unmount()
  }
})

// A click on an MCP server lists its tools; another hides them.
test('an MCP server opens to its tools', async ($, on) => {
  fakeEngine(on, { branch: 'main', worktree: false }, [
    { name: 'mcp__grafana__query_loki', serverName: 'grafana', tokens: 300, isLoaded: false },
    { name: 'mcp__grafana__list_dashboards', serverName: 'grafana', tokens: 200, isLoaded: true },
  ])
  on('turn.complete', () => ({ text: '' }))
  on('agent.list', () => ({ value: [] as never }))
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ answer: 'Done.', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  await $.command.run({ command: 'session-details', args: '' } as never)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: 'query_loki' })).toBeUndefined()
    await ui.press({ key: 'mcp:grafana' })
    expect((await ui.find({ type: 'Text', text: 'query_loki' }))?.text).toBe('query_loki')
    await ui.press({ key: 'mcp:grafana' })
    expect(await ui.find({ type: 'Text', text: 'query_loki' })).toBeUndefined()

    // The section's total heads it; a row says how many tools are loaded.
    expect((await ui.find({ type: 'Text', text: '1 · 500' }))?.text).toBe('1 · 500')
    expect((await ui.find({ type: 'Text', text: '2 tools · 1 loaded' }))?.text).toBe('2 tools · 1 loaded')

    // The desktop draws the context bar and each server's share as pictures;
    // the terminal, none.
    expect((await ui.findAll({ type: 'Svg' })).length).toBe(surface === 'desktop' ? 2 : 0)
    await ui.unmount()
  }
})

// Nothing for the pane is worked out while it's closed; as it opens, its MCP
// list comes in, a connector named by what its tools' descriptions call it.
test('the pane works out its list as it opens', async ($, on) => {
  const ID = '1a59c906-04da-521d-bda7-7f71b9f9e01c'
  fakeEngine(on, { branch: 'main', worktree: false }, [
    { name: `mcp__${ID}__query-docs`, serverName: ID, tokens: 300, isLoaded: false, description: 'Retrieves up-to-date documentation and code examples from Context7.' },
  ])
  on('turn.complete', () => ({ text: '' }))
  on('agent.list', () => ({ value: [] as never }))
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ answer: 'Done.', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: `mcp:${ID}` })).toBeUndefined()
  await $.command.run({ command: 'session-details', args: '' } as never)
  expect((await ui.find({ key: `mcp:${ID}` }))?.props.label).toBe('context7')
  await ui.press({ key: `mcp:${ID}` })
  expect((await ui.find({ type: 'Text', text: 'query_docs' }))?.text).toBe('query_docs')
  await ui.unmount()
})

// On the desktop a click on the mascot opens the pane, and another closes it.
test('clicking the mascot opens the pane, again closes it', async ($, on) => {
  const { opened, closed } = fakeEngine(on, { branch: 'main', worktree: false })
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
  await line.pointer({ type: 'down', x: 1, y: 0, button: 'left' })
  await line.pointer({ type: 'up', x: 1, y: 0, button: 'left' })
  expect(closed).toEqual(['session-details'])
  expect(opened).toEqual(['session-details'])
})
