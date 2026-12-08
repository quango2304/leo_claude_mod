import type { On } from 'claude-code'
import { mock } from 'claude-code/testing'

// Stands for the engine through a session start, and answers the plugin's
// git commands as `repo` says at the time they run: a repository on its
// branch, in a linked worktree or the main checkout; null, none. `opened`
// lists the panes the plugin asked for.
export type Repo = { branch: string; worktree: boolean } | null

export function fakeEngine(on: On, repo: Repo) {
  const clock = mock.clock(on)
  const opened: string[] = []
  mock.store(on)
  mock.env(on, {})
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { context: { window: 200_000 }, rateLimits: [] } as never }))
  on('session.id', () => ({ value: 'test' }))
  on('command.register', () => ({ value: { command: 'session-details', dispose: async () => {} } as never }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } as never }
  })
  on('process.run', (_, e) => {
    const args = e.argv.slice(1).join(' ')
    const stdout =
      repo === null ? '' : args.startsWith('rev-parse --path-format')
        ? `${repo.worktree ? '/repo/.git/worktrees/x' : '/repo/.git'}\n/repo/.git\n/repo\n`
        : args.startsWith('symbolic-ref') ? `${repo.branch}\n` : ''

    return { value: { exitCode: repo === null ? 128 : 0, stdout, stderr: '' } as never }
  })

  return { clock, opened }
}
