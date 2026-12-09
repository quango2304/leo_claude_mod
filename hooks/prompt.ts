import type { PromptNode } from '../types'

// The details pane's Prompt section: the request the model gets, part by part,
// in the order it reads them. Worked out from what the engine itself holds,
// with no section name written in here, so a part a later build adds shows:
//
// - the system prompt's sections ($.prompt.compose), each by its id;
// - the tools ($.tool.list), those sent in full apart from those the model
//   finds by name through ToolSearch, which the reminders announce;
// - the messages ($.session.messages({ as: 'api' })): the first one, which
//   carries the session's context as <system-reminder> blocks (environment,
//   CLAUDE.md, skills, agents...), the conversation since, and the latest one.
//
// Tokens per part are estimates (4 characters a token), and a group's are
// the sum of its parts'. The engine itemizes only its categories, which count
// differently (the skill listing and CLAUDE.md apart from the messages that
// carry them): the tools, which have no text here, go by those.

export type ApiBlock = {
  type: string
  text?: string
  thinking?: string
  name?: string
  id?: string
  tool_use_id?: string
  tool_name?: string
  input?: unknown
  content?: string | readonly ApiBlock[]
}

export type ApiMessage = { role: 'user' | 'assistant'; content: readonly ApiBlock[] }

export type PromptSource = {
  sections: readonly { id: string; text: string; scope: string }[]
  tools: readonly { name: string; mcp: boolean }[]
  mcpTools: readonly { name: string; isLoaded: boolean }[]
  categories: readonly { id?: string; name: string; tokens: number }[]
  messages: readonly ApiMessage[]
}

const PREVIEW_LINES = 4
const PREVIEW_CHARS = 200
const LABEL_CHARS = 80
const REMINDER = /<system-reminder>\s*([\s\S]*?)\s*<\/system-reminder>/g

export function estimateTokens(text: string) {
  return Math.round(text.length / 4)
}

// The first lines of a text, for a part opened by a click, and how many follow.
export function previewOf(text: string): { preview: string[]; more: number } {
  const lines = text.split('\n').map(line => line.trimEnd()).filter(line => line.trim() !== '')

  return {
    preview: lines.slice(0, PREVIEW_LINES).map(line => (line.length > PREVIEW_CHARS ? `${line.slice(0, PREVIEW_CHARS)}…` : line)),
    more: Math.max(0, lines.length - PREVIEW_LINES),
  }
}

// A reminder goes by its first line: "Environment" for "# Environment",
// "Available agent types for the Agent tool:" as it is.
export function reminderLabel(body: string) {
  const first = body.split('\n').map(line => line.replace(/<[^>]+>/g, ' ').replace(/^#+\s*/, '').trim()).find(line => line !== '') ?? ''
  const label = first.replace(/\s+/g, ' ')

  if (label === '') {
    return 'Reminder'
  }

  return label.length > LABEL_CHARS ? `${label.slice(0, LABEL_CHARS)}…` : label
}

type Segment = { reminder: boolean; text: string }

// A text block or tool result as the model reads it: its own text, and the
// <system-reminder> blocks the engine put in or after it.
export function segmentsOf(text: string): Segment[] {
  const segments: Segment[] = []
  let at = 0

  for (const match of text.matchAll(REMINDER)) {
    const before = text.slice(at, match.index).trim()

    if (before !== '') {
      segments.push({ reminder: false, text: before })
    }

    segments.push({ reminder: true, text: match[1] ?? '' })
    at = match.index + match[0].length
  }

  const rest = text.slice(at).trim()

  if (rest !== '' || segments.length === 0) {
    segments.push({ reminder: false, text: rest })
  }

  return segments
}

function blockText(content: ApiBlock['content']) {
  if (typeof content === 'string') {
    return content
  }

  return (content ?? []).map(block => block.text ?? '').filter(Boolean).join('\n')
}

// The built-in tools the model finds by name through ToolSearch rather than
// in the tool list: what the reminders last announced. A header line ending
// in ":" says what the names under it are; a tool ToolSearch since loaded is
// in `loaded`.
export function deferredToolNames(messages: readonly ApiMessage[]) {
  const deferred = new Set<string>()
  const loaded = new Set<string>()

  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === 'tool_result' && Array.isArray(block.content)) {
        for (const ref of block.content) {
          if (ref.type === 'tool_reference' && ref.tool_name !== undefined) {
            loaded.add(ref.tool_name)
          }
        }
      }

      const text = block.type === 'text' ? (block.text ?? '') : block.type === 'tool_result' ? blockText(block.content) : ''

      for (const segment of segmentsOf(text).filter(s => s.reminder)) {
        let mode: 'deferred' | 'loaded' | 'gone' | null = null

        for (const raw of segment.text.split('\n')) {
          const line = raw.trim()

          // A name may carry a note after it ("McpTaskCheck: When the user ...").
          const name = line.split(/:\s/)[0]!

          if (line.endsWith(':') && name === line) {
            mode = /ToolSearch/.test(line) ? 'deferred' : /no longer available/i.test(line) ? 'gone' : /ready to use/i.test(line) ? 'loaded' : null
          } else if (mode !== null && /^[A-Za-z][\w.-]*$/.test(name)) {
            if (mode === 'deferred') {
              deferred.add(name)
            } else {
              deferred.delete(name)
            }
          } else if (line !== '') {
            mode = null
          }
        }
      }
    }
  }

  return { deferred, loaded }
}

