// A validated categorical palette (dark-mode steps), not colors picked by eye — see the
// dataviz skill's references/palette.md. Cycled in this fixed order as classes are added.
export const CLASS_PALETTE = [
  '#3987e5', // blue
  '#d95926', // orange
  '#199e70', // aqua
  '#c98500', // yellow
  '#d55181', // magenta
  '#008300', // green
  '#9085e9', // violet
  '#e66767', // red
]

export interface AnnotationClass {
  id: string
  name: string
  color: string
}

export interface BoxAnnotation {
  id: string
  classId: string
  // Fractions (0-1) of the canvas's own box, so a box stays correctly placed regardless of
  // how large the canvas renders.
  x: number
  y: number
  width: number
  height: number
}

export function createClass(name: string, index: number): AnnotationClass {
  return { id: crypto.randomUUID(), name, color: CLASS_PALETTE[index % CLASS_PALETTE.length] }
}

export function createBox(classId: string, x: number, y: number, width: number, height: number): BoxAnnotation {
  return { id: crypto.randomUUID(), classId, x, y, width, height }
}

export function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}
