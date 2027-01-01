import { describe, expect, test } from 'vitest'
import { clampView, FIT, MAX_ZOOM, moveBox, panBy, resizeBox, wheelZoomFactor, zoomAt } from '../src/components/annotate/viewMath'

describe('view', () => {
  test('zoom stays in range and the picture keeps covering the viewport', () => {
    expect(clampView({ zoom: 0.2, x: -3, y: 2 })).toEqual(FIT)
    expect(clampView({ zoom: 100, x: -100, y: 1 })).toEqual({ zoom: MAX_ZOOM, x: 1 - MAX_ZOOM, y: 0 })
  })

  test('zooming keeps the point under the pointer in place', () => {
    const before = { zoom: 2, x: -0.5, y: -0.25 }
    const after = zoomAt(before, 4, 0.3, 0.6)
    const pictureX = (view: typeof before) => (0.3 - view.x) / view.zoom
    const pictureY = (view: typeof before) => (0.6 - view.y) / view.zoom
    expect(pictureX(after)).toBeCloseTo(pictureX(before))
    expect(pictureY(after)).toBeCloseTo(pictureY(before))
  })

  test('panning stops at the edges, and does nothing when the picture fits', () => {
    expect(panBy(FIT, 0.5, -0.5)).toEqual(FIT)
    expect(panBy({ zoom: 2, x: -0.5, y: -0.5 }, 5, -5)).toEqual({ zoom: 2, x: 0, y: -1 })
  })

  test('one wheel notch is capped', () => {
    expect(wheelZoomFactor(1000)).toBe(wheelZoomFactor(30))
    expect(wheelZoomFactor(-10)).toBeGreaterThan(1)
  })
})

describe('boxes', () => {
  const box = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 }

  test('a moved box stays inside the picture', () => {
    expect(moveBox(box, 1, -1)).toEqual({ x: 0.6, y: 0 })
    expect(moveBox(box, 0, 0)).toEqual({ x: 0.2, y: 0.2 })
  })

  test('dragging a corner keeps the opposite corner and the shortest side', () => {
    const shrunk = resizeBox(box, 'nw', 1, 1, 0.1)
    expect(shrunk.x + shrunk.width).toBeCloseTo(0.6)
    expect(shrunk.width).toBeCloseTo(0.1)
    expect(shrunk.height).toBeCloseTo(0.1)
    expect(resizeBox(box, 'se', 1, 1, 0.1)).toEqual({ x: 0.2, y: 0.2, width: 0.8, height: 0.8 })
  })

  test('edge handles ignore motion along their edge', () => {
    for (const edge of ['n', 's', 'e', 'w'] as const) {
      const next = resizeBox(box, edge, 0.1, 0.1, 0.02)
      const vertical = edge === 'n' || edge === 's'
      expect(next.x).toBeCloseTo(edge === 'w' ? 0.3 : 0.2)
      expect(next.y).toBeCloseTo(edge === 'n' ? 0.3 : 0.2)
      expect(next.width).toBeCloseTo(vertical ? 0.4 : edge === 'w' ? 0.3 : 0.5)
      expect(next.height).toBeCloseTo(!vertical ? 0.4 : edge === 'n' ? 0.3 : 0.5)
    }
  })

  test('a side already shorter than the minimum is not stretched', () => {
    const thin = { x: 0.5, y: 0.5, width: 0.01, height: 0.3 }
    expect(resizeBox(thin, 'se', -0.5, 0, 0.1).width).toBeCloseTo(0.01)
  })
})