type Kind = 'prompt' | 'reply' | 'call' | 'result' | 'reminder' | 'thinking' | 'other'
type Part = PromptNode & { kind: Kind; group: string }

// Each part of one message, in order: its text, the reminders in or after
// it, its tool calls and results, its thinking.
export function messageParts(message: ApiMessage, index: number, toolNames: ReadonlyMap<string, string>): Part[] {
  const parts: Part[] = []

  message.content.forEach((block, b) => {
    const key = `msg:${index}:${b}`

    if (block.type === 'text' || block.type === 'tool_result') {
      const tool = block.type === 'tool_result' ? (toolNames.get(block.tool_use_id ?? '') ?? 'tool') : null

      segmentsOf(block.type === 'text' ? (block.text ?? '') : blockText(block.content)).forEach((segment, s) => {
        const own = tool !== null ? `Result of ${tool}` : message.role === 'user' ? 'Your message' : "Claude's reply"
        const label = segment.reminder ? reminderLabel(segment.text) : own
        const kind: Kind = segment.reminder ? 'reminder' : tool !== null ? 'result' : message.role === 'user' ? 'prompt' : 'reply'

        parts.push({ key: `${key}:${s}`, label, tokens: estimateTokens(segment.text), ...previewOf(segment.text), kind, group: segment.reminder ? label : own })
      })
    } else if (block.type === 'tool_use') {
      const input = JSON.stringify(block.input ?? {})
      const name = block.name ?? 'tool'

      parts.push({ key, label: `Tool call: ${name}`, tokens: estimateTokens(input), ...previewOf(input), kind: 'call', group: name })
    } else if (block.type === 'thinking' || block.type === 'redacted_thinking') {
      parts.push({ key, label: 'Thinking', tokens: estimateTokens(block.thinking ?? ''), kind: 'thinking', group: 'Thinking' })
    } else {
      parts.push({ key, label: block.type, tokens: null, kind: 'other', group: block.type })
    }
  })

  return parts
}

function sumTokens(nodes: readonly { tokens: number | null }[]) {
  return nodes.reduce((sum, node) => sum + (node.tokens ?? 0), 0)
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// The parts between the first message and the latest, counted by kind: the
// reminders by their first line, the tool calls by tool.
function conversationNode(parts: readonly Part[], messages: number): PromptNode {
  const groups: [Kind, string][] = [
    ['prompt', 'Your messages'],
    ['reply', "Claude's replies"],
    ['call', 'Tool calls'],
    ['result', 'Tool results'],
    ['reminder', 'Reminders'],
    ['thinking', 'Thinking'],
    ['other', 'Other blocks'],
  ]
  const children: PromptNode[] = []

  for (const [kind, label] of groups) {
    const ofKind = parts.filter(p => p.kind === kind)

    if (ofKind.length === 0) {
      continue
    }

    const byGroup = new Map<string, Part[]>()

    for (const part of ofKind) {
      byGroup.set(part.group, [...(byGroup.get(part.group) ?? []), part])
    }

    // Tool calls by tool and reminders by kind open to their counts; the rest
    // are one row each.
    const split = kind === 'call' || kind === 'reminder'
    const items = [...byGroup].sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b))

    children.push({
      key: `conv:${kind}`,
      label,
      tokens: sumTokens(ofKind),
      note: `×${ofKind.length}`,
      ...(split
        ? {
            children: items.map(([group, list]) => {
              const latest = list[list.length - 1]!

              return { key: `conv:${kind}:${group}`, label: group, tokens: sumTokens(list), note: `×${list.length}`, ...(kind === 'reminder' ? { preview: latest.preview, more: latest.more } : {}) }
            }),
          }
        : {}),
    })
  }

  return { key: 'msg:conversation', label: 'Conversation', tokens: sumTokens(parts), note: plural(messages, 'message'), children }
}

