import { describe, expect, test } from 'vitest'
import { boxHistory, emptyHistory, HISTORY_LIMIT, type BoxAction, type BoxHistory } from '../src/components/annotate/boxHistory'

const box = (id: string, classId = 'a', x = 0) => ({ id, classId, x, y: 0, width: 0.1, height: 0.1 })
const run = (state: BoxHistory, ...actions: BoxAction[]) => actions.reduce(boxHistory, state)
const add = (id: string, classId?: string): BoxAction => ({ type: 'edit', update: (boxes) => [...boxes, box(id, classId)] })
const moveFirst = (x: number): BoxAction => ({ type: 'edit', update: ([first, ...rest]) => [{ ...first, x }, ...rest] })
const ids = (state: BoxHistory) => state.boxes.map((entry) => entry.id)

describe('boxHistory', () => {
  test('undo and redo walk the steps, and a new edit drops the redo', () => {
    const two = run(emptyHistory, add('1'), add('2'))
    const undone = run(two, { type: 'undo' })
    expect(ids(undone)).toEqual(['1'])
    expect(ids(run(undone, { type: 'redo' }))).toEqual(['1', '2'])
    expect(run(undone, add('3')).future).toEqual([])
  })

  test('an edit that changes nothing is not a step', () => {
    const one = run(emptyHistory, add('1'))
    expect(run(one, { type: 'edit', update: (boxes) => [...boxes] })).toBe(one)
  })

  test('a whole drag is one step, and undo waits until it ends', () => {
    const start = run(emptyHistory, add('1'))
    const dragging = run(start, { type: 'begin' }, moveFirst(0.2), moveFirst(0.4))
    expect(run(dragging, { type: 'undo' })).toBe(dragging)
    const dropped = run(dragging, { type: 'end' })
    expect(dropped.past).toHaveLength(2)
    expect(run(dropped, { type: 'undo' }).boxes).toEqual(start.boxes)
  })

  test('a drag that ends where it began is not a step', () => {
    const start = run(emptyHistory, add('1'))
    const state = run(start, { type: 'begin' }, moveFirst(0.3), moveFirst(0), { type: 'end' })
    expect(state.past).toHaveLength(1)
    expect(state.before).toBeUndefined()
  })

  test('the oldest steps are forgotten past the limit', () => {
    let state = emptyHistory
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) state = run(state, add(String(i)))
    expect(state.past).toHaveLength(HISTORY_LIMIT)
    expect(state.past[0]).toHaveLength(5)
  })

  test('reset forgets the steps', () => {
    const state = run(emptyHistory, add('1'), { type: 'reset', boxes: [box('9')] })
    expect(state).toEqual({ boxes: [box('9')], past: [], future: [] })
  })

  test('removing a class takes its boxes out of the steps, so undo cannot bring them back', () => {
    const state = run(emptyHistory, add('1'), add('2', 'gone'), { type: 'undo' }, add('3'))
    const cleaned = run(state, { type: 'removeClass', classId: 'gone' })
    expect(cleaned.boxes).toEqual(state.boxes)
    expect([...cleaned.past, ...cleaned.future].flat().some((entry) => entry.classId === 'gone')).toBe(false)
    // The step that only added the removed box no longer changes anything, so it is dropped.
    const redo = run(emptyHistory, add('1'), add('2', 'gone'), { type: 'undo' })
    expect(run(redo, { type: 'removeClass', classId: 'gone' }).future).toEqual([])
  })
})
