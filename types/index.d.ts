export type Mood = 'idle' | 'typing' | 'waiting' | 'working' | 'done'

export type Usd = number | null

export type Percent = number | null

// The session directory's branch (or short commit when detached), whether it
// is a linked worktree, and its top folder; null outside a git repository.
export type Git = { branch: string; worktree: boolean; root: string } | null

// What the context holds, as /context breaks it down: the tokens in use, the
// window they count against, and each category's share.
export type ContextDetail = { tokens: number; window: number; categories: { name: string; tokens: number; color: string }[] } | null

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
      contextDetail: ContextDetail
    }
  }
}
