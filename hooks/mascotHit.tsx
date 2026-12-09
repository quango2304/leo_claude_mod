import type { ClientModule } from 'claude-code'

// A see-through region laid over the mascot on the desktop line: the mascot is an
// SVG, which takes no presses, so this catches the click and tells the hooks
// module (register.tsx's ui.message hook), which opens or closes the details
// pane.
const MascotHit: ClientModule<null, null> = (_props, surface) => {
  const { Box } = surface.elements

  surface.onPointer(e => {
    if (e.type === 'up' && (e.button ?? 'left') === 'left') {
      surface.post({ open: 'details' })
    }
  })

  return <Box width="100%" height={surface.rows || 1} />
}

export default MascotHit
