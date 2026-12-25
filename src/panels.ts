// Apply offsets to the responsive layout so opening a card or resizing never
// strands its title bar beyond an edge. Native dialog focus trapping stays intact.
export function movablePanels() {
  const main = document.querySelector('main')!
  const reset = document.getElementById('reset-layout')!
  const handles: Record<string, string> = {
    planner: '#collapse',
    'aircraft-card': '.card-head',
    radio: '.card-head',
    playback: '.telemetry',
    'layer-menu': 'h3',
    dialog: '.modal-head',
  }
  const panels = Object.keys(handles).map((id) => document.getElementById(id)!)
  function restore(panel: HTMLElement) {
    panel.style.translate = ''
    panel.classList.remove('front')
    reset.hidden = !panels.some((p) => !!p.style.translate && p.id !== 'dialog')
  }
  reset.onclick = () => {
    panels.forEach(restore)
    document.dispatchEvent(new Event('layoutchange'))
  }
  for (const panel of panels) {
    const handle = panel.querySelector<HTMLElement>(handles[panel.id])!
    const dialog = panel.id === 'dialog'
    handle.classList.add('move-handle')
    handle.title = 'Drag to move · Alt + arrow keys to nudge · Alt + Home to reset'
    if (handle.tabIndex < 0) handle.tabIndex = 0
    function move(dx: number, dy: number) {
      const rect = panel.getBoundingClientRect()
      if (!rect.width) return
      const bounds = dialog
        ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
        : main.getBoundingClientRect()
      const x = Math.max(bounds.left + 4 - rect.left, Math.min(dx, bounds.right - rect.right - 4))
      const y = Math.max(bounds.top + 4 - rect.top, Math.min(dy, bounds.bottom - rect.bottom - 4))
      const [tx = 0, ty = 0] = panel.style.translate.split(' ').filter(Boolean).map(parseFloat)
      panel.style.translate = tx + x + 'px ' + (ty + y) + 'px'
      if (!dialog) reset.hidden = false
    }
    const clamp = () => {
      if (panel.style.translate) move(0, 0)
    }
    const resize = new ResizeObserver(clamp)
    resize.observe(panel)
    resize.observe(main)
    if (dialog) panel.addEventListener('close', () => restore(panel))
    let drag: { id: number; x: number; y: number; left: number; top: number } | undefined
    let moved = false
    handle.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return
      const button = (e.target as Element).closest('button')
      if (button && !button.matches('#collapse,#expand-aircraft')) return
      moved = false
      // Capture immediately, even when a fast swipe leaves the heading in one frame.
      const target = button ?? handle
      target.setPointerCapture(e.pointerId)
      const { left, top } = panel.getBoundingClientRect()
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left, top }
      if (!dialog && panel.id !== 'layer-menu') {
        panels.forEach((p) => p.classList.toggle('front', p === panel))
      }
    })
    handle.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id || !e.buttons) return
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (!moved && Math.hypot(dx, dy) < 4) return
      moved = true
      const box = panel.getBoundingClientRect()
      move(drag.left + dx - box.left, drag.top + dy - box.top)
    })
    const finish = (e: PointerEvent) => {
      if (e.pointerId === drag?.id) drag = undefined
    }
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
    handle.addEventListener(
      'click',
      (e) => {
        if (moved && e.detail) {
          e.stopImmediatePropagation()
          e.preventDefault()
        }
        moved = false
      },
      true,
    )
    handle.addEventListener('keydown', (e) => {
      if (!e.altKey) return
      const n = e.shiftKey ? 40 : 10
      if (e.key === 'Home') restore(panel)
      else if (e.key === 'ArrowUp') move(0, -n)
      else if (e.key === 'ArrowDown') move(0, n)
      else if (e.key === 'ArrowLeft') move(-n, 0)
      else if (e.key === 'ArrowRight') move(n, 0)
      else return
      e.preventDefault()
      document.dispatchEvent(new Event('layoutchange'))
    })
  }
}
