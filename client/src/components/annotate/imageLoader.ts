export interface DecodedImage {
  url: string
  width: number
  height: number
  bytes: number
  element: HTMLImageElement
}

export const DEFAULT_MAX_CACHED_NEIGHBORS = 2
export const DEFAULT_MAX_DECODED_BYTES = 48 * 1024 * 1024 // ~48 MB of RGBA pixels

export function imageCacheKey(grant: string, name: string, fingerprint: string): string {
  return `${grant}\0${name}\0${fingerprint}`
}

// Bounded LRU cache of off-screen decoded images keyed by (grant, name, verified fingerprint).
// Releases evicted image elements so decoded pixel buffers can be reclaimed promptly.
export class ImagePreloadCache {
  private readonly maxEntries: number
  private readonly maxBytes: number
  private readonly entries = new Map<string, DecodedImage>()
  private totalBytes = 0

  constructor(maxEntries = DEFAULT_MAX_CACHED_NEIGHBORS, maxBytes = DEFAULT_MAX_DECODED_BYTES) {
    this.maxEntries = maxEntries
    this.maxBytes = maxBytes
  }

  get size(): number {
    return this.entries.size
  }

  get bytes(): number {
    return this.totalBytes
  }

  has(key: string): boolean {
    return this.entries.has(key)
  }

  get(key: string): DecodedImage | undefined {
    const found = this.entries.get(key)
    if (!found) return undefined
    // Refresh recency for LRU eviction.
    this.entries.delete(key)
    this.entries.set(key, found)
    return found
  }

  set(key: string, image: DecodedImage): boolean {
    if (image.bytes <= 0 || image.bytes > this.maxBytes || this.maxEntries <= 0) return false
    const existing = this.entries.get(key)
    if (existing) {
      this.totalBytes -= existing.bytes
      this.entries.delete(key)
      if (existing.element !== image.element) releaseElement(existing.element)
    }
    this.entries.set(key, image)
    this.totalBytes += image.bytes
    this.evictOverflow()
    return true
  }

  delete(key: string): void {
    const existing = this.entries.get(key)
    if (!existing) return
    this.totalBytes -= existing.bytes
    this.entries.delete(key)
    releaseElement(existing.element)
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      releaseElement(entry.element)
    }
    this.entries.clear()
    this.totalBytes = 0
  }

  private evictOverflow(): void {
    while (this.entries.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value
      if (oldestKey === undefined) break
      this.delete(oldestKey)
    }
  }
}

function releaseElement(img: HTMLImageElement): void {
  try {
    img.src = ''
  } catch {
    // Ignore in non-DOM test mocks.
  }
}

function makeAbortError(): Error {
  const err = new Error('The image load was cancelled.')
  err.name = 'AbortError'
  return err
}

// Decodes an image off-screen using HTMLImageElement.decode() so swapping the displayed
// <img> paints immediately without a blank frame or second decode pass.
export async function decodeImageUrl(url: string, signal?: AbortSignal): Promise<DecodedImage> {
  if (signal?.aborted) throw makeAbortError()
  const img = new Image()
  img.decoding = 'async'

  let aborted = false
  const onAbort = () => {
    aborted = true
    releaseElement(img)
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    img.src = url
    if (typeof img.decode === 'function') {
      await img.decode()
    } else {
      await new Promise<void>((resolve, reject) => {
        if (img.complete && img.naturalWidth > 0) {
          resolve()
          return
        }
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('Could not decode image.'))
      })
    }
    if (aborted || signal?.aborted) {
      releaseElement(img)
      throw makeAbortError()
    }
    const width = img.naturalWidth
    const height = img.naturalHeight
    if (!width || !height) {
      releaseElement(img)
      throw new Error('Could not read image dimensions.')
    }
    return { url, width, height, bytes: width * height * 4, element: img }
  } catch (error) {
    releaseElement(img)
    if (aborted || signal?.aborted) throw makeAbortError()
    throw error instanceof Error ? error : new Error('Could not load image.')
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

export interface LoadStageTimers {
  clear(): void
}

// Schedules the 150 ms thin progress bar and 1000 ms polite status transitions (Plan 21.2).
export function startLoadStageTimers(
  onStage: (stage: 'bar' | 'status') => void,
  schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = setTimeout,
  cancel: (id: ReturnType<typeof setTimeout>) => void = clearTimeout,
): LoadStageTimers {
  let active = true
  const barTimer = schedule(() => {
    if (active) onStage('bar')
  }, 150)
  const statusTimer = schedule(() => {
    if (active) onStage('status')
  }, 1000)
  return {
    clear() {
      if (!active) return
      active = false
      cancel(barTimer)
      cancel(statusTimer)
    },
  }
}
