import type { McpServer } from '../types'

// The details pane's words (features/details.ts opens it, register.tsx draws
// it): token counts, model names, how long an agent has been at it, and the
// MCP servers' names.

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

// "grafana.com" for "https://mcp.grafana.com": a connector's address, as its
// name. A port stays; a leading "mcp." goes.
export function connectorLabel(origin: string) {
  return origin.replace(/^[a-z]+:\/\//, '').replace(/^mcp\./, '')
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

export type ListedMcp = McpServer & { key: string; connector: boolean }

// What the pane knows of a connector: its address, where the engine gives one
// (a connector the desktop app relays has none), and the name words of each of
// its tools' descriptions.
export type ConnectorFacts = { origin?: string; words: Record<string, string[]> }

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
// connector goes by the name its tools' descriptions give it, else its
// address, else the start of its id (features/connectors.ts gathers these).
export function listedMcp(servers: readonly McpServer[], connectors: Readonly<Record<string, ConnectorFacts>>): ListedMcp[] {
  return servers.map(server => {
    const named = { ...server, key: server.name, toolNames: server.toolNames.map(snakeCase).sort((a, b) => a.localeCompare(b)) }

    if (!isConnectorId(server.name)) {
      return { ...named, name: snakeCase(server.name), connector: false }
    }

    const facts = connectors[server.name]
    const guess = facts === undefined ? null : connectorName(facts.words)
    const name = guess !== null ? snakeCase(guess) : facts?.origin !== undefined ? connectorLabel(facts.origin) : server.name.slice(0, 8)

    return { ...named, name, connector: true }
  })
}
