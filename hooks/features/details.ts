import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, SessionContextUsage } from 'claude-code'

import type { ContextDetail } from '../../types'
import { connectorNamesOf, contextDetailOf } from '../details'

// The details pane: what the line doesn't show (the context by category, the
// agents, the MCP servers). It opens from a click on the dog on the desktop,
// or /session-details anywhere; register.tsx draws it from the atoms, with
// the words from hooks/details.ts.
export const DETAILS_PANE = 'session-details'
const TITLE = 'Session details'

// Worked out only while the pane is open (refreshDetails): as it opens, and
// after each response while it stays open.
const contextDetail = atom({ plugin: 'leo-mods', key: 'contextDetail' } as const, null as ContextDetail)
const connectorNames = atom({ plugin: 'leo-mods', key: 'connectorNames' } as const, {} as Record<string, string>)

export async function isDetailsOpen($: EngineInterface) {
  return (await $.ui.panes()).some(pane => pane.id === DETAILS_PANE)
}

// The context by category (usage.ts hands over the reading it just took, else
// one is taken here), and each connector's name from its tools' descriptions.
export async function refreshDetails($: EngineInterface, context?: SessionContextUsage) {
  const reading = context ?? (await $.session.usage({ breakdown: 'summary' }).then(u => u.context).catch(() => null))
  const detail = reading === null ? null : contextDetailOf(reading)
  const names = connectorNamesOf((await $.tool.list()).filter(tool => tool.mcp))

  await update($, contextDetail, () => detail)

  if (JSON.stringify(await read($, connectorNames)) !== JSON.stringify(names)) {
    await update($, connectorNames, () => names)
  }
}

export async function openDetails($: EngineInterface) {
  await refreshDetails($)

  return $.ui.open({ id: DETAILS_PANE, title: TITLE })
}

// Called from session.start, which another feature already hooks.
export async function registerDetailsCommand($: EngineInterface) {
  await $.command.register({ name: DETAILS_PANE, description: 'Show the session in detail: context by category, agents and MCP servers' })
}

export function registerDetails(on: On) {
  on('command.run', { command: DETAILS_PANE }, async $ => {
    await openDetails($)

    return {}
  })
}
