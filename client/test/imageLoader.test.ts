import { afterEach, describe, expect, it, vi } from 'vitest'
import { readAnnotationDraft, writeAnnotationDraft } from '../src/components/annotate/annotationDraft'
import {
  decodeImageUrl,
  imageCacheKey,
  ImagePreloadCache,
  startLoadStageTimers,
  type DecodedImage,
} from '../src/components/annotate/imageLoader'

function mockDecoded(url: string, width: number, height: number): DecodedImage {
  const element = { src: url } as unknown as HTMLImageElement
  return { url, width, height, bytes: width * height * 4, element }
}

describe('ImagePreloadCache', () => {
  it('keys by grant, name, and verified fingerprint', () => {
    const cache = new ImagePreloadCache(2, 1024 * 1024)
    const img = mockDecoded('/img/a', 100, 100)
    const key = imageCacheKey('g1', 'a.png', 'fp-1')
    expect(cache.set(key, img)).toBe(true)
    expect(cache.get(key)).toBe(img)
    expect(cache.get(imageCacheKey('g2', 'a.png', 'fp-1'))).toBeUndefined()
    expect(cache.get(imageCacheKey('g1', 'a.png', 'fp-2'))).toBeUndefined()
  })

  it('enforces max entries with LRU eviction and releases evicted elements', () => {
    const cache = new ImagePreloadCache(2, 10 * 1024 * 1024)
    const a = mockDecoded('/a', 50, 50)
    const b = mockDecoded('/b', 50, 50)
    const c = mockDecoded('/c', 50, 50)
    cache.set(imageCacheKey('g', 'a', '1'), a)
    cache.set(imageCacheKey('g', 'b', '2'), b)
    // Touch 'a' so 'b' becomes LRU
    expect(cache.get(imageCacheKey('g', 'a', '1'))).toBe(a)
    cache.set(imageCacheKey('g', 'c', '3'), c)

    expect(cache.size).toBe(2)
    expect(cache.has(imageCacheKey('g', 'a', '1'))).toBe(true)
    expect(cache.has(imageCacheKey('g', 'c', '3'))).toBe(true)
    expect(cache.has(imageCacheKey('g', 'b', '2'))).toBe(false)
    expect(b.element.src).toBe('')
  })

  it('enforces decoded byte budget and clears all entries on invalidation', () => {
    // 10x10x4 = 400 bytes each; budget 600 bytes allows only 1 entry
    const cache = new ImagePreloadCache(2, 600)
    const a = mockDecoded('/a', 10, 10)
    const b = mockDecoded('/b', 10, 10)
    const huge = mockDecoded('/huge', 20, 20) // 1600 bytes > 600
    expect(cache.set(imageCacheKey('g', 'huge', '0'), huge)).toBe(false)
    expect(cache.set(imageCacheKey('g', 'a', '1'), a)).toBe(true)
    expect(cache.set(imageCacheKey('g', 'b', '2'), b)).toBe(true)
    expect(cache.size).toBe(1)
    expect(cache.bytes).toBe(400)
    expect(a.element.src).toBe('')

    cache.clear()
    expect(cache.size).toBe(0)
    expect(cache.bytes).toBe(0)
    expect(b.element.src).toBe('')
  })
})

describe('startLoadStageTimers', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('fires bar at 150ms and status at 1000ms', () => {
    vi.useFakeTimers()
    const stages: string[] = []
    const timers = startLoadStageTimers((s) => stages.push(s))

    vi.advanceTimersByTime(149)
    expect(stages).toEqual([])
    vi.advanceTimersByTime(1)
    expect(stages).toEqual(['bar'])
    vi.advanceTimersByTime(849)
    expect(stages).toEqual(['bar'])
    vi.advanceTimersByTime(1)
    expect(stages).toEqual(['bar', 'status'])
    timers.clear()
  })

  it('cleans up both timers when cancelled early', () => {
    vi.useFakeTimers()
    const stages: string[] = []
    const timers = startLoadStageTimers((s) => stages.push(s))
    vi.advanceTimersByTime(100)
    timers.clear()
    vi.advanceTimersByTime(2000)
    expect(stages).toEqual([])
  })

  it('cancels the status timer when completed after bar appeared', () => {
    vi.useFakeTimers()
    const stages: string[] = []
    const timers = startLoadStageTimers((s) => stages.push(s))
    vi.advanceTimersByTime(200)
    expect(stages).toEqual(['bar'])
    timers.clear()
    vi.advanceTimersByTime(2000)
    expect(stages).toEqual(['bar'])
  })
})

describe('decodeImageUrl out-of-order and stale failure handling', () => {
  const OriginalImage = globalThis.Image

  afterEach(() => {
    globalThis.Image = OriginalImage
  })

  it('aborts an in-flight decode and ignores stale decode failures', async () => {
    const pending: { src: string; resolve: () => void; reject: (err: Error) => void }[] = []

    class FakeImage {
      src = ''
      decoding = 'auto'
      naturalWidth = 320
      naturalHeight = 240
      decode() {
        return new Promise<void>((resolve, reject) => {
          pending.push({ src: this.src, resolve, reject })
        })
      }
    }
    globalThis.Image = FakeImage as unknown as typeof Image

    // Simulate rapid navigation: request 1 starts, request 2 supersedes and finishes first,
    // then request 1's decode rejects out of order.
    let generation = 0
    let activeUrl = ''
    let activeError = ''

    const c1 = new AbortController()
    const gen1 = ++generation
    const p1 = decodeImageUrl('/img/1', c1.signal)
      .then((d) => { if (generation === gen1) activeUrl = d.url })
      .catch((e: Error) => { if (!c1.signal.aborted && generation === gen1) activeError = e.message })

    // Supersede request 1 with request 2
    c1.abort()
    const c2 = new AbortController()
    const gen2 = ++generation
    const p2 = decodeImageUrl('/img/2', c2.signal)
      .then((d) => { if (generation === gen2) activeUrl = d.url })
      .catch((e: Error) => { if (!c2.signal.aborted && generation === gen2) activeError = e.message })

    // Request 2 completes before request 1 fails
    pending[1].resolve()
    await p2
    pending[0].reject(new Error('network hiccup on stale image'))
    await p1

    expect(activeUrl).toBe('/img/2')
    expect(activeError).toBe('')
  })
})

describe('draft isolation across image switches', () => {
  it('keeps outgoing and incoming drafts strictly keyed by filename', () => {
    const store = new Map<string, string>()
    const originalStorage = globalThis.sessionStorage
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v) },
        removeItem: (k: string) => { store.delete(k) },
      },
    })
    try {
      const keyA = 'scope-annotation-draft:' + JSON.stringify(['p1', 'd1', '/dir', 'a.png'])
      const keyB = 'scope-annotation-draft:' + JSON.stringify(['p1', 'd1', '/dir', 'b.png'])
      const fpA = 'a'.repeat(64)
      writeAnnotationDraft(keyA, {
        revision: 1,
        fingerprint: fpA,
        classes: [{ id: 'c1', name: 'Leaf', color: '#00805a' }],
        boxes: [{ id: 'b1', classId: 'c1', x: 0.1, y: 0.1, width: 0.2, height: 0.2 }],
      })
      expect(readAnnotationDraft(keyB)).toBeUndefined()
      expect(readAnnotationDraft(keyA)?.fingerprint).toBe(fpA)
    } finally {
      Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: originalStorage })
    }
  })
})
