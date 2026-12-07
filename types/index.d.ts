export type Mood = 'idle' | 'typing' | 'working' | 'done'

export type Usd = number | null

export type Percent = number | null

// The session directory's branch (or short commit when detached), and
// whether it is a linked worktree; null outside a git repository.
export type Git = { branch: string; worktree: boolean } | null

export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

declare module 'claude-code' {
  interface PluginState {
    'leo-mods': {
      costUsd: Usd
      contextPercent: Percent
      limits: Limit[]
      runningAgents: number
      cacheAt: number | null
      cacheTtlMs: number | null
      cacheLeftMs: number | null
      nowMs: number
      mascotMood: Mood
      mascotFrame: number
      git: Git
    }
  }
}