function category(categories: PromptSource['categories'], id: string) {
  return categories.find(c => c.id === id)?.tokens ?? null
}

const strip = ({ kind: _kind, group: _group, ...node }: Part): PromptNode => node

export function promptOutlineOf(source: PromptSource): PromptNode[] {
  const { sections, tools, mcpTools, categories, messages } = source

  const system: PromptNode = {
    key: 'system',
    label: 'System prompt',
    tokens: sumTokens(sections.map(s => ({ tokens: estimateTokens(s.text) }))),
    note: plural(sections.length, 'section'),
    children: sections.map(s => ({
      key: `system:${s.id}`,
      label: s.id,
      tokens: estimateTokens(s.text),
      ...(s.scope === 'shared' ? { note: 'cached for everyone' } : {}),
      ...previewOf(s.text),
    })),
  }

  const { deferred, loaded } = deferredToolNames(messages)
  const builtIn = tools.filter(t => !t.mcp).map(t => t.name)
  const inFull = builtIn.filter(name => !deferred.has(name))
  const onDemand = builtIn.filter(name => deferred.has(name))
  const mcpLoaded = mcpTools.filter(t => t.isLoaded).length
  const leaf = (prefix: string) => (name: string) => ({ key: `${prefix}:${name}`, label: name, tokens: null, ...(loaded.has(name) ? { note: 'loaded' } : {}) })
  const toolGroups: PromptNode[] = [
    { key: 'tools:full', label: onDemand.length === 0 ? 'Built-in' : 'Built-in, sent in full', tokens: category(categories, 'system_tools'), note: plural(inFull.length, 'tool'), children: inFull.map(leaf('tools:full')) },
    ...(onDemand.length === 0
      ? []
      : [{ key: 'tools:deferred', label: 'Built-in, by name only (ToolSearch)', tokens: null, note: plural(onDemand.length, 'tool'), children: onDemand.map(leaf('tools:deferred')) }]),
    ...(mcpTools.length === 0
      ? []
      : [{ key: 'tools:mcp', label: 'MCP', tokens: category(categories, 'mcp_tools'), note: `${mcpLoaded} in full · ${mcpTools.length - mcpLoaded} by name only · see MCP servers` }]),
  ]
  const toolsNode: PromptNode = {
    key: 'tools',
    label: 'Tools',
    tokens: (category(categories, 'system_tools') ?? 0) + (category(categories, 'mcp_tools') ?? 0) || null,
    note: plural(builtIn.length + mcpTools.length, 'tool'),
    children: toolGroups,
  }

  const toolNames = new Map<string, string>()

  for (const message of messages) {
    for (const block of message.content) {
      if (block.type === 'tool_use' && block.id !== undefined) {
        toolNames.set(block.id, block.name ?? 'tool')
      }
    }
  }

  const parts = messages.map((message, i) => messageParts(message, i, toolNames))
  const messageNode = (i: number, label: string): PromptNode => ({
    key: `msg:${i === 0 ? 'first' : 'latest'}`,
    label,
    tokens: sumTokens(parts[i]!),
    note: `${messages[i]!.role === 'user' ? 'user' : 'assistant'} · ${plural(parts[i]!.length, 'part')}`,
    children: parts[i]!.map(strip),
  })
  const last = messages.length - 1
  const messagesNode: PromptNode = {
    key: 'messages',
    label: 'Messages',
    tokens: sumTokens(parts.flat()),
    note: plural(messages.length, 'message'),
    children: [
      ...(messages.length === 0 ? [] : [messageNode(0, 'First message')]),
      ...(messages.length > 2 ? [conversationNode(parts.slice(1, last).flat(), last - 1)] : []),
      ...(messages.length > 1 ? [messageNode(last, 'Latest message')] : []),
    ],
  }

  return [system, toolsNode, messagesNode]
}
