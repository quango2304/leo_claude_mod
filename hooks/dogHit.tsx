import type { ClientModule } from 'claude-code'

// A see-through region laid over the dog on the desktop line: the dog is an
// SVG, which takes no presses, so this catches the click and tells the hooks
// module (register.tsx's ui.message hook), which opens the details pane.
// Every pointer event is posted too, with the region's size, for the
// diagnostics register.tsx keeps (DOG_DEBUG).
const DogHit: ClientModule<null, boolean> = (_props, surface) => {
  const { Box } = surface.elements

  if (surface.state === undefined) {
    surface.setState(true)
    surface.post({ mounted: true, columns: surface.columns, rows: surface.rows })
  }

  surface.onPointer(e => {
    // One post per event: a later post in the same frame replaces this one.
    const isClick = e.type === 'up' && (e.button ?? 'left') === 'left'
    surface.post({ pointer: e.type, x: e.x, y: e.y, button: e.button ?? null, columns: surface.columns, rows: surface.rows, ...(isClick ? { open: 'details' } : {}) })
  })

  return <Box width="100%" height="100%" />
}

export default DogHit
