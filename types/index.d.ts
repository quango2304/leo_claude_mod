export type Mood = 'idle' | 'typing' | 'waiting' | 'working' | 'done'

export type Usd = number | null

export type Percent = number | null

// The session directory's branch (or short commit when detached), and
// whether it is a linked worktree; null outside a git repository.
export type Git = { branch: string; worktree: boolean } | null

// What the context holds, as /context breaks it down: the tokens in use, the
// window they count against, each category's share, and the MCP servers whose
// tools it carries (how many, how many loaded now, their schemas' tokens).
export type McpServer = { name: string; tools: number; loaded: number; tokens: number; toolNames: string[] }
export type ContextDetail = { tokens: number; window: number; categories: { name: string; tokens: number; color: string }[]; mcp: McpServer[] } | null

// A subagent or teammate of the session, for the details pane: what it is
// (type, model), what it's doing (its latest progress summary, else its task),
// how it stands, since when, and its tokens.
export type AgentRow = { id: string; type: string; model: string | null; doing: string; status: string; startTime: number; tokens: number }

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
      agents: AgentRow[]
      // The MCP servers whose tools the details pane lists, opened by a click.
      mcpOpen: string[]
      // What names a claude.ai connector, by its MCP server's id.
      connectors: Record<string, { origin?: string; words: Record<string, string[]> }>
    }
  }
}
