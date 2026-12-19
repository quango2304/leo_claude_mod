import type { Elements, RenderElement, RenderNode, RenderSurface } from 'claude-code'

import type { AgentRow, ContextDetail, MascotChoice, PromptNode } from '../types'
import { agentStatusText, categoryColor, type ListedMcp, modelLabel, shareLabel, tokensLabel } from './details'
import { SHARE_HEIGHT, SHARE_WIDTH, svgShare, svgStack } from './meters'

// How the details pane is drawn (register.tsx reads its values and hands them
// here). Each section has a small gray title with its total at the right; each
// row has its name at the left and its figures at the right, the tokens last,
// so they line up in a column. On the desktop the context is one bar split by
// category in the legend's colors, and a row of the Prompt and MCP sections
// carries a small bar of its share; the terminal draws the bar in blocks.

export type PaneData = {
  now: number
  detail: ContextDetail
  percent: number | null
  agents: readonly AgentRow[]
  servers: readonly ListedMcp[]
  mcpOpen: readonly string[]
  mascot: MascotChoice
  pickMascot: (id: string) => Promise<unknown>
  outline: readonly PromptNode[] | null
  promptOpen: readonly string[]
  toggleMcp: (key: string) => Promise<unknown>
  togglePrompt: (key: string) => Promise<unknown>
  copyPrompt: (key: string, label: string, surface: RenderSurface) => Promise<unknown>
}

// Drawn at this width, the pane scales the bar down to its column.
const STACK_PX = 640
const TERMINAL_CELLS = 40

// The share bars' colors: the Prompt parts' as the context bar colors the
// same tokens, the MCP servers' as its MCP tools.
const PART_COLORS: Record<string, string> = {
  system: categoryColor('system_prompt', 0),
  tools: categoryColor('system_tools', 0),
  messages: categoryColor('messages', 0),
}
const MCP_COLOR = categoryColor('mcp_tools', 0)

function statusColor(status: string) {
  return status === 'running' ? 'success' : status === 'failed' || status === 'killed' ? 'error' : status === 'waiting' ? 'warning' : 'inactive'
}

