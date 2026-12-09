import { expect, test } from 'claude-code/testing'

import { type ApiMessage, deferredToolNames, previewOf, promptOutlineOf, promptTextOf, reminderLabel, segmentsOf, wordsLabel } from '../hooks/prompt'
import type { PromptNode } from '../types'
import { fakeEngine, type FakePrompt } from './engine'

const reminder = (body: string) => `<system-reminder>\n${body}\n</system-reminder>`

// A request in the shape this build sends: the session's context rides the
// first message as reminders, and more come after tool results.
const DEFERRED =
  'The following deferred tools are now available via ToolSearch. Their schemas are NOT loaded. Use ToolSearch with query "select:<name>" to load them:\nCronCreate\nMcpTaskCheck: When the user asks how a task is going, use it.\nWebSearch\n\nThe following MCP servers are still connecting, not yet available:\nclaude.ai Grafana Cloud'
const MESSAGES: ApiMessage[] = [
  {
    role: 'user',
    content: [
      { type: 'text', text: reminder('# Environment\nYou have been invoked in the following environment:\n - Platform: darwin') },
      { type: 'text', text: reminder(DEFERRED) },
      { type: 'text', text: reminder('The following skills are available for use with the Skill tool:\n\n- simplify: Review the changed code') },
      { type: 'text', text: reminder('Codebase and user instructions are shown below.\n\nContents of /repo/CLAUDE.md (project instructions):\n\n# repo') },
      { type: 'text', text: 'Read the README' },
    ],
  },
  { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/repo/README.md' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: `# repo\n\n${reminder('<total_tokens>900 tokens left</total_tokens>')}` }] },
  { role: 'assistant', content: [{ type: 'tool_use', id: 't2', name: 'ToolSearch', input: { query: 'select:WebSearch' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: [{ type: 'tool_reference', tool_name: 'WebSearch' }] }] },
  { role: 'assistant', content: [{ type: 'thinking', thinking: 'The README is one line.' }, { type: 'text', text: 'It reads "# repo".' }] },
]
const SECTIONS = [
  { id: 'intro', text: 'You are Claude Code.', scope: 'shared' },
  { id: 'doing_tasks', text: '# Doing tasks\n\none\ntwo\nthree\nfour\nfive', scope: 'shared' },
  { id: 'memory', text: '# Memory\nYou have a persistent memory.', scope: 'session' },
] as const

const find = (nodes: readonly PromptNode[] | undefined, key: string): PromptNode | undefined => {
  for (const node of nodes ?? []) {
    const found = node.key === key ? node : find(node.children, key)

    if (found !== undefined) {
      return found
    }
  }

  return undefined
}

test('a text splits into its own words and the reminders in it', () => {
  expect(segmentsOf(`# repo\n\n${reminder('Hi')}\ntail`)).toEqual([
    { reminder: false, text: '# repo' },
    { reminder: true, text: 'Hi' },
    { reminder: false, text: 'tail' },
  ])
  expect(segmentsOf('')).toEqual([{ reminder: false, text: '' }])
})

// The reminders this build sends go by a few words; any other by its first
// line, cut at its first stop or a word.
test('a reminder goes by a short name', () => {
  expect(reminderLabel('# Environment\nYou have been invoked')).toBe('Environment')
  expect(reminderLabel('You are powered by the model named Opus 5.5. The exact model ID is claude-opus-5-5.')).toBe('Model: Opus 5.5')
  expect(reminderLabel(DEFERRED)).toBe('Deferred tools')
  expect(reminderLabel("As you answer the user's questions, you can use the following context:\n# userEmail\nx\n# gitStatus\ny")).toBe('Context: userEmail, gitStatus')
  expect(reminderLabel("Today's date is 2026-12-09.")).toBe('Date: 2026-12-09')
  expect(reminderLabel('<total_tokens>900 tokens left</total_tokens>')).toBe('Token budget')
  expect(reminderLabel('\n\n')).toBe('Reminder')
  expect(reminderLabel('A new kind of reminder: with details after it.')).toBe('A new kind of reminder')
  expect(reminderLabel('word '.repeat(30))).toBe(`${'word '.repeat(9).trimEnd()}…`)
  expect(wordsLabel('You', '\nRead the README. Then stop.')).toBe('You: Read the README')
})

test('a part opens to its first lines and says how many follow', () => {
  expect(previewOf('a\n\nb\nc\nd\ne\nf')).toEqual({ preview: ['a', 'b', 'c', 'd'], more: 2 })
  expect(previewOf('one')).toEqual({ preview: ['one'], more: 0 })
})

// The reminders say which built-in tools go by name only; one ToolSearch
// loaded is marked, one announced as ready is in full again.
test('tools found through ToolSearch come from the reminders', () => {
  const { deferred, loaded } = deferredToolNames(MESSAGES)
  expect([...deferred]).toEqual(['CronCreate', 'McpTaskCheck', 'WebSearch'])
  expect([...loaded]).toEqual(['WebSearch'])

  const ready: ApiMessage = { role: 'user', content: [{ type: 'text', text: reminder('The following tools just became available and are ready to use:\nCronCreate') }] }
  expect([...deferredToolNames([...MESSAGES, ready]).deferred]).toEqual(['McpTaskCheck', 'WebSearch'])
})

test('the outline follows the request: system prompt, tools, messages', () => {
  const outline = promptOutlineOf({
    sections: SECTIONS,
    tools: [{ name: 'Bash', mcp: false }, { name: 'Read', mcp: false }, { name: 'CronCreate', mcp: false }, { name: 'McpTaskCheck', mcp: false }, { name: 'WebSearch', mcp: false }, { name: 'mcp__linear__create', mcp: true }],
    mcpTools: [{ name: 'mcp__linear__create', isLoaded: false }, { name: 'mcp__linear__list', isLoaded: true }],
    categories: [
      { id: 'system_prompt', name: 'System prompt', tokens: 3900 },
      { id: 'system_tools', name: 'System tools', tokens: 20_000 },
      { id: 'mcp_tools', name: 'MCP tools', tokens: 500 },
      { id: 'messages', name: 'Messages', tokens: 4000 },
    ],
    messages: MESSAGES,
  })

  // A group's tokens are its parts'; the tools go by the engine's categories.
  expect(outline.map(n => [n.label, n.note])).toEqual([
    ['System prompt', '3 sections'],
    ['Tools', '7 tools'],
    ['Messages', '6 messages'],
  ])
  expect(outline[0]!.tokens).toBe(outline[0]!.children!.reduce((sum, n) => sum + n.tokens!, 0))
  expect(outline[1]!.tokens).toBe(20_500)
  expect(outline[2]!.tokens).toBe(outline[2]!.children!.reduce((sum, n) => sum + n.tokens!, 0))

  // Every section the engine composed, by its id, in order.
  expect(outline[0]!.children!.map(n => [n.label, n.note])).toEqual([
    ['intro', 'shared cache'],
    ['doing_tasks', 'shared cache'],
    ['memory', undefined],
  ])
  expect(find(outline, 'system:doing_tasks')).toMatchObject({ preview: ['# Doing tasks', 'one', 'two', 'three'], more: 2 })

  expect(outline[1]!.children!.map(n => [n.label, n.note])).toEqual([
    ['Built-in', '2 tools'],
    ['Deferred', '3 tools · name only'],
    ['MCP', '1 loaded · 1 deferred'],
  ])
  expect(find(outline, 'tools:deferred')!.children!.map(n => [n.label, n.note])).toEqual([
    ['CronCreate', undefined],
    ['McpTaskCheck', undefined],
    ['WebSearch', 'loaded'],
  ])

  // The first message: each reminder by its first line, then the person's words.
  const first = find(outline, 'msg:first')!
  expect(first.note).toBe('you · 5 parts')
  expect(first.children!.map(n => n.label)).toEqual(['Environment', 'Deferred tools', 'Skills', 'CLAUDE.md', 'You: Read the README'])

  // What came between, counted by kind; the latest message, part by part.
  const conversation = find(outline, 'msg:conversation')!
  expect(conversation.note).toBe('4 messages')
  expect(conversation.children!.map(n => [n.label, n.note])).toEqual([
    ['Tool calls', '×2'],
    ['Tool results', '×2'],
    ['Reminders', '×1'],
  ])
  expect(find(outline, 'conv:call')!.children!.map(n => [n.label, n.note])).toEqual([
    ['Read', '×1'],
    ['ToolSearch', '×1'],
  ])
  expect(find(outline, 'conv:reminder')!.children!.map(n => n.label)).toEqual(['Token budget'])
  expect(find(outline, 'msg:latest')!.children!.map(n => n.label)).toEqual(['Thinking', 'Claude: It reads "# repo"'])
})

test('a conversation of one message has no middle or latest part', () => {
  const outline = promptOutlineOf({ sections: [], tools: [], mcpTools: [], categories: [], messages: MESSAGES.slice(0, 1) })

  expect(outline[2]!.children!.map(n => n.key)).toEqual(['msg:first'])
  expect(outline[1]!.tokens).toBe(null)
})

const PANE = {
  plugin: 'leo-mods',
  component: 'Pane',
  requestId: 'session-details',
  props: { title: 'Session details', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const PROMPT: FakePrompt = { sections: [...SECTIONS], messages: MESSAGES }

// Nothing is composed while the pane is closed; open, the Prompt section
// opens part by part to the sections and their first lines.
test('the Prompt section opens part by part, worked out only while open', async ($, on) => {
  const { composed } = fakeEngine(on, { branch: 'main', worktree: false }, [], PROMPT)
  on('turn.complete', () => ({ text: '' }))
  on('agent.list', () => ({ value: [] as never }))
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ answer: 'Done.', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  expect(composed.count).toBe(0)

  await $.command.run({ command: 'session-details', args: '' } as never)
  expect(composed.count).toBe(1)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: 'PROMPT' }))?.text).toBe('PROMPT')
  expect(await ui.find({ key: 'prompt:system:doing_tasks' })).toBeUndefined()
  await ui.press({ key: 'prompt:system' })
  await ui.press({ key: 'prompt:system:doing_tasks' })
  expect((await ui.find({ type: 'Text', text: '# Doing tasks' }))?.text).toBe('# Doing tasks')
  expect((await ui.find({ type: 'Text', text: /\+2 more lines/ }))?.text).toContain('+2 more lines')

  await ui.press({ key: 'prompt:messages' })
  await ui.press({ key: 'prompt:msg:first' })
  expect((await ui.find({ key: 'prompt:msg:0:0:0' }))?.props.label).toBe('Environment')

  // Closing a part hides what it holds.
  await ui.press({ key: 'prompt:system' })
  expect(await ui.find({ type: 'Text', text: '# Doing tasks' })).toBeUndefined()
  await ui.press({ key: 'prompt:system' })
  await ui.unmount()

  // The desktop draws the same parts, opened as they were.
  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await desktop.find({ type: 'Text', text: '# Doing tasks' }))?.text).toBe('# Doing tasks')
  expect((await desktop.find({ key: 'prompt:msg:0:0:0' }))?.props.label).toBe('Environment')
  await desktop.unmount()
})

