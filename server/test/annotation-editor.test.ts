import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { boxHistory, emptyHistory, HISTORY_LIMIT, type BoxAction, type BoxHistory } from '../../client/src/components/annotate/boxHistory.ts'
import { renameError } from '../../client/src/components/annotate/classRename.ts'
import {
  clampView, FIT, MAX_ZOOM, moveBox, panBy, resizeBox, wheelZoomFactor, zoomAt, type View,
} from '../../client/src/components/annotate/viewMath.ts'

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`)
const imagePoint = (view: View, px: number) => (px - view.x) / view.zoom

describe('zoom and pan', () => {
  it('keeps the point under the pointer still', () => {
    const first = zoomAt(FIT, 2, 0.25, 0.75)
    near(imagePoint(first, 0.25), 0.25)
    const second = zoomAt(first, 5, 0.6, 0.4)
    near(imagePoint(second, 0.6), imagePoint(first, 0.6))
    near((0.4 - second.y) / second.zoom, (0.4 - first.y) / first.zoom)
  })

  it('stays between fit and the maximum, with the picture covering the view', () => {
    assert.deepEqual(zoomAt(FIT, 0.2), FIT)
    assert.equal(zoomAt(FIT, 100).zoom, MAX_ZOOM)
    assert.deepEqual(zoomAt(zoomAt(FIT, 4, 1, 1), 1, 0, 0), FIT)
    assert.deepEqual(panBy(FIT, 0.5, -0.5), FIT)
    assert.deepEqual(panBy(zoomAt(FIT, 2), 5, -5), { zoom: 2, x: 0, y: -1 })
    assert.deepEqual(clampView({ zoom: 3, x: -9, y: 1 }), { zoom: 3, x: -2, y: 0 })
  })

  it('caps one wheel event', () => {
    assert.equal(wheelZoomFactor(-1000), wheelZoomFactor(-30))
    assert.ok(wheelZoomFactor(-5) > 1 && wheelZoomFactor(5) < 1)
  })
})

describe('box geometry', () => {
  const box = { x: 0.2, y: 0.3, width: 0.4, height: 0.2 }

  it('moves inside the picture', () => {
    assert.deepEqual(moveBox(box, 0, 0), { x: 0.2, y: 0.3 })
    assert.deepEqual(moveBox(box, -1, 1), { x: 0, y: 0.8 })
  })

  it('keeps the opposite corner while resizing, also past an edge', () => {
    const left = resizeBox(box, 'nw', -1, -1, 0.02)
    assert.deepEqual([left.x, left.y], [0, 0])
    near(left.width, 0.6)
    near(left.height, 0.5)
    const right = resizeBox(box, 'se', 1, 1, 0.02)
    near(right.x + right.width, 1)
    near(right.y + right.height, 1)
  })

  it('stops at the minimum side, and leaves a smaller side alone', () => {
    near(resizeBox(box, 'se', -1, 0, 0.02).width, 0.02)
    const tiny = { x: 0.5, y: 0.5, width: 0.005, height: 0.005 }
    assert.deepEqual(resizeBox(tiny, 'se', 0, 0, 0.02), tiny)
    near(resizeBox(tiny, 'nw', 1, 1, 0.02).width, 0.005)
  })
})

describe('box history', () => {
  const box = (id: string, classId = 'a', x = 0) => ({ id, classId, x, y: 0, width: 0.1, height: 0.1 })
  const run = (state: BoxHistory, ...actions: BoxAction[]) => actions.reduce(boxHistory, state)
  const add = (...items: ReturnType<typeof box>[]): BoxAction => ({ type: 'edit', update: (boxes) => [...boxes, ...items] })
  const remove = (id: string): BoxAction => ({ type: 'edit', update: (boxes) => boxes.filter((entry) => entry.id !== id) })
  const move = (x: number): BoxAction => ({ type: 'edit', update: (boxes) => boxes.map((entry) => ({ ...entry, x })) })
  const ids = (state: BoxHistory) => state.boxes.map((entry) => entry.id)

  it('undoes and redoes, and a new edit drops the redo steps', () => {
    let state = run(emptyHistory, add(box('1')), add(box('2'), box('3')), { type: 'undo' })
    assert.deepEqual(ids(state), ['1'])
    assert.deepEqual(ids(run(state, { type: 'redo' })), ['1', '2', '3'])
    state = run(state, add(box('4')))
    assert.equal(state.future.length, 0)
  })

  it('makes a whole drag one step, and a click none', () => {
    const start = run(emptyHistory, add(box('1')))
    const dragged = run(start, { type: 'begin' }, move(0.1), move(0.2), move(0.3), { type: 'end' })
    assert.equal(dragged.past.length, 2)
    assert.equal(run(dragged, { type: 'undo' }).boxes[0].x, 0)
    assert.equal(run(start, { type: 'begin' }, move(0), { type: 'end' }).past.length, 1)
    assert.equal(run(start, { type: 'begin' }, move(0.2), move(0), { type: 'end' }).past.length, 1)
  })

  it('does nothing in the middle of a drag or with no steps', () => {
    const dragging = run(emptyHistory, add(box('1')), { type: 'begin' })
    assert.equal(run(dragging, { type: 'undo' }), dragging)
    assert.equal(run(emptyHistory, { type: 'undo' }), emptyHistory)
    assert.equal(run(emptyHistory, { type: 'redo' }), emptyHistory)
  })

  it('never restores a box of a removed class', () => {
    const state = run(emptyHistory, add(box('1')), add(box('2', 'b')), remove('2'), add(box('3', 'b')), { type: 'undo' },
      { type: 'removeClass', classId: 'b' })
    assert.deepEqual(ids(state), ['1'])
    assert.equal(state.future.length, 0)
    assert.equal(state.past.length, 1)
    assert.deepEqual(ids(run(state, { type: 'undo' })), [])
    for (const step of [...state.past, ...state.future]) assert.ok(step.every((entry) => entry.classId !== 'b'))
  })

  it('forgets everything for another image, and keeps a limited number of steps', () => {
    let state = emptyHistory
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) state = run(state, add(box(String(i))))
    assert.equal(state.past.length, HISTORY_LIMIT)
    assert.deepEqual(run(state, { type: 'reset', boxes: [] }), emptyHistory)
  })
})

describe('class rename', () => {
  const classes = [{ id: '1', name: 'Leaf', color: '#000000' }, { id: '2', name: 'Stem', color: '#000000' }]

  it('needs a short, unused name', () => {
    assert.equal(renameError(classes, '1', ' leaf '), undefined)
    assert.equal(renameError(classes, '1', 'Bud'), undefined)
    assert.ok(renameError(classes, '1', '   '))
    assert.ok(renameError(classes, '1', ' STEM '))
    assert.ok(renameError(classes, '1', 'x'.repeat(101)))
    assert.equal(renameError(classes, '1', 'x'.repeat(100)), undefined)
  })
})
