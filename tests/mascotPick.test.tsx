import { expect, test } from 'claude-code/testing'

import { DEFAULT_SPRITE_PACK } from '../hooks/defaultSprites'
import { fakeEngine } from './engine'

const PANE = {
  plugin: 'leo-mods',
  component: 'Pane',
  requestId: 'session-details',
  props: { title: 'Session details', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  surface: 'desktop',
} as const

test('the pane picks among the mascots, the default first chosen', async ($, on) => {
  fakeEngine(on, null)
  on('fs.read', (_, e) => {
    if (e.path.endsWith('assets/cat/pack.json')) return { value: JSON.stringify(DEFAULT_SPRITE_PACK) }
    throw new Error('no such file')
  })
  await $.session.start({ cwd: '/repo', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /Songoku/ }))?.text).toContain('●')
  await ui.press({ key: 'mascot:cat' })
  expect((await ui.find({ type: 'Text', text: /Ninja cat/ }))?.text).toContain('●')
  expect((await ui.find({ type: 'Text', text: /Songoku/ }))?.text).toContain('○')
})
