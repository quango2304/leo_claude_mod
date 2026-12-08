import { atom, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import type { ConnectorFacts } from '../details'
import { nameWords } from '../details'

// A claude.ai connector's MCP server goes by its id, and the name the app
// shows never reaches a plugin. What does: its tools, as the engine describes
// them (once a session, again after a compaction), with their descriptions,
// which often name it ("... from Context7"), and an address where the engine
// knows one. Kept by server id, for the details pane to name it by.
const connectors = atom({ plugin: 'leo-mods', key: 'connectors' } as const, {} as Record<string, ConnectorFacts>)

// The engine describes every tool as a session starts, hundreds of them, and
// waits on each hook: the matcher keeps this one to a connector's tools (its
// server named by an id), and what it learns is written once they're all in,
// not tool by tool.
const CONNECTOR_TOOL = /^mcp__[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}__/i
const FLUSH_MS = 1000

const pending = new Map<string, ConnectorFacts>()
let flush: Timer | null = null

function note(server: string, tool: string, words: string[], origin: string | undefined) {
  const facts = pending.get(server) ?? { words: {} }
  // A deferred tool is described twice, short then whole: keep both's words.
  facts.words[tool] = [...new Set([...(facts.words[tool] ?? []), ...words])].sort()

  if (origin !== undefined) {
    facts.origin = origin
  }

  pending.set(server, facts)
}

async function write($: EngineInterface) {
  flush = null
  const learned = [...pending]
  pending.clear()

  await update($, connectors, all => {
    const next = { ...all }

    for (const [server, facts] of learned) {
      const known = next[server]
      const words = { ...known?.words }

      for (const [tool, list] of Object.entries(facts.words)) {
        words[tool] = [...new Set([...(words[tool] ?? []), ...list])].sort()
      }

      const origin = facts.origin ?? known?.origin
      next[server] = origin === undefined ? { words } : { origin, words }
    }

    return next
  })
}

export function registerConnectors(on: On) {
  on('tool.describe', { tool: CONNECTOR_TOOL }, async ($, e, next) => {
    const [, server] = /^mcp__(.+?)__/.exec(e.tool) ?? []

    if (server !== undefined) {
      note(server, e.tool.slice(`mcp__${server}__`.length), nameWords(e.description), e.mcpServer?.origin)
      flush ??= $.clock.after(FLUSH_MS, () => void write($))
    }

    return next(e)
  })
}
