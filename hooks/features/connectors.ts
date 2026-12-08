import { atom, read, update } from 'claude-code'
import type { On } from 'claude-code'

import { isConnectorId } from '../details'

// A claude.ai connector's MCP server goes by its id; its address is the one
// readable thing about it a plugin sees, on each of its tools as the engine
// describes them (once a session, again after a compaction). Kept by server
// id, for the details pane to name it by.
const mcpOrigins = atom({ plugin: 'leo-mods', key: 'mcpOrigins' } as const, {} as Record<string, string>)

export function registerConnectors(on: On) {
  on('tool.describe', async ($, e, next) => {
    const server = /^mcp__(.+?)__/.exec(e.tool)?.[1]
    const origin = e.mcpServer?.origin

    // Temporary: what the engine says of each MCP server's first tool, to find
    // why connectors don't show (store key connectorDebug).
    if (server !== undefined) {
      const seen = ((await $.store.get('connectorDebug')) ?? {}) as Record<string, unknown>

      if (!(server in seen)) {
        await $.store.set('connectorDebug', { ...seen, [server]: { tool: e.tool, mcpServer: e.mcpServer ?? null, provider: e.provider, isDeferred: e.isDeferred ?? false } })
      }
    }

    if (server !== undefined && origin !== undefined && isConnectorId(server) && (await read($, mcpOrigins))[server] !== origin) {
      await update($, mcpOrigins, origins => ({ ...origins, [server]: origin }))
    }

    return next(e)
  })
}
