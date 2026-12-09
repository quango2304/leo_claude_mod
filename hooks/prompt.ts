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
const LABEL_CHARS = 48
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

// What a reminder is, in a few words, for the ones this build sends; any
// other goes by its first line, cut at its first stop. Its text, the first
// line included, is what it opens to either way.
const REMINDER_NAMES: [RegExp, string | ((body: string) => string)][] = [
  [/^#?\s*Environment\b|^You have been invoked in the following environment/, 'Environment'],
  [/^You are powered by the model named (.+?)\.(?:\s|$)/, body => `Model: ${/named (.+?)\.(?:\s|$)/.exec(body)![1]}`],
  [/deferred tools are now available/, 'Deferred tools'],
  [/tools just became available/, 'Tools now loaded'],
  [/no longer available/, 'Tools removed'],
  [/^Available agent types/, 'Agent types'],
  [/^#?\s*MCP Server Instructions/, 'MCP server instructions'],
  [/skills are available/, 'Skills'],
  [/^Codebase and user instructions/, 'CLAUDE.md'],
  [/^As you answer the user's questions, you can use the following context/, body => {
    const names = [...body.matchAll(/^# (\w+)$/gm)].map(m => m[1])

    return names.length === 0 ? 'Context' : `Context: ${names.join(', ')}`
  }],
  [/^Today's date is (.+?)\.?$/m, body => `Date: ${/^Today's date is (.+?)\.?$/m.exec(body)![1]}`],
  [/^<total_tokens>/, 'Token budget'],
  [/^Attribution for git commits/, 'Commit attribution'],
  [/^While auto mode is active/, 'Auto mode'],
  [/plan mode/i, 'Plan mode'],
  [/^This session is being continued from a previous conversation/, 'Summary of earlier conversation'],
]

function firstLine(text: string) {
  return text.split('\n').map(line => line.replace(/<[^>]+>/g, ' ').replace(/^#+\s*/, '').trim()).find(line => line !== '')?.replace(/\s+/g, ' ') ?? ''
}

// A line cut at its first stop (". ", ": ", a closing ":"), else at a word
// before LABEL_CHARS.
function shortLine(line: string) {
  const stop = /^(.{8,}?)(?:[.:](?:\s|$)|\s[—–-]\s)/.exec(line)
  const head = stop?.[1] ?? line

  if (head.length <= LABEL_CHARS) {
    return head
  }

  const cut = head.slice(0, LABEL_CHARS)

  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), LABEL_CHARS / 2)).trimEnd()}…`
}

export function reminderLabel(body: string) {
  const text = body.trim()

  for (const [pattern, name] of REMINDER_NAMES) {
    if (pattern.test(text)) {
      return typeof name === 'string' ? name : name(text)
    }
  }

  const line = firstLine(text)

  return line === '' ? 'Reminder' : shortLine(line)
}

// "You: Read the README": a message's own words go by who wrote them and its
// first line.
export function wordsLabel(who: string, text: string) {
  const line = firstLine(text)

  return line === '' ? who : `${who}: ${shortLine(line)}`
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
        const own = tool !== null ? `Result: ${tool}` : message.role === 'user' ? 'You' : 'Claude'
        const label = segment.reminder ? reminderLabel(segment.text) : tool !== null ? own : wordsLabel(own, segment.text)
        const kind: Kind = segment.reminder ? 'reminder' : tool !== null ? 'result' : message.role === 'user' ? 'prompt' : 'reply'

        // A reminder copies as the model reads it, in its tags.
        const text = segment.reminder ? `<system-reminder>\n${segment.text}\n</system-reminder>` : segment.text

        parts.push({ key: `${key}:${s}`, label, tokens: estimateTokens(segment.text), ...previewOf(segment.text), text, kind, group: segment.reminder ? label : own })
      })
    } else if (block.type === 'tool_use') {
      const input = JSON.stringify(block.input ?? {})
      const name = block.name ?? 'tool'

      parts.push({ key, label: `Call: ${name}`, tokens: estimateTokens(input), ...previewOf(input), text: `${name} ${JSON.stringify(block.input ?? {}, null, 2)}`, kind: 'call', group: name })
    } else if (block.type === 'thinking' || block.type === 'redacted_thinking') {
      parts.push({ key, label: 'Thinking', tokens: estimateTokens(block.thinking ?? ''), text: block.thinking ?? '', kind: 'thinking', group: 'Thinking' })
    } else {
      parts.push({ key, label: block.type, tokens: null, text: `[${block.type}]`, kind: 'other', group: block.type })
    }
  })

  return parts
}

function sumTokens(nodes: readonly { tokens: number | null }[]) {
  return nodes.reduce((sum, node) => sum + (node.tokens ?? 0), 0)
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const joined = (parts: readonly { text?: string }[]) => parts.map(p => p.text ?? '').filter(Boolean).join('\n\n')

// The parts between the first message and the latest, counted by kind: the
// reminders by their first line, the tool calls by tool.
function conversationNode(parts: readonly Part[], messages: number, text: string): PromptNode {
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
      text: joined(ofKind),
      ...(split
        ? {
            children: items.map(([group, list]) => {
              const latest = list[list.length - 1]!

              return {
                key: `conv:${kind}:${group}`,
                label: group,
                tokens: sumTokens(list),
                note: `×${list.length}`,
                text: joined(list),
                ...(kind === 'reminder' ? { preview: latest.preview, more: latest.more } : {}),
              }
            }),
          }
        : {}),
    })
  }

  return { key: 'msg:conversation', label: 'Conversation', tokens: sumTokens(parts), note: plural(messages, 'message'), text, children }
}

