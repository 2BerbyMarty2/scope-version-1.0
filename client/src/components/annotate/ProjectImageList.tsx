import { useEffect, useRef, useState } from 'react'
import { btnSecondary } from '../../styles'

export interface ProjectImage {
  name: string
  revision: string
  review: 'reviewed' | 'empty' | 'unreviewed' | 'check'
}

interface ImagePage {
  images: ProjectImage[]
  next: number | null
  offset: number
  selectedIndex: number | null
  total: number
  reviewed: number
  needsCheck: number
}

const reviewLabel: Record<ProjectImage['review'], string> = {
  reviewed: 'Reviewed', empty: 'Reviewed · empty', unreviewed: 'Unreviewed', check: 'Needs check',
}

export function imageUrl(operation: string, params: Record<string, string>) {
  return `/api/project-images/${operation}?${new URLSearchParams(params)}`
}

export async function requestProjectImage<T>(operation: string, params: Record<string, string>, options?: RequestInit): Promise<T> {
  const response = await fetch(imageUrl(operation, params), options)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The local image service is unavailable.')
  }
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? 'The image request failed.')
  return body
}

export interface ImageSelection {
  grant: string
  index: number
  name: string
  revision: string
}

export function ProjectImageList({
  path, projectId, directoryId, selected, onSelect, showThumbnails, showNavigation, disabled, reviewVersion, openName, onForget, onGrant,
}: {
  path: string
  projectId: string
  directoryId: string
  selected?: ImageSelection
  onSelect: (image: ImageSelection) => void
  showThumbnails: boolean
  showNavigation: boolean
  disabled: boolean
  reviewVersion: number
  // An image to open as soon as the folder can be read.
  openName?: string
  // Says whether the open image can be closed, before the folder is forgotten.
  onForget: () => boolean
  // Told the folder's grant, or '' when there is none any more.
  onGrant: (grant: string) => void
}) {
  const [remembered, setRemembered] = useState(false)
  const [grant, setGrant] = useState('')
  const [page, setPage] = useState<ImagePage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const tokens = useRef(new Set<string>())
  const seenReview = useRef(reviewVersion)
  const inFlight = useRef(false)
  function release(grant: string) {
    if (grant) void fetch(imageUrl('grant', { grant }), { method: 'DELETE', keepalive: true }).catch(() => {})
  }

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      for (const token of tokens.current) release(token)
      tokens.current.clear()
    }
  }, [])

  async function load(next: number, authorize = false, delta?: -1 | 0 | 1, anchor = selected?.name, known = grant) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      let current = known
      if (authorize) {
        const reply = await requestProjectImage<{ grant: string; remembered: boolean }>('choose',
          { path, project: projectId, directory: directoryId }, { method: 'POST' })
        if (!active.current) {
          release(reply.grant)
          return
        }
        current = reply.grant
        tokens.current.add(current)
        setGrant(current)
        setRemembered(reply.remembered)
      }
      const result = await requestProjectImage<ImagePage>('list', {
        grant: current, offset: String(next), project: projectId, directory: directoryId,
        ...(delta !== undefined && anchor ? { anchor, delta: String(delta) } : {}),
      })
      if (!active.current) return
      setPage(result)
      if (result.selectedIndex !== null) {
        const entry = result.images[result.selectedIndex - result.offset]
        if (entry) onSelect({ grant: current, name: entry.name, revision: entry.revision, index: result.selectedIndex })
      }
    } catch (e) {
      if (!active.current) return
      setError(e instanceof Error ? e.message : 'The image request failed.')
    } finally {
      inFlight.current = false
      if (active.current) setBusy(false)
    }
  }

  const report = useRef(onGrant)
  report.current = onGrant
  useEffect(() => {
    report.current(grant)
    return () => report.current('')
  }, [grant])

  const wanted = useRef(openName)
  function open(current: string) {
    const name = wanted.current
    wanted.current = undefined
    void load(0, false, name ? 0 : undefined, name, current)
  }

  // A remembered folder opens without the picker.
  useEffect(() => {
    let current = true
    void requestProjectImage<{ grant?: string }>('restore', { project: projectId, directory: directoryId }, { method: 'POST' })
      .then(({ grant: restored }) => {
        if (!restored) return
        if (!current || !active.current) return release(restored)
        tokens.current.add(restored)
        setGrant(restored)
        setRemembered(true)
        open(restored)
      }).catch(() => {}) // the button still works
    return () => { current = false }
  }, [projectId, directoryId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function forget() {
    if (!onForget()) return
    setError('')
    try {
      await requestProjectImage('remembered', { project: projectId, directory: directoryId }, { method: 'DELETE' })
      if (!active.current) return
      tokens.current.clear()
      setGrant('')
      setPage(null)
      setRemembered(false)
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : 'Could not forget the folder.')
    }
  }

  useEffect(() => {
    if (!grant || busy || seenReview.current === reviewVersion) return
    seenReview.current = reviewVersion
    void load(page?.offset ?? 0)
    // A save or successful source check refreshes the visible count once.
  }, [reviewVersion, grant, busy]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!showThumbnails && !showNavigation) return null

  return (
    <div className="mb-3 space-y-3">
      {showThumbnails && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || disabled} onClick={() => {
            // Opened from a link before the folder was ever confirmed.
            const name = wanted.current
            wanted.current = undefined
            void load(0, true, name ? 0 : undefined, name)
          }} className={btnSecondary}>
            {grant ? 'Confirm folder again' : 'Confirm folder access'}
          </button>
          {grant && <button type="button" disabled={busy || disabled} onClick={() => void load(page?.offset ?? 0)} className={btnSecondary}>Refresh</button>}
          {remembered && <button type="button" disabled={busy || disabled} onClick={() => void forget()} className={btnSecondary}>Forget folder</button>}
          {remembered && <p className="text-xs text-faint">This folder is remembered, so the picker isn’t needed until you forget it.</p>}
        </div>
      )}
      {page && (
        <div className="rounded-md border border-line bg-field px-3 py-2 text-xs text-muted">
          <div className="flex justify-between gap-2">
            <span role="status">{page.reviewed} of {page.total} reviewed</span>
            <span>{page.total - page.reviewed} remaining</span>
          </div>
          {page.total > 0 && <progress aria-label="Folder review progress" value={page.reviewed} max={page.total} className="mt-2 block h-1.5 w-full accent-accent" />}
          {page.needsCheck > 0 && <p className="mt-2">{page.needsCheck} with saved labels to check</p>}
        </div>
      )}
      {showNavigation && selected && page && (
        <div className="space-y-2">
          <p className="truncate text-sm font-medium" title={selected.name}>{selected.name}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || disabled || selected.index === 0}
              onClick={() => void load(page.offset, false, -1)} className={btnSecondary}>Previous image</button>
            <button type="button" disabled={busy || disabled || selected.index >= page.total - 1}
              onClick={() => void load(page.offset, false, 1)} className={btnSecondary}>Next image</button>
          </div>
        </div>
      )}
      {busy && <p role="status" className="text-sm text-muted">{grant ? 'Loading images…' : 'Choose the assigned folder in the system picker…'}</p>}
      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
      {showThumbnails && !busy && page?.images.length === 0 && <p className="text-sm text-muted">No PNG, JPEG or WebP images in this folder.</p>}
      {showThumbnails && page && <div className="grid grid-cols-2 gap-2">
        {page.images.map(({ name, revision, review }, index) => {
          const params = { grant, name, revision }
          return (
            <button type="button" key={name} disabled={busy || disabled} aria-label={name} aria-pressed={selected?.name === name}
              onClick={() => onSelect({ ...params, index: page.offset + index })}
              className="min-w-0 overflow-hidden rounded-md border border-line bg-field text-left hover:border-line-hover aria-pressed:border-accent-soft">
              <div className="grid aspect-square place-items-center overflow-hidden">
                <img src={imageUrl('thumbnail', params)} alt="" loading="lazy" className="h-full w-full object-contain" />
              </div>
              <span className="block truncate px-2 pt-1 text-xs" title={name}>{name}</span>
              <span className="block truncate px-2 pb-1 text-xs text-muted">{reviewLabel[review]}</span>
            </button>
          )
        })}
      </div>}
      {showThumbnails && page && (page.offset > 0 || page.next !== null) && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || disabled || page.offset === 0} className={btnSecondary} onClick={() => void load(page.offset - 24)}>Previous page</button>
        <button type="button" disabled={busy || disabled || page.next === null} className={btnSecondary} onClick={() => page.next !== null && void load(page.next)}>Next page</button>
      </div>}
    </div>
  )
}
