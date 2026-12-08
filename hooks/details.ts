// The details pane's words (features/details.ts opens it, register.tsx draws
// it): token counts, model names and how long an agent has been at it.

// "84.0k", "1.2M", "512": tokens, short.
export function tokensLabel(tokens: number) {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(1)}M`
  }

  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(Math.round(tokens))
}

// "Opus 5.5" for "claude-opus-5-5" (a date or a "[1m]" after it dropped);
// any other id as it is.
export function modelLabel(model: string | null) {
  if (model === null) {
    return null
  }

  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:\b|$)/.exec(model)

  return match === null ? model : `${match[1]![0]!.toUpperCase()}${match[1]!.slice(1)} ${match[2]}${match[3] === undefined ? '' : `.${match[3]}`}`
}

// "running 3m", "completed", "failed": a busy agent with how long it has run.
export function agentStatusText(status: string, startTime: number, now: number) {
  if (status !== 'running' || now <= startTime) {
    return status
  }

  const minutes = Math.floor((now - startTime) / 60_000)

  return minutes < 60 ? `running ${minutes}m` : `running ${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}
