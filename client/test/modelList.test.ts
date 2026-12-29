import { beforeEach, expect, test } from 'vitest'
import { useModelListStore } from '../src/store/modelList'

const state = () => useModelListStore.getState()

beforeEach(() => useModelListStore.setState(useModelListStore.getInitialState(), true))

test('search and filters are kept until reset', () => {
  state().setQuery('yolo')
  state().setKind('trained')
  state().setType('detection')
  expect(state()).toMatchObject({ query: 'yolo', kind: 'trained', type: 'detection' })
  state().reset()
  expect(state()).toMatchObject({ query: '', kind: 'all', type: 'all' })
})

test('reset leaves the filters open or closed as they were', () => {
  state().setFiltersOpen(true)
  state().reset()
  expect(state().filtersOpen).toBe(true)
})
