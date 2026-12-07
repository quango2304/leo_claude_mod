import type { On } from 'claude-code'
import { expect, mock, test, type TestBody } from 'claude-code/testing'

import { branchLabel, isWorktree } from '../hooks/features/git'

const PROPS = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} }

// A linked worktree has its own git dir under the common one; the main
// checkout has the two the same.
test('a linked worktree is told apart from the main checkout', async () => {
  expect(isWorktree('/repo/.git', '/repo/.git')).toBe(false)
  expect(isWorktree('/repo/.git/', '/repo/.git')).toBe(false)
  expect(isWorktree('/repo/.git/worktrees/login-flow', '/repo/.git')).toBe(true)
})

test('a long branch name is cut so it stays clear of the meters', async () => {
  expect(branchLabel('main')).toBe('main')
  expect(branchLabel('a'.repeat(32))).toBe('a'.repeat(32))
  expect(branchLabel('feat/a-very-long-branch-name-that-keeps-going')).toBe('feat/a-very-long-branch-name-th…')
})

type Repo = { branch: string; worktree: boolean }

// Stands for the engine through a session start, and answers the plugin's
// git commands as `repo` says at the time they run: a repository on its
// branch, in a linked worktree or the main checkout.
function fakeEngine(on: On, repo: Repo) {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, {})
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { context: { window: 200_000 }, rateLimits: [] } as never }))
  on('session.id', () => ({ value: 'test' }))
  on('process.run', (_, e) => {
    const args = e.argv.slice(1).join(' ')
    const stdout = args.startsWith('rev-parse --path-format')
      ? `${repo.worktree ? '/repo/.git/worktrees/x' : '/repo/.git'}\n/repo/.git\n`
      : args.startsWith('symbolic-ref') ? `${repo.branch}\n` : ''

    return { value: { exitCode: 0, stdout, stderr: '' } as never }
  })

  return clock
}

async function summaryAlt($: Parameters<TestBody>[0]) {
  const desktop = await $.ui.mount({ plugin: 'leo-mods', surface: 'desktop', component: 'AbovePrompt', props: PROPS })
  const [, summary] = await desktop.findAll({ type: 'Svg' })
  await desktop.unmount()

  return summary?.props.alt
}

// The branch heads the summary on the desktop, and leads the terminal line.
test('the branch and worktree show on both surfaces', async ($, on) => {
  fakeEngine(on, { branch: 'feat/login-flow', worktree: true })
  // The footer labels the plugin hands down to the terminal's own drawing.
  let modes: readonly string[] = []
  on('ui.render', { component: 'SessionMode' }, (_, e, next) => {
    modes = e.props.modes

    return next(e)
  })

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  expect(await summaryAlt($)).toBe('⎇ feat/login-flow (worktree) · $0.00')

  await $.ui.mount({ plugin: 'leo-mods', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect(modes[0]).toStartWith('⎇ feat/login-flow (worktree) · cache ')
})

// A checkout made outside the session shows up on the next poll.
test('the main checkout shows its branch, and a switch shows up', async ($, on) => {
  const repo = { branch: 'main', worktree: false }
  const clock = fakeEngine(on, repo)

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  expect(await summaryAlt($)).toBe('⎇ main · $0.00')

  repo.branch = 'fix/typo'
  await clock.advance(10_000)
  expect(await summaryAlt($)).toBe('⎇ fix/typo · $0.00')
})
