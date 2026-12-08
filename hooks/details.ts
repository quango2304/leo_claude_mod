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

// The servers the pane lists, their names and their tools' in snake_case: a
// connector under its address (features/connectors.ts records it), and left
// out while that isn't known.
export function listedMcp(servers: readonly McpServer[], origins: Readonly<Record<string, string>>): ListedMcp[] {
  return servers.flatMap<ListedMcp>(server => {
    const named = { ...server, key: server.name, toolNames: server.toolNames.map(snakeCase).sort((a, b) => a.localeCompare(b)) }

    if (!isConnectorId(server.name)) {
      return [{ ...named, name: snakeCase(server.name), connector: false }]
    }

    const origin = origins[server.name]

    return origin === undefined ? [] : [{ ...named, name: connectorLabel(origin), connector: true }]
  })
}
