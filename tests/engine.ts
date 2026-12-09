import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'

// Stands for the engine through a session start, and answers the plugin's
// git commands as `repo` says at the time they run: a repository on its
// branch, in a linked worktree or the main checkout; null, none. `opened`
// lists the panes the plugin asked for, `closed` those it closed. `mcpTools`
// are the MCP tools the context breakdown and the tool list hold. `prompt`
// is what $.prompt.compose and $.session.messages({ as: 'api' }) answer, and
// `composed` counts the composes.
export type Repo = { branch: string; worktree: boolean } | null

export type FakePrompt = { sections: { id: string; text: string; scope: 'shared' | 'session' }[]; messages: unknown[] }

export function fakeEngine(
  on: On,
  repo: Repo,
  mcpTools: readonly { name: string; serverName: string; tokens: number; isLoaded: boolean; description?: string }[] = [],
  prompt: FakePrompt = { sections: [], messages: [] },
) {
  const clock = mock.clock(on)
  const opened: string[] = []
  const closed: string[] = []
  const composed = { count: 0 }
  mock.store(on)
  mock.env(on, {})
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: {
      context: {
        window: 200_000,
        ...(mcpTools.length === 0 ? {} : { tokens: 1000, breakdown: { totalTokens: 1000, maxTokens: 200_000, rawMaxTokens: 200_000, percentage: 0.5, categories: [], mcpTools } }),
      },
      rateLimits: [],
    } as never,
  }))
  on('session.id', () => ({ value: 'test' }))
  on('command.register', () => ({ value: { command: 'session-details' } as never }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } as never }
  })
  on('tool.list', () => ({ value: mcpTools.map(t => ({ name: t.name, description: t.description ?? '', mcp: true })) as never }))
  on('prompt.compose', () => {
    composed.count += 1

    return { sections: prompt.sections }
  })
  on('session.messages', () => ({ value: prompt.messages as never }))
  on('ui.close', (_, e) => {
    closed.push(e.id)

    return { value: undefined as never }
  })
  on('ui.panes', () => ({
    value: opened.filter((id, i) => opened.slice(0, i + 1).filter(o => o === id).length > closed.filter(c => c === id).length).map(id => ({ id, title: id })) as never,
  }))
  on('process.run', (_, e) => {
    const args = e.argv.slice(1).join(' ')
    const stdout =
      repo === null ? '' : args.startsWith('rev-parse --path-format')
        ? `${repo.worktree ? '/repo/.git/worktrees/x' : '/repo/.git'}\n/repo/.git\n`
        : args.startsWith('symbolic-ref') ? `${repo.branch}\n` : ''

    return { value: { exitCode: repo === null ? 128 : 0, stdout, stderr: '' } as never }
  })

  return { clock, opened, closed, composed }
}
