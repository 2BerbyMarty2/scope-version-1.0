import { useEffect, useId, useMemo, useRef } from 'react'
import { Link, type To } from 'react-router-dom'
import { models } from '../../data/models'
import { MODEL_TYPE_LABELS, type Model } from '@scope/shared/types'
import { inputField } from '../../styles'
import { useModelListStore } from '../../store/modelList'
import { isActive, percent, useDownloadsStore, useTransfer } from '../../store/downloads'
import { ImportWeights } from './ImportWeights'
import { KindFilter, type KindFilterValue } from './KindFilter'
import { ModelFilter, type ModelFilterValue } from './ModelFilter'
import { SUPPORT_STYLES } from './SupportBadge'
import { TrainedBadge } from './TrainedBadge'
import { CheckIcon, FilterIcon, SearchIcon } from '../ui/icons'

interface ModelsListProps {
  // The model to highlight and scroll into view.
  currentId?: string
  // On a model's page, a model that the search or filters hide would leave the list
  // with nothing highlighted, so the filters are cleared when the page changes to one.
  resetWhenHidden?: boolean
  // Where each entry goes; the model's own page by default.
  hrefFor?: (model: Model) => To
  // Replaces the support dot on each entry (and its text for screen readers), for a page that
  // has something else to say about every model, such as how it runs on this computer.
  marker?: (model: Model) => { dot: string; label: string }
}

