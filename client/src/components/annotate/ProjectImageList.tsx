import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { btnSecondary } from '../../styles'
import { CheckIcon } from '../ui/icons'
import { FolderMenu } from './FolderMenu'
import { shortcutBlocked } from './shortcuts'

export interface ProjectImage {
  name: string
  revision: string
  review: 'reviewed' | 'empty' | 'unreviewed' | 'check'
  // The place in the whole folder, whatever the filter.
  index: number
}

interface ImagePage {
  images: ProjectImage[]
  next: number | null
  offset: number
  selectedIndex: number | null
  total: number
  matching: number
  selected: ProjectImage | null
  reviewed: number
  needsCheck: number
}

const reviewLabel: Record<ProjectImage['review'], string> = {
  reviewed: 'Reviewed', empty: 'Reviewed · empty', unreviewed: 'Unreviewed', check: 'Needs check',
}

const FILTERS = [
  { id: 'all', label: 'All' }, { id: 'unreviewed', label: 'Unreviewed' }, { id: 'reviewed', label: 'Reviewed' },
] as const
type Filter = (typeof FILTERS)[number]['id']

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
  path, projectId, directoryId, selected, onSelect, showThumbnails, showNavigation, disabled, reviewVersion, openName, onForget, onGrant, menuSlot, barSlot, advance,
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
  // Where the folder's action menu goes, beside the directory picker.
  menuSlot: HTMLElement | null
  // Where Previous, Next and the open image's name go, under the image.
  barSlot: HTMLElement | null
  // Counts up each time the next image should open.
  advance: number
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
  const [filter, setFilter] = useState<Filter>('all')
  const filterRef = useRef<Filter>('all')
  const seenAdvance = useRef(advance)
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
        grant: current, offset: String(next), project: projectId, directory: directoryId, filter: filterRef.current,
        ...(delta !== undefined && anchor ? { anchor, delta: String(delta) } : {}),
      })
      if (!active.current) return
      setPage(result)
      if (result.selected && result.selectedIndex !== null) {
        const { name, revision } = result.selected
        onSelect({ grant: current, name, revision, index: result.selectedIndex })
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

  const canStep = (delta: -1 | 1) => showNavigation && !!selected && !!page && !busy && !disabled &&
    (delta < 0 ? selected.index > 0 : selected.index < page.total - 1)
  const step = (delta: -1 | 1) => { if (page && canStep(delta)) void load(page.offset, false, delta) }

  // A and D open the previous and next image.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || shortcutBlocked(event.target)) return
      const key = event.key.toLowerCase()
      if (key !== 'a' && key !== 'd') return
      event.preventDefault()
      step(key === 'a' ? -1 : 1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  // Save and next. The save also reloads this list, so wait until that is done.
  useEffect(() => {
    if (advance === seenAdvance.current || busy || disabled || inFlight.current) return
    seenAdvance.current = advance
    step(1)
  }, [advance, busy, disabled, reviewVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!showThumbnails && !showNavigation) return null

  function confirmFolder() {
    // Opened from a link before the folder was ever confirmed.
    const name = wanted.current
    wanted.current = undefined
    void load(0, true, name ? 0 : undefined, name)
  }

  const navigation = showNavigation && selected && page && barSlot && createPortal(
    <>
      <div className="flex shrink-0 gap-2">
        <button type="button" disabled={busy || disabled || selected.index === 0} aria-label="Previous image" title="Previous image (A)"
          aria-keyshortcuts="A" onClick={() => step(-1)} className={btnSecondary}>Previous</button>
        <button type="button" disabled={busy || disabled || selected.index >= page.total - 1} aria-label="Next image" title="Next image (D)"
          aria-keyshortcuts="D" onClick={() => step(1)} className={btnSecondary}>Next</button>
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium" title={selected.name}>{selected.name}</p>
        <p className="text-xs tabular-nums text-muted">{selected.index + 1} of {page.total} · {page.reviewed} reviewed</p>
      </div>
      {!showThumbnails && error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
    </>,
    barSlot,
  )

  if (!showThumbnails) return <>{navigation}</>

  return (
    <div className="mt-3 mb-3 space-y-3">
      {navigation}
      {!grant && (
        <button type="button" disabled={busy || disabled} onClick={confirmFolder} className={btnSecondary}>Confirm folder access</button>
      )}
      {grant && menuSlot && createPortal(
        <FolderMenu disabled={busy || disabled}
          actions={[
            { label: 'Refresh', run: () => void load(page?.offset ?? 0) },
            { label: 'Confirm folder again', run: confirmFolder },
            ...(remembered ? [{ label: 'Forget folder', run: () => void forget() }] : []),
          ]}
          note={remembered ? 'This folder is remembered, so the picker isn’t needed until you forget it.' : undefined} />,
        menuSlot,
      )}
      {page && (
        <div className="text-xs text-muted">
          <div className="flex items-center gap-2">
            {page.total > 0 && <progress aria-label="Folder review progress" value={page.reviewed} max={page.total} className="block h-1.5 min-w-0 flex-1 accent-accent" />}
            <span role="status" className="shrink-0 tabular-nums">{page.reviewed} of {page.total} reviewed</span>
          </div>
          {page.needsCheck > 0 && <p className="mt-1">{page.needsCheck} with saved labels to check</p>}
        </div>
      )}
      {busy && <p role="status" className="text-sm text-muted">{grant ? 'Loading images…' : 'Choose the assigned folder in the system picker…'}</p>}
      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
      {!busy && page?.total === 0 && <p className="text-sm text-muted">No PNG, JPEG or WebP images in this folder.</p>}
      {page && page.total > 0 && (
        <fieldset>
          <legend className="sr-only">Show images</legend>
          <div className="grid grid-cols-[1fr_1.4fr_1.2fr] gap-0.5 rounded-md border border-line bg-field p-0.5">
            {FILTERS.map(({ id, label }) => (
              <label key={id} className="cursor-pointer rounded px-1 py-1 text-center text-xs text-muted transition-colors hover:text-fg has-[:checked]:bg-white/10 has-[:checked]:text-fg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-soft">
                <input type="radio" name={`filter-${directoryId}`} className="sr-only" checked={filter === id}
                  disabled={busy || disabled} onChange={() => { filterRef.current = id; setFilter(id); void load(0) }} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {!busy && page && page.total > 0 && page.matching === 0 && <p className="text-sm text-muted">No {filter} images.</p>}
      {page && <div className="grid grid-cols-2 gap-2">
        {page.images.map(({ name, revision, review, index }) => {
          const params = { grant, name, revision }
          return (
            <button type="button" key={name} disabled={busy || disabled} aria-label={`${name}, ${reviewLabel[review]}`} title={`${name} · ${reviewLabel[review]}`} aria-pressed={selected?.name === name}
              onClick={() => onSelect({ ...params, index })}
              className="relative min-w-0 overflow-hidden rounded-md border border-line bg-field text-left hover:border-line-hover aria-pressed:border-accent-soft">
              <div className="grid aspect-square place-items-center overflow-hidden">
                <img src={imageUrl('thumbnail', params)} alt="" loading="lazy" className="h-full w-full object-contain" />
              </div>
              <span className="block truncate px-2 py-1 text-xs">{name}</span>
              {review !== 'unreviewed' && (
                <span aria-hidden="true" className={`absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center gap-1 rounded-full border border-line bg-canvas px-1 text-[11px] ${review === 'check' ? 'text-warn' : 'text-accent-soft'}`}>
                  {review === 'check' ? 'Check' : <CheckIcon width={12} height={12} />}
                  {review === 'empty' && 'Empty'}
                </span>
              )}
            </button>
          )
        })}
      </div>}
      {page && (page.offset > 0 || page.next !== null) && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || disabled || page.offset === 0} className={btnSecondary} onClick={() => void load(Math.max(0, page.offset - 24))}>Previous page</button>
        <button type="button" disabled={busy || disabled || page.next === null} className={btnSecondary} onClick={() => page.next !== null && void load(page.next)}>Next page</button>
      </div>}
    </div>
  )
}
