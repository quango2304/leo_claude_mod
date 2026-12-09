import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import type { AgentRow } from '../../types'
import { refreshGit } from './git'
import { noteAgents, noteTurnEnd } from './mascot'

// What the session is doing: how many subagents are running, and each one
// in a row for the details pane.
const runningAgents = atom({ plugin: 'leo-mods', key: 'runningAgents' } as const, 0)
const agentRows = atom({ plugin: 'leo-mods', key: 'agents' } as const, [] as AgentRow[])

const POLL_MS = 2000

let poller: Timer | null = null

// "2 agents", or null when none are running.
export function agentsLabel(running: number) {
  if (running === 0) {
    return null
  }

  return running === 1 ? '1 agent' : `${running} agents`
}

const STATUS_ORDER = ['running', 'waiting', 'pending', 'idle', 'completed', 'failed', 'killed']

// The agents as the pane lists them: the busy ones first, then the newest.
export function agentRowsOf(
  agents: readonly { id: string; type: string; model?: string; label: string; description: string; status: string; startTime: number; tokenCount: number }[],
): AgentRow[] {
  const rank = (status: string) => {
    const at = STATUS_ORDER.indexOf(status)

    return at === -1 ? STATUS_ORDER.length : at
  }

  return agents
    .map(a => ({ id: a.id, type: a.type, model: a.model ?? null, doing: (a.label || a.description).trim(), status: a.status, startTime: a.startTime, tokens: a.tokenCount }))
    .sort((a, b) => rank(a.status) - rank(b.status) || b.startTime - a.startTime)
}

// Counts running subagents, and polls while any are, since a subagent can
// finish between turns.
async function refreshAgents($: EngineInterface) {
  const agents = await $.agent.list()
  const running = agents.filter(a => a.status === 'running').length
  const rows = agentRowsOf(agents)

  // Written only when changed: each write redraws the line and the pane, and
  // this polls every 2s while an agent runs.
  noteAgents(running, await $.clock.now())
  if ((await read($, runningAgents)) !== running) {
    await update($, runningAgents, () => running)
  }

  if (JSON.stringify(await read($, agentRows)) !== JSON.stringify(rows)) {
    await update($, agentRows, () => rows)
  }

  if (running > 0 && poller === null) {
    poller = $.clock.every(POLL_MS, () => void refreshAgents($))
  } else if (running === 0 && poller !== null) {
    poller.cancel()
    poller = null
  }
}

export function registerActivity(on: On) {
  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    await refreshAgents($)

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    noteTurnEnd(await $.clock.now(), e)
    await refreshAgents($)

    // A turn may have switched branch or moved the session into a worktree.
    if (e.agentId === undefined) {
      await refreshGit($)
    }

    return result
  })
}