// The list of every model: a search box, the kind and type filters, and a list that
// scrolls on its own, with the models you trained above the standard ones. It sits
// on the left of a model's page, and is the whole page on a phone. Fills whatever
// height its parent gives it.
export function ModelsList({ currentId, resetWhenHidden = false, hrefFor, marker }: ModelsListProps) {
  const query = useModelListStore((s) => s.query)
  const kind = useModelListStore((s) => s.kind)
  const type = useModelListStore((s) => s.type)
  const setQuery = useModelListStore((s) => s.setQuery)
  const setKind = useModelListStore((s) => s.setKind)
  const setType = useModelListStore((s) => s.setType)
  const filtersOpen = useModelListStore((s) => s.filtersOpen)
  const setFiltersOpen = useModelListStore((s) => s.setFiltersOpen)
  const reset = useModelListStore((s) => s.reset)
  const listRef = useRef<HTMLDivElement>(null)
  const idPrefix = useId()
  const filtersId = `${idPrefix}-filters`

  const q = query.trim().toLowerCase()

  // Models matching the search text, before the filters. Each filter's counts are
  // taken with the search text and the other filter applied, so they show what each
  // choice would list.
  const matching = useMemo(
    () =>
      q
        ? models.filter((m) => [m.name, m.description, MODEL_TYPE_LABELS[m.type]].join(' ').toLowerCase().includes(q))
        : models,
    [q],
  )
  const inKind = (m: Model) => kind === 'all' || m.kind === kind
  const inType = (m: Model) => type === 'all' || m.type === type
  const visible = matching.filter((m) => inKind(m) && inType(m))
  const activeFilters = (kind !== 'all' ? 1 : 0) + (type !== 'all' ? 1 : 0)

  const inTypeOnly = matching.filter(inType)
  const kindCounts: Record<KindFilterValue, number> = {
    all: inTypeOnly.length,
    trained: inTypeOnly.filter((m) => m.kind === 'trained').length,
    standard: inTypeOnly.filter((m) => m.kind === 'standard').length,
  }
  const inKindOnly = matching.filter(inKind)
  const typeCounts: Record<ModelFilterValue, number> = {
    all: inKindOnly.length,
    detection: inKindOnly.filter((m) => m.type === 'detection').length,
    segmentation: inKindOnly.filter((m) => m.type === 'segmentation').length,
    classification: inKindOnly.filter((m) => m.type === 'classification').length,
  }

  // With no filter on the kind the list has two groups, under headings. The trained
  // group stays, saying so, when you have not trained any model yet.
  const showHeadings = kind === 'all'
  const trainedRows = visible.filter((m) => m.kind === 'trained')
  const standardRows = visible.filter((m) => m.kind === 'standard')
  const noTrainedYet = !models.some((m) => m.kind === 'trained')
  const groups = [
    { key: 'trained', title: 'Trained by you', label: 'Trained models', rows: trainedRows, show: trainedRows.length > 0 || (showHeadings && noTrainedYet && !q && type === 'all') },
    { key: 'standard', title: 'Standard models', label: 'Standard models', rows: standardRows, show: standardRows.length > 0 },
  ].filter((g) => g.show)

  // When the page changes: clear filters that hide the new model, then bring it into view.
  useEffect(() => {
    if (resetWhenHidden && currentId && !visible.some((m) => m.id === currentId)) {
      reset()
      return
    }
    const list = listRef.current
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!list || !current) return
    list.scrollTop = current.offsetTop - list.clientHeight / 2 + current.offsetHeight / 2
    // Only when the page changes, not while typing in the filter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId])

  const emptyMessage =
    kind === 'trained' && noTrainedYet
      ? "You haven't trained a model yet. Train one from a project's Training tab."
      : `${['No', kind === 'all' ? '' : kind, type === 'all' ? '' : MODEL_TYPE_LABELS[type].toLowerCase(), 'models', q ? `match “${query.trim()}”` : 'here']
          .filter(Boolean)
          .join(' ')}.`

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-panel">
      <div className="flex flex-col gap-2 border-b border-line p-3">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold">All models</p>
          <p className="mr-auto text-xs text-faint">
            {visible.length === models.length ? models.length : `${visible.length} of ${models.length}`}
          </p>
          {/* Not on a page that uses the list for something else. */}
          {!hrefFor && <ImportWeights />}
        </div>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <SearchIcon
              width={16}
              height={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models"
              aria-label="Search models"
              className={`${inputField} w-full pl-9`}
            />
          </div>
          <button
            type="button"
            title="Filters"
            aria-label={activeFilters > 0 ? `Filters, ${activeFilters} active` : 'Filters'}
            aria-expanded={filtersOpen}
            aria-controls={filtersId}
            onClick={() => setFiltersOpen(!filtersOpen)}
            className={`relative inline-flex w-[34px] shrink-0 items-center justify-center rounded-md border border-line transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft ${
              filtersOpen ? 'bg-white/10 text-fg' : 'bg-field text-muted hover:bg-white/5 hover:text-fg'
            }`}
          >
            <FilterIcon width={16} height={16} />
            {activeFilters > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1.5 -top-1.5 grid size-4 place-items-center rounded-full bg-accent text-[10px] font-medium leading-none text-white"
              >
                {activeFilters}
              </span>
            )}
          </button>
        </div>
        {filtersOpen && (
          <div id={filtersId} className="flex flex-col gap-2">
            <div>
              <p aria-hidden="true" className="mb-1 text-xs text-faint">
                Kind
              </p>
              <KindFilter value={kind} onChange={setKind} counts={kindCounts} />
            </div>
            <div>
              <p aria-hidden="true" className="mb-1 text-xs text-faint">
                Type
              </p>
              <ModelFilter value={type} onChange={setType} counts={typeCounts} />
            </div>
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted">{emptyMessage}</p>
      ) : (
        // Remounted when the results change, so it starts back at the top.
        // Focusable so it can be scrolled with the keyboard. The scroll padding keeps a row
        // that is scrolled into view from ending up under a sticky group heading.
        <div
          key={`${kind}|${type}|${q}`}
          ref={listRef}
          role="region"
          aria-label="Models"
          tabIndex={0}
          className="relative min-h-0 flex-1 scroll-pt-8 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
        >
          {groups.map((g) => {
            const headingId = `${idPrefix}-${g.key}`
            return (
              <section key={g.key} aria-labelledby={showHeadings ? headingId : undefined}>
                {showHeadings && (
                  <h3
                    id={headingId}
                    className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-panel px-3 py-1.5 text-xs font-medium text-faint"
                  >
                    {g.title}
                    <span className="font-normal">{g.rows.length}</span>
                  </h3>
                )}
                {g.rows.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-muted">None yet. Train one from a project's Training tab.</p>
                ) : (
                  <ul aria-label={showHeadings ? undefined : g.label} aria-labelledby={showHeadings ? headingId : undefined} className="py-1">
                    {g.rows.map((m) => (
                      <ModelItem key={m.id} model={m} current={m.id === currentId} to={hrefFor ? hrefFor(m) : `/models/${m.id}`} marker={marker?.(m)} />
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        {visible.length} {visible.length === 1 ? 'model' : 'models'} shown
      </p>
    </div>
  )
}

function ModelItem({
  model: m,
  current,
  to,
  marker,
}: {
  model: Model
  current: boolean
  to: To
  marker?: { dot: string; label: string }
}) {
  const support = SUPPORT_STYLES[m.support.status]
  const dot = marker ?? { dot: support.dot, label: support.label }
  const transfer = useTransfer(m)
  const start = useDownloadsStore((s) => s.start)
  const cancel = useDownloadsStore((s) => s.cancel)
  const active = isActive(transfer)
  const failed = transfer?.state === 'failed'
  const state = !transfer
    ? undefined
    : {
        queued: 'Queued',
        downloading: `${percent(transfer)}%`,
        verifying: 'Verifying',
        complete: 'Downloaded',
        cancelled: undefined,
        failed: 'Failed',
      }[transfer.state]
  return (
    <li className="flex items-center">
      <Link
        to={to}
        aria-current={current ? 'page' : undefined}
        className={`flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft ${
          current ? 'bg-white/10 text-fg' : 'text-muted hover:bg-white/5 hover:text-fg'
        }`}
      >
        <span aria-hidden="true" title={marker ? marker.label : m.support.reason} className={`size-1.5 shrink-0 rounded-full ${dot.dot}`} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate">{m.name}</span>
            {m.kind === 'trained' && <TrainedBadge />}
          </span>
          <span className="block truncate text-xs text-faint">
            {MODEL_TYPE_LABELS[m.type]} · {m.size}
          </span>
        </span>
        {m.status === 'downloaded' && <CheckIcon width={14} height={14} className="shrink-0 text-accent-soft" />}
        {state && <span className={`shrink-0 text-xs ${failed ? 'text-danger-soft' : 'text-muted'}`}>{state}</span>}
        <span className="sr-only">
          {dot.label}
          {m.status === 'downloaded' ? ', downloaded' : ''}
          {transfer?.state === 'downloading' ? ' downloaded so far' : ''}
        </span>
      </Link>
      {(active || (failed && m.download)) && (
        <button
          type="button"
          onClick={() => void (active ? cancel(m.id) : start(m.id, m.download!.bytes))}
          aria-label={active ? `Cancel downloading ${m.name}` : `Retry downloading ${m.name}`}
          className="mr-2 shrink-0 rounded-md px-1.5 py-1 text-xs text-muted transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
        >
          {active ? 'Cancel' : 'Retry'}
        </button>
      )}
    </li>
  )
}
