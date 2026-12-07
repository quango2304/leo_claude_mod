import { atom, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import { refreshGit } from './git'
import { noteTurnEnd } from './mascot'

// What the session is doing: how many subagents are running.
const runningAgents = atom({ plugin: 'leo-mods', key: 'runningAgents' } as const, 0)

const POLL_MS = 2000

let poller: Timer | null = null

// "2 agents", or null when none are running.
export function agentsLabel(running: number) {
  if (running === 0) {
    return null
  }

  return running === 1 ? '1 agent' : `${running} agents`
}

// Counts running subagents, and polls while any are, since a subagent can
// finish between turns.
async function refreshAgents($: EngineInterface) {
  const agents = await $.agent.list()
  const running = agents.filter(a => a.status === 'running').length
  await update($, runningAgents, () => running)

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
