import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentRow, ContextDetail, Git, Limit, Mood, Percent, PromptNode, Usd } from '../types'
import { agentStatusText, listedMcp, modelLabel, tokensLabel } from './details'
import { agentsLabel, registerActivity } from './features/activity'
import { DETAILS_PANE, isDetailsOpen, openDetails, registerDetails } from './features/details'
import { branchLabel } from './features/git'
import { registerMascot } from './features/mascot'
import { cacheMeter, costColor, costLabel, registerUsage, usageMeters } from './features/usage'
import { MASCOT_HEIGHT, MASCOT_WIDTH, MOOD_LABEL, svgMascot } from './mascot'
import { BRANCH_COLOR, branchText, ICON_SIZE, type Meter, meterAlt, meterSize, meterText, PLACEHOLDER_METERS, SUMMARY_GRAY, type Summary, svgBranchMark, svgMeter, textMeter, WORKTREE_COLOR } from './meters'

// The line reads each feature's value through its own atom on the same
// state key: the engine only follows $ and state reads within one file.
const contextPercent = atom({ plugin: 'leo-mods', key: 'contextPercent' } as const, null as Percent)
const limits = atom({ plugin: 'leo-mods', key: 'limits' } as const, [] as Limit[])
const costUsd = atom({ plugin: 'leo-mods', key: 'costUsd' } as const, null as Usd)
const runningAgents = atom({ plugin: 'leo-mods', key: 'runningAgents' } as const, 0)
const cacheLeftMs = atom({ plugin: 'leo-mods', key: 'cacheLeftMs' } as const, null as number | null)
const cacheTtlMs = atom({ plugin: 'leo-mods', key: 'cacheTtlMs' } as const, null as number | null)
const mascotMood = atom({ plugin: 'leo-mods', key: 'mascotMood' } as const, 'idle' as Mood)
const mascotFrame = atom({ plugin: 'leo-mods', key: 'mascotFrame' } as const, 0)
const nowMs = atom({ plugin: 'leo-mods', key: 'nowMs' } as const, 0)
const git = atom({ plugin: 'leo-mods', key: 'git' } as const, null as Git)
const contextDetail = atom({ plugin: 'leo-mods', key: 'contextDetail' } as const, null as ContextDetail)
const agents = atom({ plugin: 'leo-mods', key: 'agents' } as const, [] as AgentRow[])
const mcpOpen = atom({ plugin: 'leo-mods', key: 'mcpOpen' } as const, [] as string[])
const connectorNames = atom({ plugin: 'leo-mods', key: 'connectorNames' } as const, {} as Record<string, string>)
const promptOutline = atom({ plugin: 'leo-mods', key: 'promptOutline' } as const, null as PromptNode[] | null)
const promptOpen = atom({ plugin: 'leo-mods', key: 'promptOpen' } as const, [] as string[])

// The details pane's bars, wider than the line's.
const PANE_BAR_PX = 300
// The Client over the dog that catches a click on her. Its height counts in
// rows of text, and "100%" of her box came out one row on the desktop, a strip
// along her top: three rows cover her (39px); what hangs below is clipped.
const DOG_HIT = 'dog-hit'
const DOG_HIT_ROWS = 3

// What the line shows: the summary (git branch, cost, agents) and
// the meters (cache, context, 5h, week).
async function readLine($: EngineInterface): Promise<{ summary: Summary; meters: Meter[] }> {
  const cache = cacheMeter(await read($, cacheLeftMs), await read($, cacheTtlMs))
  const shown = [...(cache === null ? [] : [cache]), ...usageMeters(await read($, contextPercent), await read($, limits), await read($, nowMs))]
  // Until the first response some meters have no reading yet (the cache, the
  // context, the rate limits): each keeps its placeholder, so none pops in
  // later and the line holds its shape.
  const meters = cache === null ? PLACEHOLDER_METERS.map(placeholder => shown.find(m => m.name === placeholder.name) ?? placeholder) : shown
  const cost = await read($, costUsd)
  const repo = await read($, git)
  const summary = {
    branch: repo?.branch ?? null,
    worktree: repo?.worktree ?? false,
    cost: cost === null ? '' : costLabel(cost),
    costColor: costColor(cost ?? 0),
    agents: agentsLabel(await read($, runningAgents)),
  }

  // Before the first response there's no context reading and the cost is $0
  // (never absent in the CLI).
  if ((await read($, contextPercent)) === null && (cost ?? 0) === 0) {
    return { summary: { ...summary, cost: costLabel(0) }, meters: PLACEHOLDER_METERS }
  }

  return { summary, meters }
}

