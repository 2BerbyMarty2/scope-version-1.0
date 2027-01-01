import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import type {
  ImportJob,
  KaggleConnectionStatus,
  KaggleDatasetDetail,
  KaggleDatasetSummary,
  KaggleLicenseFilter,
  KaggleSearchReply,
  KaggleSort,
} from '@scope/shared/managedDataSchema'
import type { Project } from '@scope/shared/types'
import { kaggleRequest } from '../../api/datasets'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dropdown, type DropdownOption } from '../ui/Dropdown'
import { ExternalLinkIcon, SearchIcon } from '../ui/icons'

function formatBytes(bytes: number): string {
  if (!bytes) return 'Unknown size'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

const SORT_OPTIONS: DropdownOption<KaggleSort>[] = [
  { value: 'hottest', label: 'Hottest' },
  { value: 'votes', label: 'Most votes' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'active', label: 'Most active' },
  { value: 'published', label: 'Newest' },
]

const LICENSE_OPTIONS: DropdownOption<KaggleLicenseFilter>[] = [
  { value: 'all', label: 'All licenses' },
  { value: 'cc', label: 'Creative Commons' },
  { value: 'gpl', label: 'GPL' },
  { value: 'odb', label: 'Open Data' },
  { value: 'other', label: 'Other' },
]

const SIZE_OPTIONS: DropdownOption[] = [
  { value: '0', label: 'Any size' },
  { value: '50', label: 'Up to 50 MB' },
  { value: '250', label: 'Up to 250 MB' },
  { value: '1024', label: 'Up to 1 GB' },
  { value: '5120', label: 'Up to 5 GB' },
]

const kaggleJson = <T,>(url: string, signal?: AbortSignal): Promise<T> =>
  kaggleRequest<T>(url.replace(/^\/api\/kaggle/, ''), signal)

// Full-page Kaggle dataset browser. All API calls & credentials stay server-side.
export function KaggleBrowser({
  project,
  onStarted,
  onClose,
}: {
  project: Project
  onStarted: (job: ImportJob) => void
  onClose?: () => void
}) {
  const [status, setStatus] = useState<KaggleConnectionStatus>()
  const [testingConn, setTestingConn] = useState(false)
  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [sortBy, setSortBy] = useState<KaggleSort>('hottest')
  const [license, setLicense] = useState<KaggleLicenseFilter>('all')
  const [maxSizeMb, setMaxSizeMb] = useState(0)
  const [page, setPage] = useState(1)
  const [results, setResults] = useState<KaggleSearchReply>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [selectedRef, setSelectedRef] = useState<string | null>(null)
  const [detail, setDetail] = useState<KaggleDatasetDetail>()
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [localName, setLocalName] = useState('')
  const [starting, setStarting] = useState(false)
  const searchId = useId()
  const nameId = useId()

  useEffect(() => {
    void kaggleJson<KaggleConnectionStatus>('/api/kaggle/status').then(setStatus).catch(() => {})
  }, [])

  async function testConnection() {
    setTestingConn(true)
    try {
      setStatus(await kaggleJson<KaggleConnectionStatus>('/api/kaggle/status?verify=1'))
    } catch (failure) {
      setStatus((prev) => ({
        configured: prev?.configured ?? false,
        source: prev?.source ?? 'none',
        hint: prev?.hint ?? '',
        verified: false,
        reachable: false,
        message: failure instanceof Error ? failure.message : 'Could not test Kaggle connection.',
      }))
    } finally {
      setTestingConn(false)
    }
  }

  const runSearch = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({
        search: submittedQuery,
        page: String(page),
        sortBy,
        license,
        maxSizeMb: String(maxSizeMb),
      })
      const reply = await kaggleJson<KaggleSearchReply>(`/api/kaggle/search?${params}`, signal)
      if (!signal?.aborted) setResults(reply)
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : 'Could not search Kaggle.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [submittedQuery, page, sortBy, license, maxSizeMb])

  useEffect(() => {
    const controller = new AbortController()
    void runSearch(controller.signal)
    return () => controller.abort()
  }, [runSearch])

  async function inspectDataset(item: KaggleDatasetSummary) {
    setSelectedRef(item.ref)
    setDetail(undefined)
    setDetailError('')
    setLoadingDetail(true)
    setLocalName(item.title.slice(0, 80))
    try {
      const info = await kaggleJson<KaggleDatasetDetail>(
        `/api/kaggle/datasets/${encodeURIComponent(item.owner)}/${encodeURIComponent(item.slug)}`,
      )
      setDetail(info)
      setLocalName(info.title.slice(0, 80))
    } catch (failure) {
      setDetailError(failure instanceof Error ? failure.message : 'Could not load dataset details.')
    } finally {
      setLoadingDetail(false)
    }
  }

  async function startDownload() {
    if (!detail || starting || !localName.trim()) return
    setStarting(true)
    setDetailError('')
    try {
      const job = await projectRequest<ImportJob>(
        `/${encodeURIComponent(project.id)}/datasets/import-kaggle`,
        'POST',
        {
          owner: detail.owner,
          slug: detail.slug,
          version: detail.version,
          name: localName.trim(),
          license: detail.licenseName,
          url: detail.url,
          expectedBytes: detail.totalBytes,
        },
      )
      onStarted(job)
      onClose?.()
    } catch (failure) {
      setDetailError(failure instanceof Error ? failure.message : 'Could not start Kaggle download.')
    } finally {
      setStarting(false)
    }
  }

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault()
    setPage(1)
    setSubmittedQuery(query.trim())
  }

  const enoughSpace = detail ? detail.estimatedRequiredBytes <= detail.freeBytes : true
  const statusHealthy = status ? (status.verified === true || (status.verified !== false && status.configured)) : true

  return (
    <div className="flex flex-col gap-5">
      {/* Compact credentials status */}
      {status && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs ${
          status.verified === false
            ? 'border-danger/40 bg-danger/10 text-danger-soft'
            : statusHealthy
              ? 'border-line bg-panel text-muted'
              : 'border-warn/40 bg-warn/10 text-warn'
        }`}>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              aria-hidden="true"
              className={`size-2 shrink-0 rounded-full ${
                status.verified === false ? 'bg-danger-soft' : statusHealthy ? 'bg-accent-soft' : 'bg-warn'
              }`}
            />
            <span className="truncate">
              <strong className="font-medium text-fg">
                {status.verified === true
                  ? 'Kaggle connected'
                  : status.verified === false
                    ? 'Connection check failed'
                    : status.configured
                      ? 'Kaggle ready'
                      : 'No Kaggle credentials found'}
              </strong>
              {(status.message || status.hint) && (
                <span className="ml-1.5 text-muted">{status.message ?? status.hint}</span>
              )}
            </span>
          </div>
          <button
            type="button"
            disabled={testingConn}
            onClick={() => void testConnection()}
            className="shrink-0 cursor-pointer rounded-md border border-line bg-field px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:bg-line disabled:opacity-50"
          >
            {testingConn ? 'Testing…' : 'Test connection'}
          </button>
        </div>
      )}

      {/* Spacious search & custom Dropdown filters */}
      <form onSubmit={onSearchSubmit} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative flex min-w-56 flex-1 items-center">
          <label htmlFor={searchId} className="sr-only">Search Kaggle datasets</label>
          <SearchIcon width={15} height={15} className="pointer-events-none absolute left-3 text-faint" />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Kaggle datasets, e.g. tea leaf, road signs…"
            className={`${inputField} w-full pl-9`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown
            options={SORT_OPTIONS}
            value={sortBy}
            onChange={(val) => { setSortBy(val); setPage(1) }}
            label="Sort by"
            className="min-w-36"
          />
          <Dropdown
            options={LICENSE_OPTIONS}
            value={license}
            onChange={(val) => { setLicense(val); setPage(1) }}
            label="License filter"
            className="min-w-36"
          />
          <Dropdown
            options={SIZE_OPTIONS}
            value={String(maxSizeMb)}
            onChange={(val) => { setMaxSizeMb(Number(val)); setPage(1) }}
            label="Maximum size"
            className="min-w-32"
          />
          <button type="submit" disabled={loading} className={btnPrimary}>Search</button>
        </div>
      </form>

      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}

      {/* Master-detail split */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-2.5">
          {loading ? (
            <p role="status" className="rounded-lg border border-line bg-panel py-12 text-center text-sm text-muted">Searching Kaggle…</p>
          ) : !results?.datasets.length ? (
            <p className="rounded-lg border border-dashed border-line py-12 text-center text-sm text-muted">
              No matching Kaggle datasets found.
            </p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
              {results.datasets.map((item) => {
                const active = selectedRef === item.ref
                return (
                  <li key={item.ref}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => void inspectDataset(item)}
                      className={`flex w-full cursor-pointer flex-col gap-1 px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft ${
                        active
                          ? 'bg-accent/15 ring-1 ring-inset ring-accent-soft/50'
                          : 'hover:bg-field/70'
                      }`}
                    >
                      <span className="truncate text-sm font-medium text-fg">{item.title}</span>
                      <span className="truncate text-xs text-muted">{item.ref} · v{item.version} · {formatBytes(item.totalBytes)}</span>
                      <span className="truncate text-xs text-faint">{item.licenseName}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          {results && (page > 1 || results.hasMore) && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className={btnSecondary}>
                Previous page
              </button>
              <span className="text-xs tabular-nums text-muted">Page {page}</span>
              <button type="button" disabled={!results.hasMore || loading} onClick={() => setPage((p) => p + 1)} className={btnSecondary}>
                Next page
              </button>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-line bg-panel p-5 lg:sticky lg:top-20">
          {!selectedRef ? (
            <p className="py-16 text-center text-sm text-muted">
              Select a Kaggle dataset on the left to inspect its version, license, files and space requirements.
            </p>
          ) : loadingDetail ? (
            <p role="status" className="py-16 text-center text-sm text-muted">Loading dataset details and file list…</p>
          ) : detailError && !detail ? (
            <p role="alert" className="text-sm text-danger-soft">{detailError}</p>
          ) : detail ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-words text-base font-semibold">{detail.title}</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    {detail.ref} · Pinned to version <strong className="text-fg">v{detail.version}</strong> · {detail.licenseName}
                  </p>
                </div>
                <a href={detail.url} target="_blank" rel="noreferrer noopener" className="inline-flex shrink-0 items-center gap-1 text-xs text-accent-soft hover:underline">
                  View on Kaggle <ExternalLinkIcon width={12} height={12} />
                </a>
              </div>

              {detail.description && (
                <p className="line-clamp-4 whitespace-pre-wrap break-words text-xs leading-relaxed text-muted">{detail.description}</p>
              )}

              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-md border border-line bg-canvas/60 px-3 py-2">
                  <dt className="text-muted">Reported size</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums">{formatBytes(detail.totalBytes)}</dd>
                </div>
                <div className="rounded-md border border-line bg-canvas/60 px-3 py-2">
                  <dt className="text-muted">Space needed (incl. ZIP)</dt>
                  <dd className={`mt-0.5 text-sm font-semibold tabular-nums ${enoughSpace ? '' : 'text-danger-soft'}`}>
                    {formatBytes(detail.estimatedRequiredBytes)}
                  </dd>
                </div>
                <div className="rounded-md border border-line bg-canvas/60 px-3 py-2">
                  <dt className="text-muted">Workspace free</dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums">{formatBytes(detail.freeBytes)}</dd>
                </div>
              </dl>

              {!detail.hasSupportedImages && detail.fileCount > 0 && (
                <p role="alert" className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
                  No supported images (PNG, JPEG or WebP) were found in this dataset’s file listing.
                </p>
              )}

              {!enoughSpace && (
                <p role="alert" className="text-xs text-danger-soft">
                  Not enough free disk space in the workspace for temporary archive extraction.
                </p>
              )}

              {detail.files.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted">
                    Files ({detail.fileCount} listed · {detail.supportedImageCount} supported images)
                  </p>
                  <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-md border border-line bg-canvas/60 font-mono text-[11px] [scrollbar-width:thin]">
                    {detail.files.slice(0, 50).map((f) => (
                      <li key={f.name} className="flex items-center justify-between gap-2 px-3 py-1.5">
                        <span className="truncate">{f.name}</span>
                        <span className="shrink-0 tabular-nums text-faint">{formatBytes(f.totalBytes)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-col gap-1.5 border-t border-line pt-4">
                <label htmlFor={nameId} className="text-xs font-medium text-muted">Save in project as</label>
                <input
                  id={nameId}
                  type="text"
                  maxLength={80}
                  value={localName}
                  onChange={(e) => setLocalName(e.target.value)}
                  className={inputField}
                />
                <p className="text-xs text-faint">
                  Pinned to v{detail.version}. Downloading a newer version later creates a separate copy so existing labels never change silently.
                </p>
              </div>

              {detailError && <p role="alert" className="text-sm text-danger-soft">{detailError}</p>}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={starting || !enoughSpace || !localName.trim() || (detail.fileCount > 0 && !detail.hasSupportedImages)}
                  onClick={() => void startDownload()}
                  className={btnPrimary}
                >
                  {starting ? 'Starting download…' : `Download to ${project.name}`}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