export function detailsPane(el: Elements[RenderSurface], surface: RenderSurface, data: PaneData): RenderElement {
  const { Box, Button, Text } = el
  // Pictures only where the surface draws them: the terminal's table can
  // answer for an Svg it then leaves out, so the surface decides, not the table.
  const Svg = surface !== 'terminal' && 'Svg' in el ? el.Svg : null

  const header = (title: string, aside: string | null) => (
    <Box key={`head:${title}`} justifyContent="space-between" alignItems="flex-end" gap={2}>
      <Text size="caption" weight="semibold" bold dimColor>
        {title.toUpperCase()}
      </Text>
      {aside !== null && aside !== '' && (
        <Text size="caption" dimColor tabular>
          {aside}
        </Text>
      )}
    </Box>
  )
  const section = (title: string, aside: string | null, body: RenderNode[]) => (
    <Box key={title} flexDirection="column" marginBottom={1}>
      {header(title, aside)}
      {body as never}
    </Box>
  )
  // A row: what it is at the left, cut where room runs out; its figures at
  // the right, kept whole.
  const row = (key: string, left: RenderNode[], right: RenderNode[], leftGap = 1) => (
    <Box key={key} justifyContent="space-between" alignItems="center" gap={2}>
      <Box flexShrink={1} minWidth={0} alignItems="center" gap={leftGap}>
        {left as never}
      </Box>
      <Box flexShrink={0} alignItems="center" gap={1}>
        {right as never}
      </Box>
    </Box>
  )
  const tokens = (n: number, size?: 'footnote') => (
    <Text key="tokens" size={size} tabular>
      {tokensLabel(n)}
    </Text>
  )
  const note = (text: string | undefined, key = 'note') =>
    text === undefined || text === '' ? [] : [
      <Text key={key} size="footnote" dimColor>
        {text}
      </Text>,
    ]
  const share = (fraction: number, color: string, key = 'share') =>
    Svg === null || !(fraction > 0) ? [] : [<Svg key={key} source={svgShare(fraction, color)} alt="" width={SHARE_WIDTH} height={SHARE_HEIGHT} />]
  // A part's copy button, after its tokens in a slot of its own so the column
  // holds still: on the desktop it shows while the pointer is on the row (the
  // row's keyed Box, which the slot must not take over with a key of its own).
  const copy = (node: PromptNode) =>
    Svg === null ? [] : [
      <Box width={2} flexShrink={0} justifyContent="flex-end">
        <Box display="none" hover={{ display: 'flex' }}>
          <Button key={`copy:${node.key}`} label="⧉" plain dimColor onPress={press => data.copyPrompt(node.key, node.label, press.surface)}>
            ⧉
          </Button>
        </Box>
      </Box>,
    ]

  // The open/closed arrow in a slot of its own, so the names after it line up;
  // empty for a row that opens to nothing.
  const arrow = (key: string | null, isOpen: boolean, press: () => unknown) => (
    <Box key="slot" width={2} flexShrink={0}>
      {key !== null && (
        <Button key={key} label={isOpen ? '▾' : '▸'} plain dimColor onPress={press}>
          {isOpen ? '▾' : '▸'}
        </Button>
      )}
    </Box>
  )

  // The context: the bar split by category, then each category with its
  // tokens and share of the window, the buffer and free space dimmed.
  const contextBody = (d: NonNullable<ContextDetail>) => {
    const colored = d.categories.map((c, i) => ({ ...c, color: categoryColor(c.id, i), faint: c.kind === 'free' ? 0.18 : c.kind === 'buffer' ? 0.45 : 1 }))
    const bar =
      Svg === null ? (
        <Text key="bar">
          {colored.map(c => {
            const cells = Math.round((c.tokens / d.window) * TERMINAL_CELLS)

            return cells === 0 ? null : (
              <Text key={c.name} color={c.color} dimColor={c.faint < 1}>
                {(c.faint < 1 ? '░' : '█').repeat(cells)}
              </Text>
            )
          })}
        </Text>
      ) : (
        <Box key="bar" marginY={1}>
          <Svg
            source={svgStack(colored.map(c => ({ color: c.color, tokens: c.tokens, opacity: c.faint })), d.window, STACK_PX)}
            alt={`Context ${shareLabel(d.tokens, d.window)} full`}
          />
        </Box>
      )

    return [
      bar,
      ...colored.map(c =>
        row(
          `cat:${c.name}`,
          [
            <Text key="dot" color={c.color} dimColor={c.faint < 1}>
              ●
            </Text>,
            <Text key="name" dimColor={c.faint < 1} wrap="truncate">
              {c.name}
            </Text>,
          ],
          [...note(shareLabel(c.tokens, d.window), 'share'), tokens(c.tokens)],
        ),
      ),
    ]
  }

  // A part of the request: a click on it or its arrow opens it to its first
  // lines and the parts it holds; a part with neither is a plain row. The
  // arrow sits in a slot of its own, so every name at one depth starts in
  // line; the top parts read semibold, those inside them smaller. Its tokens
  // are estimates, as the section's title says once.
  const promptPart = (node: PromptNode, depth: number, largest: number): RenderNode => {
    const isOpenable = (node.children?.length ?? 0) > 0 || (node.preview?.length ?? 0) > 0
    const isOpen = isOpenable && data.promptOpen.includes(node.key)
    const size = depth === 0 ? undefined : 'footnote'
    const press = () => data.togglePrompt(node.key)
    const slot = arrow(isOpenable ? `prompt:${node.key}:arrow` : null, isOpen, press)
    const name = (
      <Text size={size} weight={depth === 0 ? 'semibold' : undefined} wrap="truncate">
        {node.label}
      </Text>
    )
    const label = isOpenable ? (
      <Button key={`prompt:${node.key}`} label={node.label} plain onPress={press}>
        {name}
      </Button>
    ) : (
      <Box key="label" flexShrink={1} minWidth={0}>
        {name}
      </Box>
    )
    const figures = [
      ...note(node.note),
      ...(depth === 0 && node.tokens !== null ? share(node.tokens / largest, PART_COLORS[node.key] ?? MCP_COLOR) : []),
      ...(node.tokens === null ? [] : [tokens(node.tokens, size)]),
      ...copy(node),
    ]
    const childLargest = Math.max(1, ...(node.children ?? []).map(c => c.tokens ?? 0))

    return (
      <Box key={node.key} flexDirection="column" paddingLeft={depth === 0 ? 0 : 2}>
        {row(`row:${node.key}`, [slot, label], figures, 0)}
        {isOpen && (node.preview?.length ?? 0) > 0 && (
          <Box flexDirection="column" paddingLeft={4} marginBottom={(node.children?.length ?? 0) === 0 ? 'xs' : 0}>
            {node.preview!.map((line, i) => (
              <Text key={`line:${i}`} size="caption" mono dimColor wrap="truncate">
                {line}
              </Text>
            ))}
            {(node.more ?? 0) > 0 && (
              <Text size="caption" italic dimColor>
                +{node.more} more lines
              </Text>
            )}
          </Box>
        )}
        {isOpen && ((node.children ?? []).map(child => promptPart(child, depth + 1, childLargest)) as never)}
      </Box>
    )
  }

  const agentRow = (a: AgentRow) => (
    <Box key={a.id} flexDirection="column">
      {row(
        `agent:${a.id}`,
        [
          <Text key="dot" color={statusColor(a.status)}>
            ●
          </Text>,
          <Text key="type" weight="semibold" bold wrap="truncate">
            {a.type}
          </Text>,
          ...note(modelLabel(a.model) ?? undefined, 'model'),
        ],
        [...note(agentStatusText(a.status, a.startTime, data.now), 'status'), ...(a.tokens > 0 ? [tokens(a.tokens)] : [])],
      )}
      {a.doing !== '' && (
        <Box paddingLeft={2}>
          <Text size="footnote" dimColor wrap="truncate" maxLines={2}>
            {a.doing}
          </Text>
        </Box>
      )}
    </Box>
  )

  const mcpRow = (m: ListedMcp, largest: number) => {
    const isOpen = data.mcpOpen.includes(m.key)

    return (
      <Box key={m.key} flexDirection="column">
        {row(
          `mcp:${m.key}:row`,
          [
            arrow(`mcp:${m.key}:arrow`, isOpen, () => data.toggleMcp(m.key)),
            <Button key={`mcp:${m.key}`} label={m.name} plain onPress={() => data.toggleMcp(m.key)}>
              {m.name}
              {m.connector && (
                <Text size="caption" color="suggestion">
                  {' '}
                  connector
                </Text>
              )}
            </Button>,
          ],
          [
            ...note(`${m.tools} ${m.tools === 1 ? 'tool' : 'tools'}${m.loaded < m.tools ? ` · ${m.loaded} loaded` : ''}`),
            ...share(m.tokens / largest, MCP_COLOR),
            tokens(m.tokens),
          ],
          0,
        )}
        {isOpen && (
          <Box flexDirection="row" flexWrap="wrap" columnGap={2} paddingLeft={2} marginBottom="xs">
            {m.toolNames.map(name => (
              <Text key={name} size="footnote" mono dimColor>
                {name}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )
  }

  const { detail, outline, servers } = data
  const promptTotal = (outline ?? []).reduce((sum, n) => sum + (n.tokens ?? 0), 0)
  const promptLargest = Math.max(1, ...(outline ?? []).map(n => n.tokens ?? 0))
  const mcpTotal = servers.reduce((sum, m) => sum + m.tokens, 0)
  const mcpLargest = Math.max(1, ...servers.map(m => m.tokens))
  const running = data.agents.filter(a => a.status === 'running').length
  const contextAside =
    detail === null ? null : `${tokensLabel(detail.tokens)} / ${tokensLabel(detail.window)} · ${data.percent === null ? shareLabel(detail.tokens, detail.window) : `${Math.round(data.percent)}%`}`

  return (
    <Box flexDirection="column">
      {surface !== 'terminal' &&
        data.mascot.available.length > 1 &&
        section('Mascot', null, [
          <Box key="mascots" flexDirection="row" flexWrap="wrap" columnGap={2}>
            {data.mascot.available.map(m => (
              <Button key={`mascot:${m.id}`} label={`${m.id === data.mascot.id ? '●' : '○'} ${m.label}`} plain onPress={() => data.pickMascot(m.id)}>
                <Text size="footnote" bold={m.id === data.mascot.id}>
                  {m.id === data.mascot.id ? '●' : '○'} {m.label}
                </Text>
              </Button>
            ))}
          </Box>,
        ])}
      {section('Context', contextAside, detail === null ? [<Text dimColor>No response yet.</Text>] : contextBody(detail))}
      {section(
        'Prompt',
        outline === null ? null : `≈ ${tokensLabel(promptTotal)} tokens, estimated`,
        outline === null ? [<Text dimColor>Known after the first response.</Text>] : outline.map(node => promptPart(node, 0, promptLargest)),
      )}
      {section(
        'Agents',
        data.agents.length === 0 ? null : running > 0 ? `${running} running · ${data.agents.length}` : String(data.agents.length),
        data.agents.length === 0 ? [<Text dimColor>None in this session yet.</Text>] : data.agents.map(agentRow),
      )}
      {section(
        'MCP servers',
        detail === null || servers.length === 0 ? null : `${servers.length} · ${tokensLabel(mcpTotal)}`,
        detail === null
          ? [<Text dimColor>Known after the first response.</Text>]
          : servers.length === 0
            ? [<Text dimColor>None connected.</Text>]
            : servers.map(m => mcpRow(m, mcpLargest)),
      )}
    </Box>
  )
}
