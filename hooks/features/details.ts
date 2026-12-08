import type { EngineInterface, On } from 'claude-code'

// The details pane: the line's numbers spelled out, with what's behind them
// (the context by category, exact reset times, the cache's cold time, the
// repository). It opens from the line's Details button on the desktop, or
// /session-details anywhere; register.tsx draws it from the line's atoms, with
// the words from hooks/details.ts.
export const DETAILS_PANE = 'session-details'
const TITLE = 'Session details'

export async function openDetails($: EngineInterface) {
  return $.ui.open({ id: DETAILS_PANE, title: TITLE })
}

// Called from session.start, which another feature already hooks.
export async function registerDetailsCommand($: EngineInterface) {
  await $.command.register({ name: DETAILS_PANE, description: 'Show the usage line in detail: context by category, limits, cache, cost and branch' })
}

export function registerDetails(on: On) {
  on('command.run', { command: DETAILS_PANE }, async $ => {
    await openDetails($)

    return {}
  })
}
