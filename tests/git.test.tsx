import { expect, test, type TestBody } from 'claude-code/testing'

import { branchLabel, isWorktree } from '../hooks/features/git'
import { fakeEngine } from './engine'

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

// The desktop summary's words: the branch (with its tag), then the cost.
async function summaryWords($: Parameters<TestBody>[0]) {
  const desktop = await $.ui.mount({ plugin: 'leo-mods', surface: 'desktop', component: 'AbovePrompt', props: PROPS })
  const summary = await desktop.find({ key: 'summary' })
  await desktop.unmount()

  return summary?.text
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
  expect(await summaryWords($)).toBe('feat/login-flowworktree$0.00')

  await $.ui.mount({ plugin: 'leo-mods', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect(modes[0]).toStartWith('⎇ feat/login-flow (worktree) · cache ')
})

// A checkout made outside the session shows up on the next poll.
test('the main checkout shows its branch, and a switch shows up', async ($, on) => {
  const repo = { branch: 'main', worktree: false }
  const { clock } = fakeEngine(on, repo)

  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  expect(await summaryWords($)).toBe('main$0.00')

  repo.branch = 'fix/typo'
  await clock.advance(10_000)
  expect(await summaryWords($)).toBe('fix/typo$0.00')
})
