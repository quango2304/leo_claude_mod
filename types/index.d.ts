export type Mood =
  | 'idle'
  | 'typing'
  | 'thinking'
  | 'charging'
  | 'working'
  | 'permission'
  | 'question'
  | 'done'
  | 'error'
  | 'aborted'
  | 'compacting'

// The mascot shown, and those there are to pick from.
export type MascotChoice = { id: string; available: { id: string; label: string }[] }

export type Usd = number | null

export type Percent = number | null

// The session directory's branch (or short commit when detached), and
// whether it is a linked worktree; null outside a git repository.
export type Git = { branch: string; worktree: boolean } | null

// What the context holds, as /context breaks it down: the tokens in use, the
// window they count against, each category's share, and the MCP servers whose
// tools it carries (how many, how many loaded now, their schemas' tokens).
export type McpServer = { name: string; tools: number; loaded: number; tokens: number; toolNames: string[] }
// A category's `id` and `kind` (used, buffer, free) are /context's; the pane
// colors it by its id (categoryColor).
export type ContextCategory = { id: string | null; kind: string; name: string; tokens: number }
export type ContextDetail = { tokens: number; window: number; categories: ContextCategory[]; mcp: McpServer[] } | null

// A subagent or teammate of the session, for the details pane: what it is
// (type, model), what it's doing (its latest progress summary, else its task),
// how it stands, since when, and its tokens.
export type AgentRow = { id: string; type: string; model: string | null; doing: string; status: string; startTime: number; tokens: number }

// One part of the request the model gets, for the details pane's Prompt
// section: a system prompt section, a group of tools, a message, a reminder
// in one. `tokens` is an estimate (null where none is known), `preview` the
// first lines of its text and `more` how many lines follow them; `children`
// are what it opens to. `text`, its whole text, is worked out only for a copy
// (promptTextOf), never stored.
export type PromptNode = { key: string; label: string; tokens: number | null; note?: string; preview?: string[]; more?: number; children?: PromptNode[]; text?: string }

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
      mascotLevel: number
      mascot: MascotChoice
      git: Git
      contextDetail: ContextDetail
      agents: AgentRow[]
      // The MCP servers whose tools the details pane lists, opened by a click.
      mcpOpen: string[]
      // A claude.ai connector's likely name, by its MCP server's id.
      connectorNames: Record<string, string>
      // The request's parts in the order the model reads them (system prompt,
      // tools, messages); null until the pane first opens.
      promptOutline: PromptNode[] | null
      // The Prompt section's parts opened by a click, by key.
      promptOpen: string[]
    }
  }
}
