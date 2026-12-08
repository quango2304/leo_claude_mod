import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, SessionContextUsage, SessionUsage, Timer } from 'claude-code'

import type { ContextDetail, Limit, McpServer, Percent, Usd } from '../../types'
import type { Meter } from '../meters'
import { registerDetailsCommand } from './details'
import { refreshGit } from './git'
import { noteTurnStart } from './mascot'

// Everything $.session.usage() reports (context fill, rate-limit windows,
// cost) and the prompt cache's countdown, which runs off the same measurements.
// One feature, because the engine takes one hook per event per plugin.
const contextPercent = atom({ plugin: 'leo-mods', key: 'contextPercent' } as const, null as Percent)
const limits = atom({ plugin: 'leo-mods', key: 'limits' } as const, [] as Limit[])
const costUsd = atom({ plugin: 'leo-mods', key: 'costUsd' } as const, null as Usd)
const cacheAt = atom({ plugin: 'leo-mods', key: 'cacheAt' } as const, null as number | null)
const cacheTtlMs = atom({ plugin: 'leo-mods', key: 'cacheTtlMs' } as const, null as number | null)
const cacheLeftMs = atom({ plugin: 'leo-mods', key: 'cacheLeftMs' } as const, null as number | null)
const nowMs = atom({ plugin: 'leo-mods', key: 'nowMs' } as const, 0)
const contextDetail = atom({ plugin: 'leo-mods', key: 'contextDetail' } as const, null as ContextDetail)

// The cache timestamp also goes to $.store, per session, so a restarted or
// resumed session still knows when its cache was last refreshed.
const CACHE_STORE_KEY = 'cacheBySession'
const CACHE_STORE_MAX = 50

const CACHE_TICK_MS = 15_000
const MINUTE = 60_000
const DAY = 86_400_000
const HOUR = 3_600_000
const FIVE_MINUTES = 300_000

const SHORT: Record<string, string> = { five_hour: '5h', seven_day: 'week', spend_limit: 'spend' }
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

let cacheTimer: Timer | null = null
let clockTimer: Timer | null = null
let isTurnRunning = false

// Time until a window resets, in a fixed width: "1h20m" under a day, "3d04h"
// from a day; "0h00m" once it passed.
export function resetLabel(ms: number) {
  if (ms >= DAY) {
    return `${Math.floor(ms / DAY)}d${String(Math.floor((ms % DAY) / HOUR)).padStart(2, '0')}h`
  }

  const left = Math.max(0, ms)

  return `${Math.floor(left / HOUR)}h${String(Math.floor((left % HOUR) / MINUTE)).padStart(2, '0')}m`
}

