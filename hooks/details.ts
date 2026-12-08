// The details pane's words (features/details.ts opens it, register.tsx draws
// it): token counts, reset times and the prompt cache, spelled out.
import type { Limit } from '../types'
import { resetLabel, resetTimeLabel } from './features/usage'

// "84.0k", "1.2M", "512": tokens, short.
export function tokensLabel(tokens: number) {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`
  }

  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(Math.round(tokens))
}

// When a usage window resets, both ways: "1h20m left · Fri 3:20 PM" for the
// 5-hour one, "Sat 9:00 PM" for the weekly one.
export function limitResetText(limit: Limit, now: number) {
  const at = limit.resetsAt === undefined ? NaN : Date.parse(limit.resetsAt)

  if (Number.isNaN(at)) {
    return ''
  }

  return limit.kind === 'seven_day' ? `resets ${resetTimeLabel(at)}` : `${resetLabel(at - now)} left · ${resetTimeLabel(at)}`
}

// The prompt cache in words: "warm · 1h TTL · 42m left, cold at Fri 3:42 PM",
// "cold since Fri 2:10 PM", or why there's nothing to say yet.
export function cacheText(at: number | null, ttlMs: number | null, leftMs: number | null) {
  if (at === null || ttlMs === null || leftMs === null) {
    return 'no response yet'
  }

  const ttl = ttlMs >= 3_600_000 ? '1h' : `${Math.round(ttlMs / 60_000)}m`

  if (leftMs === 0) {
    return `cold since ${resetTimeLabel(at + ttlMs)} · ${ttl} TTL`
  }

  return `warm · ${ttl} TTL · ${Math.ceil(leftMs / 60_000)}m left, cold at ${resetTimeLabel(at + ttlMs)}`
}
