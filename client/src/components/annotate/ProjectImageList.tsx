import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { imageUrl, releaseGrant, requestProjectImage } from '../../api/images'
import { btnPrimary, btnSecondary } from '../../styles'
import { Dropdown, type DropdownOption } from '../ui/Dropdown'
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, CloseIcon, FilterIcon, FolderIcon, SearchIcon } from '../ui/icons'
import { Filmstrip } from './Filmstrip'
import { FolderMenu } from './FolderMenu'
import { nextPending } from './reviewQueue'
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

type ReviewFilter = 'unreviewed' | 'reviewed' | 'all' | 'check'

const reviewLabel: Record<ProjectImage['review'], string> = {
  reviewed: 'Reviewed', empty: 'Reviewed · empty', unreviewed: 'Unreviewed', check: 'Needs check',
}

const PAGE_SIZE = 24

export { imageUrl, requestProjectImage }

export interface ImageSelection {
  grant: string
  index: number
  name: string
  revision: string
}

export function ProjectImageList({
  path, projectId, directoryId, selected, displayedName, onSelect, onNeighbors, showThumbnails, showNavigation, disabled, reviewVersion, openName, onForget, onGrant, menuSlot, barSlot, advance, onCount, reviewEnabled,
}: {
  path: string
  projectId: string
  directoryId: string
  selected?: ImageSelection
  displayedName?: string
  onSelect: (image: ImageSelection) => void
  onNeighbors?: (neighbors: { grant: string; name: string }[]) => void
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
  onCount: (total: number | undefined) => void
  reviewEnabled: boolean
}) {
  const [remembered, setRemembered] = useState(false)
  const [grant, setGrant] = useState('')
  const [page, setPage] = useState<ImagePage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const tokens = useRef(new Set<string>())
  const seenReview = useRef(reviewVersion)
  const choosing = useRef(false)
  const requestSeq = useRef(0)
  const listAbort = useRef<AbortController | null>(null)
  const [filter, setFilter] = useState<ReviewFilter>(reviewEnabled ? 'unreviewed' : 'all')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [candidate, setCandidate] = useState<ProjectImage>()
  const [queueError, setQueueError] = useState('')
  const activeFilter: ReviewFilter = reviewEnabled ? filter : 'all'
  const after = selected?.index ?? -1

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 150)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    onCount(page?.total)
    return () => onCount(undefined)
  }, [page?.total, onCount])

  useEffect(() => {
    setCandidate(undefined)
    setQueueError('')
    if (!showThumbnails || !reviewEnabled || !page || !grant) return
    const pendingCount = page.total - page.reviewed
    if (pendingCount <= 0) return
    const controller = new AbortController()
    const { signal } = controller
    const readUnreviewed = (offset: number) => requestProjectImage<ImagePage>('list',
      { grant, project: projectId, directory: directoryId, offset: String(offset), filter: 'unreviewed' }, { signal })
    function fail(err: unknown) {
      if (!signal.aborted) setQueueError(err instanceof Error ? err.message : 'Could not load images.')
    }
    const viewingUnfilteredQueue = activeFilter === 'unreviewed' && !debouncedQuery
    const cached = new Map<number, ProjectImage[]>(viewingUnfilteredQueue ? [[page.offset, page.images]] : [])
    // The current page usually already contains both the anchor and its successor.
    const local = viewingUnfilteredQueue && (page.offset === 0 || page.images[0]?.index <= after)
      ? page.images.find((item) => item.index > after) : undefined
    if (local) setCandidate(local)
    else void nextPending(after, pendingCount, PAGE_SIZE, async (offset) => {
      const existing = cached.get(offset)
      if (existing) return existing
      const images = (await readUnreviewed(offset)).images
      cached.set(offset, images)
      return images
    }).then((result) => { if (!signal.aborted) setCandidate(result) }).catch(fail)
    return () => controller.abort()
  }, [after, page, showThumbnails, reviewEnabled, grant, projectId, directoryId, activeFilter, debouncedQuery])

  const seenAdvance = useRef(advance)
  const release = releaseGrant

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      listAbort.current?.abort()
      for (const token of tokens.current) release(token)
      tokens.current.clear()
    }
  }, [])

  async function load(
    next: number,
    authorize = false,
    delta?: -1 | 0 | 1,
    anchor = selected?.name,
    known = grant,
    nextFilter: ReviewFilter = activeFilter,
    nextQuery = debouncedQuery,
  ) {
    if (authorize && choosing.current) return
    if (authorize) choosing.current = true
    listAbort.current?.abort()
    const controller = new AbortController()
    listAbort.current = controller
    const seq = ++requestSeq.current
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
      const params: Record<string, string> = {
        grant: current,
        offset: String(next),
        project: projectId,
        directory: directoryId,
        filter: nextFilter,
        ...(nextQuery ? { query: nextQuery } : {}),
        ...(delta !== undefined && anchor ? { anchor, delta: String(delta) } : {}),
      }
      const result = await requestProjectImage<ImagePage>('list', params, { signal: controller.signal })
      if (!active.current || seq !== requestSeq.current) return
      // If a folder is already 100% reviewed on initial load, show the reviewed images instead of an empty queue.
      if (reviewEnabled && nextFilter === 'unreviewed' && !nextQuery && result.total > 0 && result.reviewed === result.total && delta === undefined) {
        setFilter('reviewed')
        const reviewedResult = await requestProjectImage<ImagePage>('list', {
          grant: current, offset: '0', project: projectId, directory: directoryId, filter: 'reviewed',
        }, { signal: controller.signal })
        if (!active.current || seq !== requestSeq.current) return
        setPage(reviewedResult)
        return
      }
      setPage(result)
      if (result.selected && result.selectedIndex !== null) {
        const { name, revision } = result.selected
        onSelect({ grant: current, name, revision, index: result.selectedIndex })
      }
    } catch (e) {
      if (!active.current || controller.signal.aborted || seq !== requestSeq.current) return
      setError(e instanceof Error ? e.message : 'The image request failed.')
    } finally {
      if (authorize) choosing.current = false
      if (active.current && seq === requestSeq.current) setBusy(false)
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

  // Reload from offset 0 when the user changes filter or search query.
  const filterKey = `${activeFilter}\0${debouncedQuery}`
  const seenFilterKey = useRef(filterKey)
  useEffect(() => {
    if (seenFilterKey.current === filterKey) return
    seenFilterKey.current = filterKey
    if (!grant) return
    void load(0, false, undefined, undefined, grant, activeFilter, debouncedQuery)
  }, [filterKey, grant]) // eslint-disable-line react-hooks/exhaustive-deps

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

  const windowByIndex = useRef(new Map<number, ProjectImage>())
  const requestedIndexRef = useRef<number | undefined>(selected?.index)
  requestedIndexRef.current = selected?.index

  const reportNeighbors = useRef(onNeighbors)
  reportNeighbors.current = onNeighbors

  const handleWindowImages = (imgs: ProjectImage[]) => {
    windowByIndex.current.clear()
    for (const img of imgs) windowByIndex.current.set(img.index, img)
    if (selected && grant) {
      const next = windowByIndex.current.get(selected.index + 1)
      const prev = windowByIndex.current.get(selected.index - 1)
      const list = [next, prev]
        .filter((item): item is ProjectImage => Boolean(item))
        .map((item) => ({ grant, name: item.name }))
      reportNeighbors.current?.(list)
    }
  }

  useEffect(() => {
    if (!selected || !grant) return
    const next = windowByIndex.current.get(selected.index + 1)
    const prev = windowByIndex.current.get(selected.index - 1)
    const list = [next, prev]
      .filter((item): item is ProjectImage => Boolean(item))
      .map((item) => ({ grant, name: item.name }))
    reportNeighbors.current?.(list)
  }, [selected, grant])

  const canStep = (delta: -1 | 1) => {
    if (!showNavigation || !selected || !page || disabled) return false
    const currentIdx = requestedIndexRef.current ?? selected.index
    return delta < 0 ? currentIdx > 0 : currentIdx < page.total - 1
  }
  const step = (delta: -1 | 1) => {
    if (!page || !selected || !grant || disabled) return
    const currentIdx = requestedIndexRef.current ?? selected.index
    const targetIdx = currentIdx + delta
    if (targetIdx < 0 || targetIdx >= page.total) return
    requestedIndexRef.current = targetIdx
    const cached = windowByIndex.current.get(targetIdx)
    if (cached) {
      onSelect({ grant, name: cached.name, revision: cached.revision, index: cached.index })
      return
    }
    void load(targetIdx, false, 0, undefined, grant, 'all', '')
  }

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
    if (advance === seenAdvance.current || busy || disabled || choosing.current) return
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
      <Filmstrip key={selected.grant} selected={selected} displayedName={displayedName} project={projectId} directory={directoryId} disabled={disabled}
        total={page.total} reviewVersion={reviewVersion} onSelect={onSelect} onWindowImages={handleWindowImages} step={step} />
      <div className="flex min-w-0 flex-1 items-center gap-3 border-t border-line bg-panel px-3 py-2 text-xs tabular-nums text-muted">
        {reviewEnabled && (
          <div className="flex min-w-0 items-center gap-2">
            <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-line sm:block">
              <div className="h-full rounded-full bg-accent-soft transition-[width]" style={{ width: `${100 * page.reviewed / Math.max(1, page.total)}%` }} />
            </div>
            <span className="truncate">
              <strong className="font-medium text-fg">{page.reviewed}</strong> / {page.total} reviewed
            </span>
          </div>
        )}
        <div role="group" aria-label="Image navigation" className="ml-auto inline-flex shrink-0 items-center rounded-md border border-line bg-field">
          <button
            type="button"
            disabled={!canStep(-1)}
            aria-label="Previous image"
            title="Previous image (A)"
            onClick={() => step(-1)}
            className="grid size-7 cursor-pointer place-items-center rounded-l-md text-muted transition-colors hover:bg-line hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-30"
          >
            <ChevronDownIcon width={14} height={14} className="rotate-90" />
          </button>
          <span className="border-x border-line px-2.5 text-xs font-medium tabular-nums text-fg">
            {selected.index + 1} / {page.total}
          </span>
          <button
            type="button"
            disabled={!canStep(1)}
            aria-label="Next image"
            title="Next image (D)"
            onClick={() => step(1)}
            className="grid size-7 cursor-pointer place-items-center rounded-r-md text-muted transition-colors hover:bg-line hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-30"
          >
            <ChevronDownIcon width={14} height={14} className="-rotate-90" />
          </button>
        </div>
      </div>
      {!showThumbnails && error && <p role="alert" className="px-3 py-1 text-xs text-danger-soft">{error}</p>}
    </>,
    barSlot,
  )

  if (!showThumbnails) return <>{navigation}</>

  function select(item: ProjectImage) {
    onSelect({ grant, name: item.name, revision: item.revision, index: item.index })
  }

  function renderRow(item: ProjectImage) {
    const { name, revision, review } = item
    const open = selected?.name === name
    const slash = name.lastIndexOf('/')
    const filename = name.slice(slash + 1)
    const dotClass = review === 'reviewed' || review === 'empty'
      ? 'bg-accent-soft'
      : review === 'check'
        ? 'bg-warn'
        : 'border border-faint'
    return (
      <button
        key={name}
        type="button"
        disabled={busy || disabled}
        aria-pressed={open}
        title={`${name} — ${reviewLabel[review]}`}
        onClick={() => select(item)}
        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-muted transition-colors hover:bg-field hover:text-fg aria-pressed:bg-accent/15 aria-pressed:text-fg aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-accent-soft/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
      >
        <img
          src={imageUrl('thumbnail', { grant, name, revision })}
          alt=""
          loading="lazy"
          className="h-5 w-7 shrink-0 rounded-sm bg-canvas object-cover"
        />
        <span className={`min-w-0 flex-1 truncate text-xs ${open ? 'font-medium text-fg' : ''}`}>
          {filename}
        </span>
        {reviewEnabled && (
          <>
            <span className="sr-only">{reviewLabel[review]}</span>
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dotClass}`} />
          </>
        )}
      </button>
    )
  }

  const unreviewedCount = page ? page.total - page.reviewed : 0
  const groups: { folder: string; items: ProjectImage[] }[] = []
  if (page) {
    for (const item of page.images) {
      const slash = item.name.lastIndexOf('/')
      const folder = slash < 0 ? '' : item.name.slice(0, slash)
      const last = groups[groups.length - 1]
      if (last && last.folder === folder) last.items.push(item)
      else groups.push({ folder, items: [item] })
    }
  }
  const hasFolders = groups.some((group) => group.folder !== '')

  const filterOptions: DropdownOption<ReviewFilter>[] = page ? [
    { value: 'unreviewed', label: 'Unreviewed', meta: unreviewedCount, leading: <span aria-hidden="true" className="size-2 rounded-full border border-faint" /> },
    { value: 'reviewed', label: 'Reviewed', meta: page.reviewed, leading: <span aria-hidden="true" className="size-2 rounded-full bg-accent-soft" /> },
    ...(page.needsCheck > 0 ? [{ value: 'check' as const, label: 'Needs check', triggerLabel: 'Check', meta: page.needsCheck, leading: <span aria-hidden="true" className="size-2 rounded-full bg-warn" /> }] : []),
    { value: 'all', label: 'All images', triggerLabel: 'All', meta: page.total },
  ] : []

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {navigation}

      {grant && menuSlot && createPortal(
        <FolderMenu disabled={busy || disabled}
          actions={[
            { label: 'Refresh', run: () => void load(page?.offset ?? 0) },
            ...(!directoryId.startsWith('dataset:') ? [{ label: 'Confirm folder again', run: confirmFolder }] : []),
            ...(remembered && !directoryId.startsWith('dataset:') ? [{ label: 'Forget folder', run: () => void forget() }] : []),
          ]}
          note={directoryId.startsWith('dataset:')
            ? 'Owned by this project — works offline without external folder access.'
            : remembered ? 'This folder is remembered, so the picker isn’t needed until you forget it.' : undefined} />,
        menuSlot,
      )}

      {/* Search + compact status filter on one row */}
      {page && page.total > 0 && (
        <div className="shrink-0 space-y-1.5 border-b border-line px-3 pb-2.5 pt-2">
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <SearchIcon width={13} height={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter filenames…"
                aria-label="Filter image filenames"
                className="w-full rounded-md border border-line bg-canvas py-1.5 pl-8 pr-7 text-xs text-fg placeholder:text-faint focus:border-accent-soft focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear filename filter"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-faint hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
                >
                  <CloseIcon width={12} height={12} />
                </button>
              )}
            </div>

            {reviewEnabled && (
              <Dropdown
                options={filterOptions}
                value={activeFilter}
                onChange={setFilter}
                label="Filter by review status"
                size="sm"
                align="right"
                menuWidth={196}
                icon={<FilterIcon width={13} height={13} className={activeFilter === 'check' ? 'text-warn' : activeFilter !== 'all' ? 'text-accent-soft' : 'text-muted'} />}
                checkClassName={activeFilter === 'check' ? 'text-warn' : 'text-accent-soft'}
                className={activeFilter === 'check' ? 'shrink-0 border-warn/60 bg-warn/10 text-warn' : 'shrink-0'}
              />
            )}
          </div>

          {!reviewEnabled && (
            <p className="text-xs tabular-nums text-muted">
              {debouncedQuery ? `${page.matching} of ${page.total}` : `${page.total}`} {page.total === 1 ? 'image' : 'images'}
            </p>
          )}
        </div>
      )}

      {/* Middle scrollable area: folder prompt, errors, or high-density explorer tree */}
      <div className="min-h-24 max-h-[55vh] flex-1 overflow-y-auto px-2 py-2 lg:max-h-none lg:[scrollbar-width:thin]">
        {!grant && (
          <div className="px-1 py-2">
            <button type="button" disabled={busy || disabled} onClick={confirmFolder} className={btnSecondary}>Confirm folder access</button>
          </div>
        )}

        {queueError && <p role="alert" className="px-1 py-1 text-xs text-danger-soft">{queueError}</p>}
        {busy && <p role="status" className={page ? 'sr-only' : 'px-1 py-2 text-xs text-muted'}>{grant ? 'Loading images…' : 'Choose the assigned folder in the system picker…'}</p>}
        {error && <p role="alert" className="px-1 py-1 text-xs text-danger-soft">{error}</p>}
        {!busy && page?.total === 0 && <p className="px-1 py-2 text-xs text-muted">No PNG, JPEG or WebP images in this folder.</p>}

        {page && page.total > 0 && (
          <section aria-label="Folder images" className="space-y-1.5">
            {page.images.length === 0 ? (
              <div className="space-y-2 px-2 py-6 text-center text-xs text-faint">
                <p>No matching images</p>
                {(debouncedQuery || activeFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => { setQuery(''); setFilter('all') }}
                    className={btnSecondary}
                  >
                    Show all images
                  </button>
                )}
              </div>
            ) : hasFolders ? (
              groups.map(({ folder, items }) => {
                const key = folder || '(root)'
                const isCollapsed = !!collapsed[key]
                return (
                  <div key={key}>
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
                      className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-xs text-muted hover:bg-field/60 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                    >
                      <ChevronDownIcon width={13} height={13} className={`transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
                      <FolderIcon width={13} height={13} />
                      <span className="truncate font-medium">{key}</span>
                      <span className="ml-auto text-[11px] tabular-nums text-faint">{items.length}</span>
                    </button>
                    {!isCollapsed && (
                      <div className="mt-0.5 space-y-0.5 pl-3">
                        {items.map(renderRow)}
                      </div>
                    )}
                  </div>
                )
              })
            ) : (
              <div className="space-y-0.5">
                {page.images.map(renderRow)}
              </div>
            )}

            {(page.offset > 0 || page.next !== null) && (
              <div className="mt-2 flex items-center justify-between gap-1 border-t border-line px-1 pt-2 text-xs tabular-nums text-muted">
                <button type="button" disabled={busy || disabled || !page.offset} className={btnSecondary} onClick={() => void load(Math.max(0, page.offset - PAGE_SIZE))}>Back</button>
                <span>{page.offset + 1}–{page.offset + page.images.length} of {page.matching}</span>
                <button type="button" disabled={busy || disabled || page.next === null} className={btnSecondary} onClick={() => page.next !== null && void load(page.next)}>More</button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Anchored bottom progress & primary action */}
      {page && reviewEnabled && page.total > 0 && (
        <section aria-label="Review progress" className="shrink-0 space-y-2 border-t border-line bg-canvas/70 p-3">
          <div className="flex items-center justify-between text-xs tabular-nums">
            <span className="text-muted">
              <strong className="font-semibold text-fg">{page.reviewed} / {page.total}</strong> reviewed
            </span>
            <span className="font-medium text-accent-soft">{Math.floor(100 * page.reviewed / page.total)}%</span>
          </div>
          <progress
            aria-label="Folder review progress"
            value={page.reviewed}
            max={page.total}
            className="block h-1 w-full overflow-hidden rounded-full bg-line accent-accent-soft [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent-soft"
          />
          {page.needsCheck > 0 && activeFilter !== 'check' && (
            <button
              type="button"
              onClick={() => setFilter('check')}
              className="block text-left text-xs text-warn hover:underline focus-visible:outline-2 focus-visible:outline-accent-soft"
            >
              {page.needsCheck} with saved labels to check
            </button>
          )}
          {unreviewedCount > 0 ? (
            <button
              type="button"
              className={`${btnPrimary} w-full`}
              title={candidate?.name}
              disabled={disabled || busy || !candidate}
              onClick={() => candidate && select(candidate)}
            >
              Open next unreviewed <ArrowRightIcon width={15} height={15} />
            </button>
          ) : (
            <p role="status" className="flex items-center gap-2 text-xs font-medium text-accent-soft">
              <CheckIcon width={15} height={15} />All images reviewed
            </p>
          )}
        </section>
      )}
    </div>
  )
}