// The copy button beside a part's tokens copies its whole text, read afresh:
// a section as it is, a reminder in its tags, a message's parts in order.
test('a part copies its whole text', async ($, on) => {
  fakeEngine(on, { branch: 'main', worktree: false }, [], PROMPT)
  const copied: string[] = []
  const toasts: string[] = []
  on('ui.copy', (_, e) => {
    copied.push(e.text)

    return { value: { isCopied: true } as never }
  })
  on('ui.toast', (_, e) => {
    toasts.push(String((e as { text?: string }).text))

    return { value: undefined as never }
  })
  on('turn.complete', () => ({ text: '' }))
  on('agent.list', () => ({ value: [] as never }))
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  await $.turn.complete({ answer: 'Done.', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  await $.command.run({ command: 'session-details', args: '' } as never)

  // The terminal draws no copy buttons; the desktop one per part.
  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await terminal.find({ key: 'copy:system' })).toBeUndefined()
  await terminal.unmount()

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'copy:system' })
  expect(copied[0]).toBe(SECTIONS.map(s => s.text).join('\n\n'))

  await ui.press({ key: 'prompt:messages' })
  await ui.press({ key: 'prompt:msg:first' })
  await ui.press({ key: 'copy:msg:0:0:0' })
  expect(copied[1]).toBe('<system-reminder>\n# Environment\nYou have been invoked in the following environment:\n - Platform: darwin\n</system-reminder>')
  expect(toasts[1]).toMatch(/^Copied Environment \(\d+ tokens\)$/)
  await ui.unmount()
})

test('a part\'s text is its own, or its parts\' in order', () => {
  const source = { sections: SECTIONS, tools: [{ name: 'Bash', mcp: false }], mcpTools: [], categories: [], messages: MESSAGES }

  expect(promptTextOf(source, 'system:memory')).toBe('# Memory\nYou have a persistent memory.')
  expect(promptTextOf(source, 'tools')).toBe('Bash')
  expect(promptTextOf(source, 'msg:latest')).toBe('The README is one line.\n\nIt reads "# repo".')
  expect(promptTextOf(source, 'msg:conversation')!.split('\n')[0]).toBe('[assistant]')
  expect(promptTextOf(source, 'gone')).toBe(null)
  // The pane stores no text.
  expect(promptOutlineOf(source)[0]!.text).toBeUndefined()
  expect(promptOutlineOf(source)[0]!.children![2]!.text).toBeUndefined()
})
