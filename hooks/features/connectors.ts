import { atom, read, update } from 'claude-code'
import type { On } from 'claude-code'

import type { ConnectorFacts } from '../details'
import { isConnectorId, nameWords } from '../details'

// A claude.ai connector's MCP server goes by its id, and the name the app
// shows never reaches a plugin. What does: its tools, as the engine describes
// them (once a session, again after a compaction), with their descriptions,
// which often name it ("... from Context7"), and an address where the engine
// knows one. Kept by server id, for the details pane to name it by.
const connectors = atom({ plugin: 'leo-mods', key: 'connectors' } as const, {} as Record<string, ConnectorFacts>)

const same = (a: readonly string[] | undefined, b: readonly string[]) => a !== undefined && a.length === b.length && a.every((w, i) => w === b[i])

export function registerConnectors(on: On) {
  on('tool.describe', async ($, e, next) => {
    const server = /^mcp__(.+?)__/.exec(e.tool)?.[1]

    if (server === undefined || !isConnectorId(server)) {
      return next(e)
    }

    const tool = e.tool.slice(`mcp__${server}__`.length)
    const origin = e.mcpServer?.origin
    // A deferred tool is described twice, short then whole: keep both's words.
    const merge = (facts: ConnectorFacts | undefined) => [...new Set([...(facts?.words[tool] ?? []), ...nameWords(e.description)])].sort()
    const known = (await read($, connectors))[server]

    if (!same(known?.words[tool], merge(known)) || (origin !== undefined && known?.origin !== origin)) {
      await update($, connectors, all => {
        const facts = all[server]
        const address = origin ?? facts?.origin
        const words = { ...facts?.words, [tool]: merge(facts) }

        return { ...all, [server]: address === undefined ? { words } : { origin: address, words } }
      })
    }

    return next(e)
  })
}
