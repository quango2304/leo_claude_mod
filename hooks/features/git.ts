import { atom, read, update } from 'claude-code'
import type { EngineInterface, Timer } from 'claude-code'

import type { Git } from '../../types'

// The branch the session's directory is on, and whether that directory is a
// linked worktree (a `git worktree add` checkout, as Claude's own worktree
// sessions are). Read when the session starts, after each turn, and every
// few seconds between, so a checkout made in another terminal shows up too.
const git = atom({ plugin: 'leo-mods', key: 'git' } as const, null as Git)

const POLL_MS = 10_000
// Past this many characters a branch name is cut with "…", so a long one
// doesn't push into the meters.
const MAX_BRANCH = 32

let poller: Timer | null = null

// "main", "feat/login-flow", or the short commit on a detached HEAD.
export function branchLabel(branch: string) {
  return branch.length <= MAX_BRANCH ? branch : `${branch.slice(0, MAX_BRANCH - 1)}…`
}

// A linked worktree keeps its own git dir (.git/worktrees/<name>) apart from
// the repository's common one; the main checkout, a submodule and a bare
// clone have the two the same.
export function isWorktree(gitDir: string, commonDir: string) {
  return gitDir.replace(/\/+$/, '') !== commonDir.replace(/\/+$/, '')
}

async function git$($: EngineInterface, args: string[]) {
  try {
    const { exitCode, stdout } = await $.process.run(['git', ...args], { timeoutMs: 5000 })

    return exitCode === 0 ? stdout.trim() : null
  } catch {
    return null
  }
}

async function readGit($: EngineInterface): Promise<Git> {
  const dirs = await git$($, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'])

  if (dirs === null) {
    return null
  }

  const [gitDir = '', commonDir = gitDir, root = ''] = dirs.split('\n')
  // symbolic-ref names the branch even before its first commit; on a
  // detached HEAD it fails and the short commit stands in.
  const branch = (await git$($, ['symbolic-ref', '--short', '-q', 'HEAD'])) ?? (await git$($, ['rev-parse', '--short', 'HEAD']))

  return branch === null || branch === '' ? null : { branch, worktree: isWorktree(gitDir, commonDir), root }
}

// Reads the branch and stores it when it changed, so the line only redraws
// then; starts the poll on the first call.
export async function refreshGit($: EngineInterface) {
  const next = await readGit($)
  const current = await read($, git)

  if (next?.branch !== current?.branch || next?.worktree !== current?.worktree || next?.root !== current?.root) {
    await update($, git, () => next)
  }

  if (poller === null) {
    poller = $.clock.every(POLL_MS, () => void refreshGit($))
  }
}
