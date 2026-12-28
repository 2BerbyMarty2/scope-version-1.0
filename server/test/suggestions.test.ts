import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  acceptedOnImage, acceptSuggestions, iou, isAlreadyLabeled, listSuggestions, resolveMapping, visibleSuggestions,
} from '../../client/src/components/suggest/suggestions.ts'
import type { Prediction } from '../../client/src/data/predictionSchema.ts'

// What happens to a model's suggested boxes before any of them becomes a label.
// Run with: node --test server/test/*.test.ts   (from the repository root)

const CLASSES = [{ id: 'p', name: 'Person', color: '#000000' }, { id: 'c', name: 'vehicle', color: '#111111' }]
const rect = (x: number, y: number, width = 0.2, height = 0.2) => ({ x, y, width, height })
const PREDICTION: Prediction = {
  modelId: 'yolo11n', revision: 'abc', device: 'cpu', ms: 10, width: 100, height: 100,
  classes: ['person', 'car'],
  boxes: [
    { classIndex: 0, confidence: 0.9, ...rect(0.1, 0.1) },
    { classIndex: 1, confidence: 0.6, ...rect(0.5, 0.5) },
    { classIndex: 0, confidence: 0.1, ...rect(0.7, 0.1) },
  ],
}
const none = new Set<number>()
const all = () => visibleSuggestions(PREDICTION, 0.05, none, none)

describe('class mapping', () => {
  it('matches names whatever their case, and nothing else', () => {
    assert.deepEqual(resolveMapping(['PERSON', 'car', 'vehicles'], CLASSES), { 0: 'p' })
  })
  it('lets a choice win, including choosing none', () => {
    assert.deepEqual(resolveMapping(['person', 'car'], CLASSES, { 0: '', 1: 'c' }), { 1: 'c' })
  })
  it('forgets a choice whose class was removed', () => {
    assert.deepEqual(resolveMapping(['person', 'car'], CLASSES, { 0: 'gone', 1: 'gone' }), { 0: 'p' })
  })
})

describe('confidence filter', () => {
  it('keeps those at or above the threshold', () => {
    assert.deepEqual(visibleSuggestions(PREDICTION, 0.6, none, none).map((s) => s.id), [0, 1])
    assert.deepEqual(all().map((s) => s.id), [0, 1, 2])
    assert.deepEqual(visibleSuggestions(undefined, 0.05, none, none), [])
  })
  it('leaves out accepted and dismissed ones, which can then not be accepted', () => {
    const left = visibleSuggestions(PREDICTION, 0.05, new Set([0]), new Set([1]))
    assert.deepEqual(acceptSuggestions(left, { 0: 'p', 1: 'c' }, []).ids, [2])
  })
})

describe('overlap', () => {
  it('is 1 for the same box, 0 for separate or touching ones', () => {
    assert.ok(Math.abs(iou(rect(0.1, 0.1), rect(0.1, 0.1)) - 1) < 1e-9)
    assert.equal(iou(rect(0, 0), rect(0.2, 0)), 0)
    assert.equal(iou(rect(0, 0), rect(0.6, 0.6)), 0)
    assert.ok(Math.abs(iou(rect(0, 0), rect(0.1, 0)) - 1 / 3) < 1e-9)
  })
  it('counts as labeled from 0.8 up, for the same class only', () => {
    const [person] = listSuggestions(PREDICTION)
    const box = { classId: 'p', ...rect(0.1, 0.1, 0.2, 0.16) }
    assert.equal(isAlreadyLabeled(person, { 0: 'p' }, [box]), true)
    assert.equal(isAlreadyLabeled(person, { 0: 'p' }, [{ ...box, height: 0.15 }]), false)
    assert.equal(isAlreadyLabeled(person, { 0: 'p' }, [{ ...box, classId: 'c' }]), false)
    assert.equal(isAlreadyLabeled(person, {}, [box]), false)
  })
})

describe('accepting', () => {
  it('takes only mapped suggestions, as boxes in the project class', () => {
    assert.deepEqual(acceptSuggestions(all(), { 1: 'c' }, []), { ids: [1], items: [{ classId: 'c', ...rect(0.5, 0.5) }] })
  })
  it('does not add a box again, as after a reload and a new run', () => {
    const mapping = { 0: 'p', 1: 'c' }
    const saved = acceptSuggestions(all(), mapping, []).items.map((item, i) => ({ id: String(i), ...item }))
    assert.deepEqual(acceptSuggestions(all(), mapping, saved), { ids: [], items: [] })
  })
  it('takes one of two suggestions for the same thing', () => {
    const doubled = listSuggestions({ ...PREDICTION, boxes: [PREDICTION.boxes[0], { ...PREDICTION.boxes[0], classIndex: 1 }] })
    assert.deepEqual(acceptSuggestions(doubled, { 0: 'p', 1: 'p' }, []).ids, [0])
  })
})

describe('acceptedOnImage', () => {
  it('keeps a suggestion hidden only while its box is on the image', () => {
    const accepted = new Map([[0, 'a'], [1, 'b']])
    assert.deepEqual([...acceptedOnImage(accepted, [{ id: 'b' }])], [1])
  })
})