// To add a feature: write hooks/features/<name>.ts exporting register<Name>(on)
// and a formatter; declare its atom here and add its meter or label in readLine.
export const register: Register = on => {
  registerUsage(on)
  registerActivity(on)
  registerMascot(on)
  registerDetails(on)

  // The terminal draws a mod's footer labels, so there the line is one label:
  // "⎇ main · 2 agents · context ▰▰▱▱▱ 42% · 5h ▰▱▱▱▱ 23% · $0.13".
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    // Nothing read off the terminal: a read here would redraw this hook on
    // every change of the line, for nothing.
    if (e.surface !== 'terminal') {
      return next(e)
    }

    const line = await readLine($)

    const { summary } = line
    // The terminal's line can't cut a label itself: a long branch is cut here.
    const text = [
      branchText({ ...summary, branch: summary.branch === null ? null : branchLabel(summary.branch) }),
      summary.agents,
      ...line.meters.map(m => [m.name, textMeter(m.percent), meterText(m), m.detail].filter(Boolean).join(' ')),
      summary.cost,
    ].filter(Boolean).join(' · ')

    return next({ ...e, props: { ...e.props, modes: [...e.props.modes, text] } })
  })

  // The desktop app asks for footer labels but doesn't draw them, so there
  // the line goes above the prompt (see meters.ts): the dog, then the branch
  // over the cost and agents, at the left, the meters at the right. Only the
  // summary gives way where the column is narrow, as beside an open pane: its
  // Text ends in "…"; the dog and the meters are SVGs, which a squeeze would
  // scale down.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.hasSurvey) {
      return next(e)
    }

    const line = await readLine($)

    const { Box, Client, Svg, Text } = $.ui.resolve(e)
    const { summary } = line
    const mood = await read($, mascotMood)
    const frame = await read($, mascotFrame)
    const branchColor = summary.worktree ? WORKTREE_COLOR : BRANCH_COLOR

    return (
      <Box justifyContent="space-between" alignItems="center" gap={3}>
        <Box alignItems="center" gap={2} flexShrink={1} minWidth={0}>
          {/* Clicking the dog opens the details pane: a see-through Client
              (dogHit.tsx) over her catches the click, as an Svg takes none. */}
          <Box position="relative" flexShrink={0}>
            <Svg source={svgMascot(mood, frame)} alt={`Mascot, ${MOOD_LABEL[mood]}`} width={MASCOT_WIDTH} height={MASCOT_HEIGHT} />
            <Box position="absolute" top={0} left={0} width="100%" height="100%">
              <Client key={DOG_HIT} module="./dogHit.tsx" width="100%" height={DOG_HIT_ROWS} />
            </Box>
          </Box>
          <Box key="summary" flexDirection="column" flexShrink={1} minWidth={0}>
            {summary.branch !== null && (
              <Box alignItems="center" gap={1} minWidth={0}>
                <Svg source={svgBranchMark(branchColor)} alt="" width={ICON_SIZE} height={ICON_SIZE} />
                <Text size="footnote" weight="semibold" color={branchColor} wrap="truncate">
                  {summary.branch}
                </Text>
                {summary.worktree && (
                  <Box flexShrink={0}>
                    <Text size="caption" weight="semibold" color={WORKTREE_COLOR}>
                      worktree
                    </Text>
                  </Box>
                )}
              </Box>
            )}
            <Text size="footnote" tabular wrap="truncate">
              <Text weight="bold" color={summary.costColor}>
                {summary.cost}
              </Text>
              {summary.agents !== null && <Text color={SUMMARY_GRAY}> · {summary.agents}</Text>}
            </Text>
          </Box>
        </Box>
        <Box alignItems="center" gap={2} flexShrink={0}>
          {line.meters.map(m => (
            <Svg key={m.name} source={svgMeter(m)} alt={meterAlt(m)} {...meterSize(m)} />
          ))}
        </Box>
      </Box>
    )
  })

  // A click on the dog opens the details pane, and closes it when it's open.
  on('ui.message', async ($, e, next) => {
    const data = e.data as { open?: string } | null

    if (e.element === DOG_HIT && data?.open === 'details') {
      if (await isDetailsOpen($)) {
        await $.ui.close({ id: DETAILS_PANE })
      } else {
        await openDetails($)
      }
    }

    return next(e)
  })

  // The details pane: what the line doesn't show. The context by category
  // (an SVG bar on the desktop, a text bar in the terminal), the request the
  // model gets part by part, the agents with their model and what they're
  // doing, and the MCP servers connected.
  on('ui.render', { component: 'Pane', requestId: DETAILS_PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    const Svg = 'Svg' in elements ? elements.Svg : null
    const now = await read($, nowMs)
    const detail = await read($, contextDetail)
    const rows = await read($, agents)
    const percent = await read($, contextPercent)
    const open = await read($, mcpOpen)
    const servers = detail === null ? [] : listedMcp(detail.mcp, await read($, connectorNames))
    const outline = await read($, promptOutline)
    const opened = await read($, promptOpen)
    const { Button } = elements

    const section = (title: string, ...body: unknown[]) => (
      <Box key={title} flexDirection="column" marginBottom={1}>
        <Text bold>{title}</Text>
        {body as never}
      </Box>
    )
    const contextBar = (d: NonNullable<ContextDetail>) => {
      const meter: Meter = { name: 'context', percent: percent ?? (d.tokens / d.window) * 100, detail: `${tokensLabel(d.tokens)} / ${tokensLabel(d.window)} tokens` }

      return Svg === null ? (
        <Text key="bar">{[textMeter(meter.percent), meterText(meter), meter.detail].join(' ')}</Text>
      ) : (
        <Svg key="bar" source={svgMeter(meter, PANE_BAR_PX)} alt={meterAlt(meter)} width={PANE_BAR_PX} height={meterSize(meter).height} />
      )
    }
    // One part of the request: a click opens it to its first lines and the
    // parts it holds, another closes it. A part with neither is a plain row.
    const promptPart = (node: PromptNode, depth: number): unknown => {
      const isOpenable = (node.children?.length ?? 0) > 0 || (node.preview?.length ?? 0) > 0
      const isOpen = isOpenable && opened.includes(node.key)
      const facts = [node.note, node.tokens === null ? null : `~${tokensLabel(node.tokens)}`].filter(Boolean).join(' · ')
      const words = [node.label, ...(facts === '' ? [] : [<Text key="facts" dimColor> {facts}</Text>])]

      return (
        <Box key={node.key} flexDirection="column" paddingLeft={depth === 0 ? 0 : 2}>
          {isOpenable ? (
            <Button
              key={`prompt:${node.key}`}
              label={node.label}
              plain
              onPress={() => update($, promptOpen, keys => (keys.includes(node.key) ? keys.filter(k => k !== node.key) : [...keys, node.key]))}
            >
              <Text dimColor>{isOpen ? '▾' : '▸'}</Text> {words}
            </Button>
          ) : (
            <Text wrap="truncate">  {words}</Text>
          )}
          {isOpen && (node.preview?.length ?? 0) > 0 && (
            <Box flexDirection="column" paddingLeft={4}>
              {node.preview!.map((line, i) => (
                <Text key={`line:${i}`} dimColor wrap="truncate">
                  {line}
                </Text>
              ))}
              {(node.more ?? 0) > 0 && <Text dimColor italic>(+{node.more} more lines)</Text>}
            </Box>
          )}
          {isOpen && ((node.children ?? []).map(child => promptPart(child, depth + 1)) as never)}
        </Box>
      )
    }
    const statusColor = (status: string) => (status === 'running' ? 'success' : status === 'failed' || status === 'killed' ? 'error' : status === 'waiting' ? 'warning' : 'inactive')

    return (
      <Box flexDirection="column">
        {section(
          'Context',
          detail === null ? <Text dimColor>No response yet.</Text> : contextBar(detail),
          ...(detail?.categories ?? []).map(c => (
            <Box key={c.name} gap={1}>
              <Text color={c.color}>■</Text>
              <Text>{c.name}</Text>
              <Text dimColor>{tokensLabel(c.tokens)}</Text>
            </Box>
          )),
        )}
        {section(
          'Prompt',
          ...(outline === null ? [<Text dimColor>Known after the first response.</Text>] : outline.map(node => promptPart(node, 0))),
        )}
        {section(
          'Agents',
          ...(rows.length === 0
            ? [<Text dimColor>None in this session yet.</Text>]
            : rows.map(a => (
                <Box key={a.id} flexDirection="column">
                  <Box gap={1}>
                    <Text color={statusColor(a.status)}>●</Text>
                    <Text bold>{a.type}</Text>
                    {modelLabel(a.model) !== null && <Text dimColor>{modelLabel(a.model)}</Text>}
                    <Text dimColor>· {agentStatusText(a.status, a.startTime, now)}</Text>
                    {a.tokens > 0 && <Text dimColor>· {tokensLabel(a.tokens)} tokens</Text>}
                  </Box>
                  <Text wrap="truncate" maxLines={2}>  {a.doing}</Text>
                </Box>
              ))),
        )}
        {section(
          'MCP servers',
          ...(detail === null
            ? [<Text dimColor>Known after the first response.</Text>]
            : servers.length === 0
              ? [<Text dimColor>None connected.</Text>]
              : servers.map(m => (
                  <Box key={m.key} flexDirection="column">
                    <Button
                      key={`mcp:${m.key}`}
                      label={m.name}
                      plain
                      onPress={() => update($, mcpOpen, keys => (keys.includes(m.key) ? keys.filter(k => k !== m.key) : [...keys, m.key]))}
                    >
                      <Text dimColor>{open.includes(m.key) ? '▾' : '▸'}</Text> <Text color="success">●</Text> {m.name}{' '}
                      <Text dimColor>
                        {m.connector ? 'connector · ' : ''}
                        {m.tools} {m.tools === 1 ? 'tool' : 'tools'}
                        {m.loaded < m.tools ? ` (${m.loaded} loaded)` : ''} · {tokensLabel(m.tokens)}
                      </Text>
                    </Button>
                    {open.includes(m.key) && (
                      <Box flexDirection="column" paddingLeft={4}>
                        {m.toolNames.map(name => (
                          <Text key={name} dimColor>
                            {name}
                          </Text>
                        ))}
                      </Box>
                    )}
                  </Box>
                ))),
        )}
      </Box>
    )
  })
}
