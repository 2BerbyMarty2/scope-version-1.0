// The boxes of the open image with their undo and redo steps, as a reducer without React so it can
// be tested on its own. Only boxes are undone: classes belong to the whole project.
import type { BoxAnnotation } from './types'

export const HISTORY_LIMIT = 200

export interface BoxHistory {
  boxes: BoxAnnotation[]
  past: BoxAnnotation[][]
  future: BoxAnnotation[][]
  // The boxes as they were when a drag began. A whole drag is one step.
  before?: BoxAnnotation[]
}

export type BoxAction =
  // Another image, or the saved annotations again: the steps are forgotten.
  | { type: 'reset'; boxes: BoxAnnotation[] }
  | { type: 'edit'; update: (boxes: BoxAnnotation[]) => BoxAnnotation[] }
  | { type: 'begin' }
  | { type: 'end' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'removeClass'; classId: string }

export const emptyHistory: BoxHistory = { boxes: [], past: [], future: [] }

const same = (a: BoxAnnotation[], b: BoxAnnotation[]) => a === b || JSON.stringify(a) === JSON.stringify(b)

const record = (state: BoxHistory, before: BoxAnnotation[], boxes: BoxAnnotation[]): BoxHistory =>
  ({ boxes, past: [...state.past, before].slice(-HISTORY_LIMIT), future: [] })

// Takes a removed class's boxes out of a chain of steps, nearest first, and drops the steps that
// no longer change anything.
function withoutClass(steps: BoxAnnotation[][], present: BoxAnnotation[], classId: string) {
  const kept: BoxAnnotation[][] = []
  let last = present
  for (const step of steps) {
    const next = step.filter((box) => box.classId !== classId)
    if (same(next, last)) continue
    kept.push(next)
    last = next
  }
  return kept
}

export function boxHistory(state: BoxHistory, action: BoxAction): BoxHistory {
  switch (action.type) {
    case 'reset':
      return { boxes: action.boxes, past: [], future: [] }
    case 'edit': {
      const boxes = action.update(state.boxes)
      if (same(boxes, state.boxes)) return state
      return state.before ? { ...state, boxes } : record(state, state.boxes, boxes)
    }
    case 'begin':
      return { ...state, before: state.boxes }
    case 'end': {
      const { before, ...rest } = state
      if (!before) return state
      return same(before, rest.boxes) ? rest : record(rest, before, rest.boxes)
    }
    case 'undo': {
      const boxes = state.past.at(-1)
      if (!boxes || state.before) return state
      return { boxes, past: state.past.slice(0, -1), future: [...state.future, state.boxes] }
    }
    case 'redo': {
      const boxes = state.future.at(-1)
      if (!boxes || state.before) return state
      return { boxes, past: [...state.past, state.boxes], future: state.future.slice(0, -1) }
    }
    case 'removeClass': {
      // A class can only be removed while no box on the image uses it, so the present stays.
      const clean = (steps: BoxAnnotation[][]) =>
        withoutClass([...steps].reverse(), state.boxes, action.classId).reverse()
      return { ...state, past: clean(state.past), future: clean(state.future) }
    }
  }
}
