import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, RenderSurface, SessionContextUsage } from 'claude-code'

import type { ContextDetail, PromptNode } from '../../types'
import { connectorNamesOf, contextDetailOf, tokensLabel } from '../details'
import { type ApiMessage, estimateTokens, promptOutlineOf, type PromptSource, promptTextOf } from '../prompt'

// The details pane: what the line doesn't show (the context by category, the
// request the model gets part by part, the agents, the MCP servers). It opens
// from a click on the mascot on the desktop, or /session-details anywhere;
// register.tsx and pane.tsx draw it from the atoms, with the words from
// hooks/details.ts and hooks/prompt.ts.
export const DETAILS_PANE = 'session-details'
const TITLE = 'Session details'

// Worked out only while the pane is open (refreshDetails): as it opens, and
// after each response while it stays open.
const contextDetail = atom({ plugin: 'leo-mods', key: 'contextDetail' } as const, null as ContextDetail)
const connectorNames = atom({ plugin: 'leo-mods', key: 'connectorNames' } as const, {} as Record<string, string>)
const promptOutline = atom({ plugin: 'leo-mods', key: 'promptOutline' } as const, null as PromptNode[] | null)

export async function isDetailsOpen($: EngineInterface) {
  return (await $.ui.panes()).some(pane => pane.id === DETAILS_PANE)
}

// The context by category (usage.ts hands over the reading it just took, else
// one is taken here), each connector's name from its tools' descriptions, and
// the request's parts (hooks/prompt.ts).
export async function refreshDetails($: EngineInterface, context?: SessionContextUsage) {
  const reading = context ?? (await $.session.usage({ breakdown: 'summary' }).then(u => u.context).catch(() => null))
  const detail = reading === null ? null : contextDetailOf(reading)
  const tools = await $.tool.list()
  const names = connectorNamesOf(tools.filter(tool => tool.mcp))
  const outline = await readOutline($, tools, reading)

  await update($, contextDetail, () => detail)
  await update($, promptOutline, () => outline)

  if (JSON.stringify(await read($, connectorNames)) !== JSON.stringify(names)) {
    await update($, connectorNames, () => names)
  }
}

// The system prompt as the engine composes it for this session, and the
// conversation in the Messages API's form, reminders and all. Null when the
// engine answers neither.
async function readPrompt($: EngineInterface, tools: readonly { name: string; mcp: boolean }[], reading: SessionContextUsage | null): Promise<PromptSource | null> {
  const [composed, messages] = await Promise.all([
    $.prompt.compose().catch(() => null),
    $.session.messages({ as: 'api' }).catch(() => null),
  ])

  if (composed === null && messages === null) {
    return null
  }

  const breakdown = reading?.breakdown

  return {
    sections: composed?.sections ?? [],
    tools,
    mcpTools: breakdown?.mcpTools ?? [],
    categories: breakdown?.categories ?? [],
    messages: (messages ?? []) as unknown as ApiMessage[],
  }
}

async function readOutline($: EngineInterface, tools: readonly { name: string; mcp: boolean }[], reading: SessionContextUsage | null) {
  const source = await readPrompt($, tools, reading)

  return source === null ? null : promptOutlineOf(source)
}

// The copy button beside a part's tokens: the part's whole text as the
// request holds it now, read afresh (the pane stores no text), then a toast.
export async function copyPromptPart($: EngineInterface, key: string, label: string, surface: RenderSurface) {
  const reading = await $.session.usage({ breakdown: 'summary' }).then(u => u.context).catch(() => null)
  const source = await readPrompt($, await $.tool.list(), reading)
  const text = source === null ? null : promptTextOf(source, key)

  if (text === null || text === '') {
    await $.ui.toast(`Nothing to copy for ${label}`)

    return
  }

  const copied = await $.ui.copy({ text, surface })

  await $.ui.toast(copied.isCopied ? `Copied ${label} (${tokensLabel(estimateTokens(text))} tokens)` : `Couldn't copy ${label}`)
}

export async function openDetails($: EngineInterface) {
  await refreshDetails($)

  return $.ui.open({ id: DETAILS_PANE, title: TITLE })
}

// Called from session.start, which another feature already hooks.
export async function registerDetailsCommand($: EngineInterface) {
  await $.command.register({ name: DETAILS_PANE, description: 'Show the session in detail: context by category, the prompt part by part, agents and MCP servers' })
}

export function registerDetails(on: On) {
  on('command.run', { command: DETAILS_PANE }, async $ => {
    await openDetails($)

    return {}
  })
}
