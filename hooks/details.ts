import type { SessionContextUsage } from 'claude-code'

import type { ContextDetail, McpServer } from '../types'

// The details pane's words (features/details.ts opens it, register.tsx draws
// it): token counts, model names, how long an agent has been at it, and the
// MCP servers' names.

// Each category's color in the pane's stacked bar and legend, by /context's
// id: soft hues that read on dark and light alike (an SVG can't follow the
// app's theme). What fills the window is colored; the buffer and the free
// space are grays, the free space the faintest.
const CATEGORY_COLORS: Record<string, string> = {
  system_prompt: '#a78bfa',
  system_tools: '#60a5fa',
  mcp_tools: '#22d3ee',
  mcp_instructions: '#2dd4bf',
  custom_agents: '#f472b6',
  memory_files: '#fb923c',
  skills: '#facc15',
  messages: '#d97757',
  autocompact_buffer: '#9ca3af',
  compact_buffer: '#9ca3af',
  free_space: '#9ca3af',
}
const SPARE_COLORS = ['#4ade80', '#f87171', '#c084fc', '#38bdf8']

export function categoryColor(id: string | null, index: number) {
  return (id === null ? undefined : CATEGORY_COLORS[id]) ?? SPARE_COLORS[index % SPARE_COLORS.length]!
}

// "54%", "<1%": a share of a whole.
export function shareLabel(part: number, whole: number) {
  if (whole <= 0) {
    return ''
  }

  const percent = (part / whole) * 100

  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`
}

// "84.0k", "1.2M", "512": tokens, short.
export function tokensLabel(tokens: number) {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`
  }

  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(Math.round(tokens))
}

// "Opus 5.5" for "claude-opus-5-5" (a date or a "[1m]" after it dropped);
// any other id as it is.
export function modelLabel(model: string | null) {
  if (model === null) {
    return null
  }

  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:\b|$)/.exec(model)

  return match === null ? model : `${match[1]![0]!.toUpperCase()}${match[1]!.slice(1)} ${match[2]}${match[3] === undefined ? '' : `.${match[3]}`}`
}