// When a window resets, in local time: "Sat 9:00 PM".
export function resetTimeLabel(at: number) {
  const date = new Date(at)
  const hours = date.getHours()

  return `${WEEKDAYS[date.getDay()]} ${hours % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}

// The percentages to draw as meters: context fill, then each rate-limit
// window (only on a subscription) with when it resets: the time left for the
// 5-hour window, the day and time for the weekly one. Each is left out until
// it has a reading.
export function usageMeters(context: Percent, windows: Limit[], now: number): Meter[] {
  const meters: Meter[] = context === null ? [] : [{ name: 'context', percent: context }]

  return [
    ...meters,
    ...windows.map(w => {
      const resetsAt = w.resetsAt === undefined ? NaN : Date.parse(w.resetsAt)
      const detail = Number.isNaN(resetsAt) ? undefined : w.kind === 'seven_day' ? resetTimeLabel(resetsAt) : resetLabel(resetsAt - now)

      return { name: SHORT[w.kind] ?? w.kind, percent: w.percentUsed, detail }
    }),
  ]
}

// Keeps nowMs current to the minute, so reset countdowns tick between turns.
async function tickClock($: EngineInterface) {
  const now = await $.clock.now()
  await update($, nowMs, () => now)

  if (clockTimer === null) {
    clockTimer = $.clock.every(MINUTE, () => void tickClock($))
  }
}

// The prompt cache as a draining meter: "42m" (or "07m") left, or a red "cold"
// once it lapsed.
// Null before the first response, or with prompt caching off.
export function cacheMeter(leftMs: number | null, ttlMs: number | null): Meter | null {
  if (leftMs === null || ttlMs === null) {
    return null
  }

  if (leftMs === 0) {
    return { name: 'cache', percent: 0, text: 'cold', color: '#f87171' }
  }

  const fraction = leftMs / ttlMs
  const minutes = Math.ceil(leftMs / 60_000)
  const color = fraction > 0.4 ? '#34d399' : fraction > 0.15 ? '#fbbf24' : '#f87171'

  return { name: 'cache', percent: fraction * 100, text: `${String(minutes).padStart(2, '0')}m`, color }
}

// The cost's color: green under $50, amber under $100, red from $100.
export function costColor(total: number) {
  if (total >= 100) {
    return '#f87171'
  }

  return total >= 50 ? '#fbbf24' : '#4ade80'
}

// "$0.00", "$1.09": always cents, so the line doesn't shift.
export function costLabel(total: number) {
  return `$${total.toFixed(2)}`
}

// The main conversation's cache TTL, decided the way Claude Code decides it:
// the env var, then the promptCacheTtl setting, then 1 hour on a subscription
// within its limits and 5 minutes otherwise. Null with caching off.
async function cacheTtl($: EngineInterface, windows: Limit[]) {
  const fromEnv = await $.env.get('CLAUDE_CODE_PROMPT_CACHE_TTL')

  if (fromEnv === '1h' || fromEnv === '5m') {
    return fromEnv === '1h' ? HOUR : FIVE_MINUTES
  }

  if (await $.env.get('DISABLE_PROMPT_CACHING')) {
    return null
  }

  const settings = (await $.settings.read()) as { promptCacheTtl?: string }

  if (settings.promptCacheTtl === '1h' || settings.promptCacheTtl === '5m') {
    return settings.promptCacheTtl === '1h' ? HOUR : FIVE_MINUTES
  }

  if (await $.env.get('FORCE_PROMPT_CACHING_5M')) {
    return FIVE_MINUTES
  }

  const isSubscription = windows.length > 0 && windows.every(w => w.percentUsed < 100)

  return isSubscription ? HOUR : FIVE_MINUTES
}

// Recomputes the time left, and keeps a timer running while it's warm.
async function tickCache($: EngineInterface) {
  const at = await read($, cacheAt)
  const ttl = await read($, cacheTtlMs)

  if (at === null || ttl === null) {
    return
  }

  const left = isTurnRunning ? ttl : Math.max(0, at + ttl - (await $.clock.now()))
  await update($, cacheLeftMs, () => left)

  if (left > 0 && cacheTimer === null) {
    cacheTimer = $.clock.every(CACHE_TICK_MS, () => void tickCache($))
  } else if (left === 0) {
    cacheTimer?.cancel()
    cacheTimer = null
  }
}

type CacheRecord = { at: number; ttl: number | null }

async function saveCache($: EngineInterface, record: CacheRecord) {
  const id = await $.session.id()
  const saved = ((await $.store.get(CACHE_STORE_KEY)) ?? {}) as Record<string, CacheRecord>
  const kept = Object.entries(saved).filter(([key]) => key !== id).slice(-(CACHE_STORE_MAX - 1))
  await $.store.set(CACHE_STORE_KEY, Object.fromEntries([...kept, [id, record]]))
}

// After a restart or resume, picks the cache timestamp back up from $.store.
async function loadCache($: EngineInterface) {
  if ((await read($, cacheAt)) !== null) {
    return
  }

  const saved = ((await $.store.get(CACHE_STORE_KEY)) ?? {}) as Record<string, CacheRecord>
  const record = saved[await $.session.id()]

  if (record !== undefined) {
    await update($, cacheAt, () => record.at)
    await update($, cacheTtlMs, () => record.ttl)
  }
}

// How full the context is, against the window auto-compaction runs in: the
// smaller compaction window when one is set (CLAUDE_CODE_AUTO_COMPACT_WINDOW,
// the autoCompactWindow setting), else the model's own window. The engine's
// context.percent is always against the model's window, so with a 1M model
// compacting at 400K it read 28% when /context showed 91%. The breakdown is
// what /context measures, so the meter reads the same number it does.
// Empty until the live window's first response, as the engine's figure is, so
// a fresh or just-compacted session keeps its placeholder.
export function contextFill(context: SessionContextUsage): Percent {
  const breakdown = context.breakdown

  if (context.tokens === undefined) {
    return null
  }

  if (breakdown !== undefined && breakdown.rawMaxTokens > 0) {
    return Math.min(100, breakdown.percentage)
  }

  return context.percent ?? null
}

// The tokens behind the context meter, by category, for the details pane:
// the rows /context lists, but tool schemas loaded on demand (they take no
// room until used) and empty ones. Null until the first response.
export function contextDetailOf(context: SessionContextUsage): ContextDetail {
  const breakdown = context.breakdown

  if (context.tokens === undefined) {
    return null
  }

  if (breakdown === undefined || breakdown.rawMaxTokens <= 0) {
    return { tokens: context.tokens, window: context.window, categories: [], mcp: [] }
  }

  const categories = breakdown.categories.filter(c => !c.isDeferred && c.tokens > 0).map(c => ({ name: c.name, tokens: c.tokens, color: c.color }))

  return { tokens: breakdown.totalTokens, window: breakdown.maxTokens, categories, mcp: mcpServers(breakdown.mcpTools ?? []) }
}

// The MCP servers the context carries tools of, from /context's tool rows:
// every connected server lists its tools there, loaded or deferred. Most
// tools first. Left out: the ones that say nothing by their name, a claude.ai
// connector listed by its id and the desktop app's own (ccd_...).
const UNNAMED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isListedMcp(serverName: string) {
  return !UNNAMED.test(serverName) && !serverName.startsWith('ccd_')
}

export function mcpServers(tools: readonly { name: string; serverName: string; tokens: number; isLoaded: boolean }[]): McpServer[] {
  const byName = new Map<string, McpServer>()

  for (const tool of tools) {
    if (!isListedMcp(tool.serverName)) {
      continue
    }

    const server = byName.get(tool.serverName) ?? { name: tool.serverName, tools: 0, loaded: 0, tokens: 0, toolNames: [] }
    const prefix = `mcp__${tool.serverName}__`
    server.tools += 1
    server.loaded += tool.isLoaded ? 1 : 0
    server.tokens += tool.tokens
    server.toolNames.push(tool.name.startsWith(prefix) ? tool.name.slice(prefix.length) : tool.name)
    byName.set(tool.serverName, server)
  }

  return [...byName.values()]
    .map(server => ({ ...server, toolNames: server.toolNames.sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => b.tools - a.tools || a.name.localeCompare(b.name))
}

// The breakdown costs no request ('summary' estimates locally); without a
// session bound it comes back absent and the meter falls back to the engine's
// percentage.
async function readContext($: EngineInterface, fallback: SessionContextUsage): Promise<SessionContextUsage> {
  try {
    return (await $.session.usage({ breakdown: 'summary' })).context
  } catch {
    return fallback
  }
}

async function store($: EngineInterface, usage: Omit<SessionUsage, 'startedAt'>) {
  const context = await readContext($, usage.context)
  const percent = contextFill(context)
  const detail = contextDetailOf(context)
  const windows: Limit[] = usage.rateLimits.map(w => ({ ...w }))
  const total = usage.cost?.usd ?? null

  await update($, contextPercent, () => percent)
  await update($, contextDetail, () => detail)
  await update($, limits, () => windows)
  await update($, costUsd, () => total)
}

export function registerUsage(on: On) {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await store($, await $.session.usage())
    await tickClock($)
    await loadCache($)
    await tickCache($)
    await refreshGit($)
    await registerDetailsCommand($)

    return result
  })

  on('turn.start', async ($, e, next) => {
    isTurnRunning = true
    noteTurnStart()
    await tickCache($)

    return next(e)
  })

  // Fires after each main-thread turn: a context change means the main
  // conversation got a response, which restarts the cache's TTL.
  on('session.measure', async ($, e, next) => {
    isTurnRunning = false
    await store($, e)
    await tickClock($)

    if (e.changed.includes('context')) {
      const now = await $.clock.now()
      const ttl = await cacheTtl($, e.rateLimits.map(w => ({ ...w })))
      await update($, cacheAt, () => now)
      await update($, cacheTtlMs, () => ttl)
      await saveCache($, { at: now, ttl })
      await tickCache($)
    }

    return next(e)
  })
}
