import { describe, expect, test } from 'vitest'
import { bestEpoch, canPublish, comparable, differs } from '../src/components/history/compare'

describe('history comparison', () => {
  test('only runs on the same export can be compared', () => {
    expect(comparable([], { exportId: 'a' })).toBe(true)
    expect(comparable([{ exportId: 'a' }], { exportId: 'a' })).toBe(true)
    expect(comparable([{ exportId: 'a' }], { exportId: 'b' })).toBe(false)
  })

  test('only a completed run with a best epoch, not yet published, can be published', () => {
    const run = { state: 'completed', best: 'train/weights/best.pt', publishedAs: null } as Parameters<typeof canPublish>[0]
    expect(canPublish(run)).toBe(true)
    expect(canPublish({ ...run, state: 'cancelled' })).toBe(false)
    expect(canPublish({ ...run, best: null })).toBe(false)
    expect(canPublish({ ...run, publishedAs: 'mine' })).toBe(false)
  })

  test('a setting differs when the runs do not all share it', () => {
    expect(differs(['8', '8'])).toBe(false)
    expect(differs(['8', '16'])).toBe(true)
  })

  test('the best epoch is the last one with the highest mAP50-95', () => {
    const epochs = [{ epoch: 1, map5095: 0.4 }, { epoch: 2, map5095: 0.6 }, { epoch: 3, map5095: null }, { epoch: 4, map5095: 0.6 }]
    expect(bestEpoch(epochs as unknown as Parameters<typeof bestEpoch>[0])?.epoch).toBe(4)
    expect(bestEpoch([])).toBeUndefined()
  })
})
