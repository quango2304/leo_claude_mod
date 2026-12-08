import { atom, read } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ContextDetail, Git, Limit, Mood, Percent, Usd } from '../types'
import { cacheText, limitResetText, tokensLabel } from './details'
import { agentsLabel, registerActivity } from './features/activity'
import { DETAILS_PANE, openDetails, registerDetails } from './features/details'
import { branchLabel } from './features/git'
import { registerMascot } from './features/mascot'
import { cacheMeter, costColor, costLabel, registerUsage, usageMeters } from './features/usage'
import { MASCOT_HEIGHT, MASCOT_WIDTH, MOOD_LABEL, svgMascot } from './mascot'
import { branchText, type Meter, meterAlt, meterSize, meterText, PLACEHOLDER_METERS, type Summary, summarySize, summaryText, svgMeter, svgSummary, textMeter } from './meters'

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
const cacheAt = atom({ plugin: 'leo-mods', key: 'cacheAt' } as const, null as number | null)

// The details pane's bars, wider than the line's.
const PANE_BAR_PX = 300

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
    branch: repo === null ? null : branchLabel(repo.branch),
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
    const line = await readLine($)

    if (e.surface !== 'terminal') {
      return next(e)
    }

    const { summary } = line
    const text = [
      branchText(summary),
      summary.agents,
      ...line.meters.map(m => [m.name, textMeter(m.percent), meterText(m), m.detail].filter(Boolean).join(' ')),
      summary.cost,
    ].filter(Boolean).join(' · ')

    return next({ ...e, props: { ...e.props, modes: [...e.props.modes, text] } })
  })

  // The desktop app asks for footer labels but doesn't draw them, so there
  // the line goes above the prompt, all SVG (see meters.ts): the dog, then the
  // branch over the cost and agents, at the left, the meters at
  // the right.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const line = await readLine($)

    if (e.surface !== 'desktop' || e.props.hasSurvey) {
      return next(e)
    }

    const { Box, Button, Svg } = $.ui.resolve(e)
    const { summary } = line
    const mood = await read($, mascotMood)
    const frame = await read($, mascotFrame)
    const size = summarySize(summary)

    return (
      // Keyed, so hovering anywhere on the line reveals its Details button.
      <Box key="leo-line" justifyContent="space-between" alignItems="center" gap={3}>
        <Box alignItems="center" gap={2}>
          <Svg source={svgMascot(mood, frame)} alt={`Mascot, ${MOOD_LABEL[mood]}`} width={MASCOT_WIDTH} height={MASCOT_HEIGHT} />
          <Svg source={svgSummary(summary)} alt={summaryText(summary)} width={size.width} height={size.height} />
          <Box display="none" hover={{ display: 'flex' }}>
            <Button key="details" plain dimColor onPress={() => openDetails($)}>
              Details
            </Button>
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
  // The details pane: each number of the line spelled out, with what's behind
  // it. SVG bars on the desktop, text bars in the terminal.
  on('ui.render', { component: 'Pane', requestId: DETAILS_PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text } = elements
    const Svg = 'Svg' in elements ? elements.Svg : null
    const now = await read($, nowMs)
    const detail = await read($, contextDetail)
    const windows = await read($, limits)
    const repo = await read($, git)
    const cost = (await read($, costUsd)) ?? 0
    const agents = agentsLabel(await read($, runningAgents))
    const cache = cacheText(await read($, cacheAt), await read($, cacheTtlMs), await read($, cacheLeftMs))

    const bar = (m: Meter) =>
      Svg === null ? (
        <Text key={m.name}>{[m.name.padEnd(8), textMeter(m.percent), meterText(m), m.detail].filter(Boolean).join(' ')}</Text>
      ) : (
        <Svg key={m.name} source={svgMeter(m, PANE_BAR_PX)} alt={meterAlt(m)} width={PANE_BAR_PX} height={meterSize(m).height} />
      )
    const section = (title: string, ...rows: unknown[]) => (
      <Box key={title} flexDirection="column" marginBottom={1}>
        <Text bold>{title}</Text>
        {rows as never}
      </Box>
    )
    const limitBars = usageMeters(null, windows, now).map((m, i) => ({ ...m, detail: limitResetText(windows[i]!, now) }))

    return (
      <Box flexDirection="column">
        {section(
          'Context',
          detail === null ? (
            <Text dimColor>No response yet.</Text>
          ) : (
            bar({ name: 'context', percent: (await read($, contextPercent)) ?? (detail.tokens / detail.window) * 100, detail: `${tokensLabel(detail.tokens)} / ${tokensLabel(detail.window)} tokens` })
          ),
          ...(detail?.categories ?? []).map(c => (
            <Box key={c.name} gap={1}>
              <Text color={c.color}>■</Text>
              <Text>{c.name}</Text>
              <Text dimColor>{tokensLabel(c.tokens)}</Text>
            </Box>
          )),
        )}
        {section('Usage limits', ...(limitBars.length === 0 ? [<Text dimColor>None: not on a subscription.</Text>] : limitBars.map(bar)))}
        {section('Prompt cache', <Text>{cache}</Text>)}
        {section(
          'Cost',
          <Text>
            <Text bold color={costColor(cost)}>{costLabel(cost)}</Text> at API list prices
          </Text>,
        )}
        {repo !== null &&
          section(
            'Git',
            <Text color={repo.worktree ? '#fb923c' : undefined}>{branchText({ branch: repo.branch, worktree: repo.worktree })}</Text>,
            <Text dimColor>{repo.root}</Text>,
          )}
        {agents !== null && section('Agents', <Text>{agents} running</Text>)}
      </Box>
    )
  })
}
