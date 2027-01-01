// Zoom, pan and box geometry for the image views, without React so it can be tested on its own.

// The picture is drawn `zoom` times the size of its viewport, with its top-left corner at (x, y).
// x and y are fractions of the viewport's size, so a view survives the viewport being resized.
export interface View {
  zoom: number
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const FIT: View = { zoom: 1, x: 0, y: 0 }
export const MAX_ZOOM = 8
export const ZOOM_STEP = 1.25

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

// Keeps the zoom in range and the picture covering the whole viewport.
export function clampView({ zoom, x, y }: View): View {
  const next = clamp(zoom, 1, MAX_ZOOM)
  // Adding 0 turns a -0 into 0.
  return { zoom: next, x: clamp(x, 1 - next, 0) + 0, y: clamp(y, 1 - next, 0) + 0 }
}

// Zooms so that the point of the picture under (px, py), fractions of the viewport, stays there.
export function zoomAt(view: View, zoom: number, px = 0.5, py = 0.5): View {
  const next = clamp(zoom, 1, MAX_ZOOM)
  const scale = next / view.zoom
  return clampView({ zoom: next, x: px - (px - view.x) * scale, y: py - (py - view.y) * scale })
}

// Moves the picture by a fraction of the viewport.
export function panBy(view: View, dx: number, dy: number): View {
  return clampView({ zoom: view.zoom, x: view.x + dx, y: view.y + dy })
}

// How much one Ctrl/Cmd+wheel or trackpad pinch event zooms. A mouse wheel notch reports far
// more than a pinch does, so it is capped.
export function wheelZoomFactor(deltaY: number) {
  return Math.exp(-clamp(deltaY, -30, 30) / 100)
}

// Moves a box without letting it leave the picture.
export function moveBox(box: Rect, dx: number, dy: number) {
  if (!dx && !dy) return { x: box.x, y: box.y }
  return { x: clamp(box.x + dx, 0, 1 - box.width), y: clamp(box.y + dy, 0, 1 - box.height) }
}

// Drags a corner or edge, keeping the opposite edges fixed. A side can't become shorter than
// `min`, unless it already was.
export function resizeBox(box: Rect, handle: 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w', dx: number, dy: number, min: number): Rect {
  const side = (start: number, length: number, delta: number, low: boolean) => {
    const least = Math.min(min, length)
    const end = start + length
    if (!delta) return { start, length }
    if (low) {
      const moved = clamp(start + delta, 0, end - least)
      return { start: moved, length: end - moved }
    }
    return { start, length: clamp(length + delta, least, 1 - start) }
  }
  const horizontal = side(box.x, box.width, handle === 'n' || handle === 's' ? 0 : dx, handle.includes('w'))
  const vertical = side(box.y, box.height, handle === 'e' || handle === 'w' ? 0 : dy, handle.includes('n'))
  return { x: horizontal.start, y: vertical.start, width: horizontal.length, height: vertical.length }
}
