// The rules for suggested boxes, without React so they can be tested on their own.
import type { PredictedBox, Prediction } from '@scope/shared/predictionSchema'
import type { AnnotationClass, BoxAnnotation } from '../annotate/types'

export const DEFAULT_THRESHOLD = 0.25
export const MIN_THRESHOLD = 0.05
export const MAX_THRESHOLD = 0.95
// A suggestion that overlaps a box of the same class this much is that box.
export const SAME_BOX_IOU = 0.8

// id is the box's place in the prediction, so it only means something for that prediction.
export type Suggestion = PredictedBox & { id: number; className: string }
// A model class index to a project class id. A class that isn't in it is unmapped.
export type Mapping = Record<number, string>
export type AcceptedBox = Omit<BoxAnnotation, 'id'>
type Rect = Pick<BoxAnnotation, 'x' | 'y' | 'width' | 'height'>

export function listSuggestions(prediction: Prediction): Suggestion[] {
  return prediction.boxes.map((box, id) => ({
    ...box, id, className: prediction.classes[box.classIndex] ?? `Class ${box.classIndex}`,
  }))
}

const fold = (name: string) => name.trim().toLowerCase()

// What the user chose wins ('' means they chose no class); otherwise the class with the same name,
// whatever its case. A choice whose class has been removed falls back to the name.
export function resolveMapping(modelClasses: string[], classes: AnnotationClass[], chosen: Record<number, string> = {}): Mapping {
  const mapping: Mapping = {}
  modelClasses.forEach((name, index) => {
    const choice = chosen[index]
    if (choice === '') return
    const match = classes.find((entry) => entry.id === choice) ?? classes.find((entry) => fold(entry.name) === fold(name))
    if (match) mapping[index] = match.id
  })
  return mapping
}

// Intersection over union of two boxes, from 0 (apart) to 1 (the same).
export function iou(a: Rect, b: Rect) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  if (width <= 0 || height <= 0) return 0
  const overlap = width * height
  return overlap / (a.width * a.height + b.width * b.height - overlap)
}

const sameBox = (a: Rect & { classId: string }, b: Rect & { classId: string }) =>
  // The small allowance keeps an overlap of exactly the limit from being lost to rounding.
  a.classId === b.classId && iou(a, b) >= SAME_BOX_IOU - 1e-9

export function isAlreadyLabeled(suggestion: PredictedBox, mapping: Mapping, boxes: AcceptedBox[]) {
  const classId = mapping[suggestion.classIndex]
  return classId !== undefined && boxes.some((box) => sameBox({ ...suggestion, classId }, box))
}

// The accepted suggestions whose box is still on the image, so undoing or deleting it brings the suggestion back.
export function acceptedOnImage(accepted: ReadonlyMap<number, string>, boxes: { id: string }[]) {
  const present = new Set(boxes.map((box) => box.id))
  return new Set([...accepted].filter(([, boxId]) => present.has(boxId)).map(([id]) => id))
}

// The suggestions to show: confident enough, and neither accepted nor dismissed. Highest confidence first.
export function visibleSuggestions(
  prediction: Prediction | undefined, threshold: number,
  accepted: ReadonlySet<number>, dismissed: ReadonlySet<number>,
) {
  if (!prediction) return []
  return listSuggestions(prediction)
    .filter((entry) => entry.confidence >= threshold && !accepted.has(entry.id) && !dismissed.has(entry.id))
    .sort((a, b) => b.confidence - a.confidence)
}

// Which of these can be added as labels: mapped, not already on the image, and not a repeat of
// one taken earlier in the same go. Pass only visible suggestions.
export function acceptSuggestions(suggestions: Suggestion[], mapping: Mapping, boxes: AcceptedBox[]) {
  const ids: number[] = []
  const items: AcceptedBox[] = []
  for (const suggestion of suggestions) {
    const classId = mapping[suggestion.classIndex]
    if (classId === undefined) continue
    const { x, y, width, height } = suggestion
    const item = { classId, x, y, width, height }
    if (boxes.some((box) => sameBox(item, box)) || items.some((other) => sameBox(item, other))) continue
    ids.push(suggestion.id)
    items.push(item)
  }
  return { ids, items }
}