function category(categories: PromptSource['categories'], id: string) {
  return categories.find(c => c.id === id)?.tokens ?? null
}

const strip = ({ kind: _kind, group: _group, ...node }: Part): PromptNode => node

// The outline as the pane stores it, without the parts' text.
export function promptOutlineOf(source: PromptSource): PromptNode[] {
  return outlineWithText(source).map(withoutText)
}

function withoutText({ text: _text, children, ...node }: PromptNode): PromptNode {
  return children === undefined ? node : { ...node, children: children.map(withoutText) }
}

// The whole text of one part, by its key, for the copy button: a section,
// a reminder, a message, a group's parts in order. Null for a key the
// request no longer holds.
export function promptTextOf(source: PromptSource, key: string): string | null {
  const find = (nodes: readonly PromptNode[]): PromptNode | undefined => {
    for (const node of nodes) {
      const found = node.key === key ? node : find(node.children ?? [])

      if (found !== undefined) {
        return found
      }
    }

    return undefined
  }
  const textOf = (node: PromptNode): string => node.text ?? (node.children ?? []).map(textOf).filter(Boolean).join('\n\n')
  const node = find(outlineWithText(source))

  return node === undefined ? null : textOf(node)
}

function outlineWithText(source: PromptSource): PromptNode[] {
  const { sections, tools, mcpTools, categories, messages } = source

  const system: PromptNode = {
    key: 'system',
    label: 'System prompt',
    tokens: sumTokens(sections.map(s => ({ tokens: estimateTokens(s.text) }))),
    note: plural(sections.length, 'section'),
    text: sections.map(s => s.text).join('\n\n'),
    children: sections.map(s => ({
      key: `system:${s.id}`,
      label: s.id,
      tokens: estimateTokens(s.text),
      ...(s.scope === 'shared' ? { note: 'shared cache' } : {}),
      ...previewOf(s.text),
      text: s.text,
    })),
  }

  const { deferred, loaded } = deferredToolNames(messages)
  const builtIn = tools.filter(t => !t.mcp).map(t => t.name)
  const inFull = builtIn.filter(name => !deferred.has(name))
  const onDemand = builtIn.filter(name => deferred.has(name))
  const mcpLoaded = mcpTools.filter(t => t.isLoaded).length
  const leaf = (prefix: string) => (name: string) => ({ key: `${prefix}:${name}`, label: name, tokens: null, text: name, ...(loaded.has(name) ? { note: 'loaded' } : {}) })
  const toolGroups: PromptNode[] = [
    { key: 'tools:full', label: 'Built-in', tokens: category(categories, 'system_tools'), note: plural(inFull.length, 'tool'), text: inFull.join('\n'), children: inFull.map(leaf('tools:full')) },
    ...(onDemand.length === 0
      ? []
      : [{ key: 'tools:deferred', label: 'Deferred', tokens: null, note: `${plural(onDemand.length, 'tool')} · name only`, text: onDemand.join('\n'), children: onDemand.map(leaf('tools:deferred')) }]),
    ...(mcpTools.length === 0
      ? []
      : [{ key: 'tools:mcp', label: 'MCP', tokens: category(categories, 'mcp_tools'), note: `${mcpLoaded} loaded · ${mcpTools.length - mcpLoaded} deferred`, text: mcpTools.map(t => t.name).join('\n') }]),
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
  // Messages copy in order, each under who wrote it.
  const transcript = (from: number, to: number) =>
    messages
      .slice(from, to)
      .map((message, i) => `[${message.role}]\n${joined(parts[from + i]!)}`)
      .join('\n\n')
  const messageNode = (i: number, label: string): PromptNode => ({
    key: `msg:${i === 0 ? 'first' : 'latest'}`,
    label,
    tokens: sumTokens(parts[i]!),
    note: `${messages[i]!.role === 'user' ? 'you' : 'Claude'} · ${plural(parts[i]!.length, 'part')}`,
    text: joined(parts[i]!),
    children: parts[i]!.map(strip),
  })
  const last = messages.length - 1
  const messagesNode: PromptNode = {
    key: 'messages',
    label: 'Messages',
    tokens: sumTokens(parts.flat()),
    note: plural(messages.length, 'message'),
    text: transcript(0, messages.length),
    children: [
      ...(messages.length === 0 ? [] : [messageNode(0, 'First message')]),
      ...(messages.length > 2 ? [conversationNode(parts.slice(1, last).flat(), last - 1, transcript(1, last))] : []),
      ...(messages.length > 1 ? [messageNode(last, 'Latest message')] : []),
    ],
  }

  return [system, toolsNode, messagesNode]
}
