import { atom, update } from 'claude-code'
import type { EngineInterface, On, Timer } from 'claude-code'

import type { MascotChoice, Mood } from '../../types'
import { FRAME_TICKS, frameCount, isValidSpritePack, levelOf, setSpritePack, type SpritePack } from '../mascot'
import { DEFAULT_SPRITE_PACK } from '../defaultSprites'

const mascotMood = atom({ plugin: 'leo-mods', key: 'mascotMood' } as const, 'idle' as Mood)
const mascotFrame = atom({ plugin: 'leo-mods', key: 'mascotFrame' } as const, 0)
const mascotLevel = atom({ plugin: 'leo-mods', key: 'mascotLevel' } as const, 0)

const mascotChoice = atom({ plugin: 'leo-mods', key: 'mascot' } as const, { id: 'goku', available: [] } as MascotChoice)

// The mascots the plugin ships, each but the bundled default as
// assets/<id>/pack.json; one without its file is left off the list.
const SHIPPED = [
  { id: 'cat', label: 'Ninja cat' },
  { id: 'robot', label: 'Robot' },
  { id: 'dragon', label: 'Baby dragon' },
  { id: 'capybara', label: 'Capybara' },
  { id: 'girl', label: 'Anime girl' },
]

const TICK_MS = 200
const TYPING_MS = 500
const CHARGE_MS = 1200
const DONE_MS = 2000

type Status = 'busy' | 'waiting' | 'idle'
type DoneKind = 'done' | 'error' | 'aborted'

export type MascotFacts = {
  status: Status
  waitingFor?: string
  keyAt: number
  chargeAt: number
  thinking: boolean
  compacting: boolean
  doneAt: number
  doneKind: DoneKind
}

export function moodAt(facts: MascotFacts, now: number): Mood {
  if (now - facts.keyAt < TYPING_MS) {
    return 'typing'
  }

  if (facts.status === 'waiting') {
    return facts.waitingFor === 'permission prompt' || facts.waitingFor === 'sandbox request'
      ? 'permission'
      : 'question'
  }

  if (facts.compacting) {
    return 'compacting'
  }

  if (facts.status === 'busy') {
    if (now - facts.chargeAt < CHARGE_MS) {
      return 'charging'
    }
    if (facts.thinking) {
      return 'thinking'
    }
    return 'working'
  }

  return now - facts.doneAt < DONE_MS ? facts.doneKind : 'idle'
}

export function powerLevelAt(facts: MascotFacts, now: number, agents: number): number {
  if (facts.status === 'busy' || facts.status === 'waiting' || facts.compacting || agents > 0 || now - facts.doneAt < DONE_MS) {
    return levelOf(agents)
  }
  return 0
}

const NEVER = -Infinity
const facts: MascotFacts = {
  status: 'idle',
  keyAt: NEVER,
  chargeAt: NEVER,
  thinking: false,
  compacting: false,
  doneAt: NEVER,
  doneKind: 'done',
}
let current: Mood = 'idle'
let frame = 0
let level = 0
let ticks = 0
let prevAgents = 0
let timer: Timer | null = null
let draft = ''

async function readPack($: EngineInterface, path: string): Promise<SpritePack | null> {
  try {
    const parsed: unknown = JSON.parse(await $.fs.read(path))

    return isValidSpritePack(parsed) ? parsed : null
  } catch {
    return null
  }
}

// The picked mascot (kept across sessions), else your own pack
// (~/.claude/leo-mods/sprites.json) when there is one, else the default.
export async function loadSprites($: EngineInterface) {
  const home = await $.env.get('HOME')
  const custom = home ? await readPack($, `${home}/.claude/leo-mods/sprites.json`) : null
  const packs = new Map<string, { label: string; pack: SpritePack }>([['goku', { label: 'Songoku', pack: DEFAULT_SPRITE_PACK }]])

  for (const { id, label } of SHIPPED) {
    const pack = await readPack($, `${$.plugin.root}/assets/${id}/pack.json`)
    if (pack !== null) {
      packs.set(id, { label, pack })
    }
  }
  if (custom !== null) {
    packs.set('custom', { label: 'Custom', pack: custom })
  }

  const stored = await $.store.get('mascot')
  const id = typeof stored === 'string' && packs.has(stored) ? stored : custom !== null ? 'custom' : 'goku'
  setSpritePack(packs.get(id)!.pack)
  await update($, mascotChoice, () => ({ id, available: [...packs].map(([key, { label }]) => ({ id: key, label })) }))
}

export async function selectMascot($: EngineInterface, id: string) {
  await $.store.set('mascot', id)
  await loadSprites($)
}

async function pollDraft($: EngineInterface) {
  const { text } = await $.prompt.read()

  if (text !== draft && text !== '') {
    facts.keyAt = await $.clock.now()
  }

  draft = text
}

async function settle($: EngineInterface) {
  const now = await $.clock.now()
  const next = moodAt(facts, now)
  const nextLevel = powerLevelAt(facts, now, prevAgents)

  if (next !== current) {
    current = next
    ticks = 0
    await update($, mascotMood, () => next)
  } else {
    ticks += 1
  }

  if (nextLevel !== level) {
    level = nextLevel
    await update($, mascotLevel, () => nextLevel)
  }

  const count = frameCount(next, prevAgents)
  const nextFrame = Math.floor(ticks / FRAME_TICKS[next]) % count

  if (nextFrame !== frame) {
    frame = nextFrame
    await update($, mascotFrame, () => nextFrame)
  }
}

function ensureTimer($: EngineInterface) {
  timer ??= $.clock.every(TICK_MS, () => {
    void pollDraft($).catch(() => undefined)
    void settle($)
  })
}

export function noteTurnStart(now: number, e?: { agentId?: string }) {
  if (e?.agentId === undefined) {
    facts.status = 'busy'
    facts.chargeAt = now
    facts.thinking = false
  }
}

export function noteTurnEnd(now: number, e: { agentId?: string; reason: string }) {
  if (e.agentId === undefined) {
    facts.thinking = false
    facts.doneAt = now
    if (e.reason === 'answer') {
      facts.doneKind = 'done'
    } else if (e.reason === 'aborted') {
      facts.doneKind = 'aborted'
    } else {
      facts.doneKind = 'error'
    }
  }
}

export function noteAgents(count: number, now: number) {
  if (count > prevAgents) {
    facts.chargeAt = now
  }
  prevAgents = count
}

export function registerMascot(on: On) {
  on('session.state', async ($, e, next) => {
    facts.status = e.status
    facts.waitingFor = e.status === 'waiting' ? e.waitingFor : undefined
    if (e.status === 'idle') {
      facts.thinking = false
    }
    ensureTimer($)

    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) {
      return yield* next(e)
    }

    ensureTimer($)
    const stream = next(e)
    for (;;) {
      const step = await stream.next()
      if (step.done) {
        facts.thinking = false
        return step.value
      }
      facts.thinking = step.value.kind === 'thinking'
      yield step.value
    }
  })

  on('session.compact', async ($, e, next) => {
    facts.compacting = true
    ensureTimer($)
    try {
      return await next(e)
    } finally {
      facts.compacting = false
    }
  })

  on('session.end', async ($, e, next) => {
    timer?.cancel()
    timer = null

    return next(e)
  })

  on('prompt.edit', async ($, e, next) => {
    if (e.inputText !== '' || e.end > e.start) {
      facts.keyAt = await $.clock.now()
      ensureTimer($)
    }

    return next(e)
  })

  on('session.append', async ($, e, next) => {
    ensureTimer($)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    facts.keyAt = NEVER
    ensureTimer($)

    return next(e)
  })
}
