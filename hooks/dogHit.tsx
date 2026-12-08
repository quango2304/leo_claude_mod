import type { ClientModule } from 'claude-code'

// A see-through region laid over the dog on the desktop line: the dog is an
// SVG, which takes no presses, so this catches the click and tells the hooks
// module (register.tsx's ui.message hook), which opens the details pane.
const DogHit: ClientModule = (_props, surface) => {
  const { Box } = surface.elements

  surface.onPointer(e => {
    if (e.type === 'up' && (e.button ?? 'left') === 'left') {
      surface.post({ open: 'details' })
    }
  })

  return <Box width="100%" height="100%" />
}

export default DogHit