// "running 3m", "completed", "failed": a busy agent with how long it has run.
export function agentStatusText(status: string, startTime: number, now: number) {
  if (status !== 'running' || now <= startTime) {
    return status
  }

  const minutes = Math.floor((now - startTime) / 60_000)

  return minutes < 60 ? `running ${minutes}m` : `running ${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

// A claude.ai connector's MCP server goes by its id ("1a59c906-...");
// the name the app shows ("Grafana Cloud") never reaches a plugin.
const CONNECTOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isConnectorId(server: string) {
  return CONNECTOR_ID.test(server)
}

// The words in a tool's description that may name its maker: capitalized
// inside a sentence ("... from Context7", "... in Grafana"), not opening one
// ("Returns ..."), not an acronym ("API"), not a word any text capitalizes.
const NOT_NAMES = new Set(['Markdown', 'English', 'Note', 'Example', 'Optional', 'Required', 'Default', 'True', 'False', 'None'])

export function nameWords(description: string) {
  const words = new Set<string>()

  for (const sentence of description.split(/[.!?:;\n]+(?:\s|$)|\n/)) {
    const tokens = sentence.split(/[^A-Za-z0-9]+/).filter(Boolean)

    for (const token of tokens.slice(1)) {
      if (token.length >= 3 && /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(token) && !NOT_NAMES.has(token)) {
        words.add(token)
      }
    }
  }

  return [...words]
}

// A connector's likely name: the word most of its tools' descriptions name
// (in two of them at least, where it has two). Null when none does.
export function connectorName(toolWords: Readonly<Record<string, readonly string[]>>) {
  const counts = new Map<string, number>()

  for (const words of Object.values(toolWords)) {
    for (const word of words) {
      counts.set(word, (counts.get(word) ?? 0) + 1)
    }
  }

  const least = Math.min(2, Object.keys(toolWords).length)
  const [best] = [...counts].filter(([, n]) => n >= least).sort(([a, n], [b, m]) => m - n || b.length - a.length || a.localeCompare(b))

  return best?.[0] ?? null
}

// Each connector's likely name, by its server id, from the session's tools
// ($.tool.list): those of a server named by an id are a connector's.
export function connectorNamesOf(tools: readonly { name: string; description: string }[]) {
  const byServer = new Map<string, Record<string, string[]>>()

  for (const tool of tools) {
    const [, server, name] = /^mcp__(.+?)__(.+)$/.exec(tool.name) ?? []

    if (server !== undefined && name !== undefined && isConnectorId(server)) {
      byServer.set(server, { ...byServer.get(server), [name]: nameWords(tool.description) })
    }
  }

  const names: Record<string, string> = {}

  for (const [server, words] of byServer) {
    const name = connectorName(words)

    if (name !== null) {
      names[server] = name
    }
  }

  return names
}

export type ListedMcp = McpServer & { key: string; connector: boolean }

// "claude_code_ios_simulator" for "Claude_Code_iOS_Simulator", "query_docs"
// for "query-docs", "get_dashboard" for "getDashboard": one style for every
// server's and tool's name. A run of capitals ("iOS") stays one word.
export function snakeCase(name: string) {
  return name
    .replace(/([a-z0-9])([A-Z])(?=[a-z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase()
}

// The servers the pane lists, their names and their tools' in snake_case. A
// connector goes by the name its tools' descriptions give it (connectorNamesOf),
// else the start of its id.
export function listedMcp(servers: readonly McpServer[], connectorNames: Readonly<Record<string, string>>): ListedMcp[] {
  return servers.map(server => {
    const named = { ...server, key: server.name, toolNames: server.toolNames.map(snakeCase).sort((a, b) => a.localeCompare(b)) }

    if (!isConnectorId(server.name)) {
      return { ...named, name: snakeCase(server.name), connector: false }
    }

    const guess = connectorNames[server.name]

    return { ...named, name: guess === undefined ? server.name.slice(0, 8) : snakeCase(guess), connector: true }
  })
}

// The tokens behind the context meter, by category, for the details pane:
// the rows /context lists, but tool schemas loaded on demand (they take no
// room until used) and empty ones. Null until the first response.
export function contextDetailOf(context: SessionContextUsage): ContextDetail {
  const breakdown = context.breakdown

  if (context.tokens === undefined) {
    return null
  }

  if (breakdown === undefined || breakdown.rawMaxTokens <= 0) {
    return { tokens: context.tokens, window: context.window, categories: [], mcp: [] }
  }

  const categories = breakdown.categories.filter(c => !c.isDeferred && c.tokens > 0).map(c => ({ id: c.id ?? null, kind: c.kind, name: c.name, tokens: c.tokens }))

  return { tokens: breakdown.totalTokens, window: breakdown.maxTokens, categories, mcp: mcpServers(breakdown.mcpTools ?? []) }
}

// The MCP servers the context carries tools of, from /context's tool rows:
// every connected server lists its tools there, loaded or deferred. Most
// tools first. Left out: the desktop app's own (ccd_...). A claude.ai
// connector comes under its id; listedMcp names it.
export function mcpServers(tools: readonly { name: string; serverName: string; tokens: number; isLoaded: boolean }[]): McpServer[] {
  const byName = new Map<string, McpServer>()

  for (const tool of tools) {
    if (tool.serverName.startsWith('ccd_')) {
      continue
    }

    const server = byName.get(tool.serverName) ?? { name: tool.serverName, tools: 0, loaded: 0, tokens: 0, toolNames: [] }
    const prefix = `mcp__${tool.serverName}__`
    server.tools += 1
    server.loaded += tool.isLoaded ? 1 : 0
    server.tokens += tool.tokens
    server.toolNames.push(tool.name.startsWith(prefix) ? tool.name.slice(prefix.length) : tool.name)
    byName.set(tool.serverName, server)
  }

  return [...byName.values()]
    .map(server => ({ ...server, toolNames: server.toolNames.sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => b.tools - a.tools || a.name.localeCompare(b.name))
}
