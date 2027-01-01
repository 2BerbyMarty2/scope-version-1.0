import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type {
  DeleteDatasetFilesReply,
  ManagedDataset,
  ManagedDatasetFile,
} from '@scope/shared/managedDataSchema'
import { editorTabLabel, isTabVisible } from '@scope/shared/workflowSchema'
import { BatchRenameDialog } from '../../components/data/BatchRenameDialog'
import {
  extractSubfolders,
  fileBasename,
  fileSubfolder,
  filterDatasetFiles,
  selectExtraDuplicates,
  sortDatasetFiles,
  type FileSortKey,
  type FileStatusFilter,
} from '../../components/data/organizerUtils'
import { TransferFilesDialog } from '../../components/data/TransferFilesDialog'
import { formatBytes } from '../../components/data/useProjectDataTab'
import { Dialog } from '../../components/ui/Dialog'
import { Dropdown } from '../../components/ui/Dropdown'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  FolderIcon,
  ImageIcon,
  PencilIcon,
  SearchIcon,
  TrashIcon,
} from '../../components/ui/icons'
import { usePageTitle } from '../../hooks/usePageTitle'
import { projectRequest, useProjectsStore } from '../../store/projects'
import { btnDanger, btnPrimary, btnSecondary, inputField } from '../../styles'
import { useProject } from './useProject'

function thumbUrl(projectId: string, datasetId: string, fileId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(datasetId)}/files/${encodeURIComponent(fileId)}/thumb`
}

export function DatasetOrganizerPage() {
  const project = useProject()
  const { datasetId = '' } = useParams()
  const loadProjects = useProjectsStore((s) => s.load)

  const [datasets, setDatasets] = useState<ManagedDataset[]>([])
  const [files, setFiles] = useState<ManagedDatasetFile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ text: string; linkTo?: string; linkLabel?: string } | null>(null)

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<FileStatusFilter>('all')
  const [subfolderFilter, setSubfolderFilter] = useState('')
  const [sortKey, setSortKey] = useState<FileSortKey>('name')

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const lastClickedId = useRef<string | null>(null)

  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [renamingBusy, setRenamingBusy] = useState(false)

  const [batchRenameOpen, setBatchRenameOpen] = useState(false)
  const [transferMode, setTransferMode] = useState<'move' | 'copy' | null>(null)
  const [confirmTrashOpen, setConfirmTrashOpen] = useState(false)
  const [trashing, setTrashing] = useState(false)

  const dataset = useMemo(() => datasets.find((d) => d.id === datasetId), [datasets, datasetId])
  const otherDatasets = useMemo(() => datasets.filter((d) => d.id !== datasetId), [datasets, datasetId])

  usePageTitle(dataset ? `${dataset.name} · Organize · ${project.name}` : `Organize · ${project.name}`)

  const refresh = useCallback(async () => {
    setError('')
    try {
      const [allDs, fileList] = await Promise.all([
        projectRequest<ManagedDataset[]>(`/${encodeURIComponent(project.id)}/datasets`),
        projectRequest<ManagedDatasetFile[]>(
          `/${encodeURIComponent(project.id)}/datasets/${encodeURIComponent(datasetId)}/files`,
        ),
      ])
      setDatasets(allDs)
      setFiles(fileList)
      const validIds = new Set(fileList.map((f) => f.id))
      setSelectedIds((prev) => {
        const next = new Set([...prev].filter((id) => validIds.has(id)))
        return next.size === prev.size ? prev : next
      })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load dataset files.')
    } finally {
      setLoading(false)
    }
  }, [project.id, datasetId])

  useEffect(() => {
    setLoading(true)
    setSelectedIds(new Set())
    setNotice(null)
    void refresh()
  }, [refresh])

  const subfolders = useMemo(() => extractSubfolders(files), [files])
  const extraDuplicates = useMemo(() => selectExtraDuplicates(files), [files])

  const counts = useMemo(() => {
    let unreviewed = 0
    let reviewed = 0
    let empty = 0
    let duplicates = 0
    let other = 0
    for (const f of files) {
      if (f.kind === 'other') other++
      else {
        if (f.reviewed) reviewed++
        else unreviewed++
        if (f.boxCount === 0) empty++
      }
      if (f.duplicateGroupSize > 1) duplicates++
    }
    return { all: files.length, unreviewed, reviewed, empty, duplicates, other }
  }, [files])

  const visibleFiles = useMemo(() => {
    const filtered = filterDatasetFiles(files, { query, status: statusFilter, subfolder: subfolderFilter })
    return sortDatasetFiles(filtered, sortKey)
  }, [files, query, statusFilter, subfolderFilter, sortKey])

  const selectedFiles = useMemo(
    () => visibleFiles.filter((f) => selectedIds.has(f.id)).concat(
      files.filter((f) => selectedIds.has(f.id) && !visibleFiles.some((v) => v.id === f.id)),
    ),
    [files, visibleFiles, selectedIds],
  )

  const selectedReviewedCount = useMemo(
    () => selectedFiles.filter((f) => f.reviewed).length,
    [selectedFiles],
  )
  const selectedBoxCount = useMemo(
    () => selectedFiles.reduce((sum, f) => sum + f.boxCount, 0),
    [selectedFiles],
  )

  function toggleSelect(fileId: string, shiftKey: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (shiftKey && lastClickedId.current) {
        const startIdx = visibleFiles.findIndex((f) => f.id === lastClickedId.current)
        const endIdx = visibleFiles.findIndex((f) => f.id === fileId)
        if (startIdx >= 0 && endIdx >= 0) {
          const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx]
          for (let i = lo; i <= hi; i++) next.add(visibleFiles[i].id)
          return next
        }
      }
      if (next.has(fileId)) next.delete(fileId)
      else next.add(fileId)
      return next
    })
    lastClickedId.current = fileId
  }

  function selectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const f of visibleFiles) next.add(f.id)
      return next
    })
  }

  async function saveInlineRename(file: ManagedDatasetFile) {
    if (renamingBusy || !draftName.trim()) return
    setRenamingBusy(true)
    setError('')
    try {
      const updated = await projectRequest<ManagedDatasetFile>(
        `/${encodeURIComponent(project.id)}/datasets/${encodeURIComponent(datasetId)}/files/${encodeURIComponent(file.id)}`,
        'PATCH',
        { newName: draftName.trim() },
      )
      setFiles((list) => list.map((f) => (f.id === file.id ? updated : f)))
      setRenamingId(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not rename file.')
    } finally {
      setRenamingBusy(false)
    }
  }

  async function confirmTrashSelected() {
    if (trashing || selectedIds.size === 0) return
    setTrashing(true)
    setError('')
    try {
      const reply = await projectRequest<DeleteDatasetFilesReply>(
        `/${encodeURIComponent(project.id)}/datasets/${encodeURIComponent(datasetId)}/files/delete`,
        'POST',
        { fileIds: [...selectedIds] },
      )
      setConfirmTrashOpen(false)
      setSelectedIds(new Set())
      setNotice({ text: `Moved ${reply.deleted} ${reply.deleted === 1 ? 'file' : 'files'} to Trash.` })
      await refresh()
      void loadProjects()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not remove selected files.')
    } finally {
      setTrashing(false)
    }
  }

  const editorVisible = isTabVisible(project, 'editor')
  const editorName = editorTabLabel(project.workflow)

  const filterChips: { value: FileStatusFilter; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: counts.all },
    { value: 'unreviewed', label: 'Unreviewed', count: counts.unreviewed },
    { value: 'reviewed', label: 'Reviewed', count: counts.reviewed },
    { value: 'empty', label: 'No boxes', count: counts.empty },
    ...(counts.duplicates > 0 ? [{ value: 'duplicates' as const, label: 'Duplicates', count: counts.duplicates }] : []),
    ...(counts.other > 0 ? [{ value: 'other' as const, label: 'Other files', count: counts.other }] : []),
  ]

  return (
    <div className="flex flex-col gap-6 pb-20">
      {/* Breadcrumb & Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div className="min-w-0 space-y-1.5">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted">
            <Link to={`/project/${project.id}#project-data`} className="inline-flex items-center gap-1 hover:text-fg">
              <ArrowLeftIcon width={13} height={13} />
              Data
            </Link>
            <span aria-hidden="true" className="text-faint">/</span>
            <span className="truncate text-fg">{dataset?.name ?? 'Organize'}</span>
          </nav>
          <h1 className="truncate text-xl font-semibold tracking-tight">
            {dataset?.name ?? 'Dataset organizer'}
          </h1>
          {dataset && (
            <p className="text-xs tabular-nums text-muted">
              {dataset.imageCount.toLocaleString()} {dataset.imageCount === 1 ? 'image' : 'images'}
              {dataset.otherFileCount > 0 ? ` · ${dataset.otherFileCount.toLocaleString()} other` : ''}
              {' · '}{dataset.reviewedCount.toLocaleString()} reviewed
              {' · '}{dataset.boxCount.toLocaleString()} {dataset.boxCount === 1 ? 'box' : 'boxes'}
              {' · '}{formatBytes(dataset.totalBytes)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {editorVisible && dataset && (
            <Link
              to={`/project/${project.id}/annotation?dataset=${encodeURIComponent(dataset.id)}`}
              className={btnPrimary}
            >
              Open in {editorName}
              <ArrowRightIcon width={14} height={14} />
            </Link>
          )}
        </div>
      </div>

      {error && <p role="alert" className="rounded-md border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-sm text-danger-soft">{error}</p>}

      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-accent/40 bg-accent/10 px-3.5 py-2.5 text-xs text-fg">
          <span>{notice.text}</span>
          <div className="flex items-center gap-3">
            {notice.linkTo && notice.linkLabel && (
              <Link to={notice.linkTo} className="font-medium text-accent-soft hover:underline">
                {notice.linkLabel}
              </Link>
            )}
            <button type="button" onClick={() => setNotice(null)} className="text-muted hover:text-fg">Dismiss</button>
          </div>
        </div>
      )}

      {extraDuplicates.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/40 bg-panel px-4 py-3 text-xs">
          <p className="text-muted">
            <strong className="font-medium text-warn">{extraDuplicates.length}</strong> extra duplicate {extraDuplicates.length === 1 ? 'copy' : 'copies'} found inside this dataset.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter('duplicates')}
              className={`${btnSecondary} px-2.5 py-1 text-xs`}
            >
              Show duplicates
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('duplicates')
                setSelectedIds(new Set(extraDuplicates))
              }}
              className={`${btnSecondary} px-2.5 py-1 text-xs text-warn hover:text-fg`}
            >
              Select extra copies ({extraDuplicates.length})
            </button>
          </div>
        </div>
      )}

      {/* Search, Filters & View controls */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <SearchIcon width={15} height={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search filenames or subfolders…"
              aria-label="Search dataset files"
              className={`${inputField} w-full pl-8`}
            />
          </div>

          {subfolders.length > 0 && (
            <Dropdown
              label="Filter by subfolder"
              value={subfolderFilter}
              onChange={setSubfolderFilter}
              options={[
                { value: '', label: 'All folders' },
                { value: '__root__', label: 'Root folder only' },
                ...subfolders.map((sub) => ({ value: sub, label: sub })),
              ]}
            />
          )}

          <Dropdown
            label="Sort files"
            value={sortKey}
            onChange={(v) => setSortKey(v as FileSortKey)}
            options={[
              { value: 'name', label: 'Sort: Name' },
              { value: 'boxes', label: 'Sort: Most boxes' },
              { value: 'size', label: 'Sort: Largest' },
            ]}
          />

          <div className="inline-flex rounded-md border border-line bg-field p-0.5 text-xs">
            <button
              type="button"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              className={`cursor-pointer rounded px-2.5 py-1 font-medium transition-colors ${
                viewMode === 'grid' ? 'bg-panel text-fg shadow-xs' : 'text-muted hover:text-fg'
              }`}
            >
              Grid
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`cursor-pointer rounded px-2.5 py-1 font-medium transition-colors ${
                viewMode === 'list' ? 'bg-panel text-fg shadow-xs' : 'text-muted hover:text-fg'
              }`}
            >
              List
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
            {filterChips.map((chip) => {
              const active = statusFilter === chip.value
              return (
                <button
                  key={chip.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(chip.value)}
                  className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-accent bg-accent/15 text-accent-soft'
                      : 'border-line bg-field text-muted hover:border-line-hover hover:text-fg'
                  }`}
                >
                  {chip.label} <span className="ml-0.5 tabular-nums opacity-75">{chip.count}</span>
                </button>
              )
            })}
          </div>

          {visibleFiles.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const allSelected = visibleFiles.every((f) => selectedIds.has(f.id))
                if (allSelected) setSelectedIds(new Set())
                else selectAllVisible()
              }}
              className="cursor-pointer text-xs text-muted hover:text-fg"
            >
              {visibleFiles.every((f) => selectedIds.has(f.id)) ? 'Clear selection' : `Select all (${visibleFiles.length})`}
            </button>
          )}
        </div>
      </div>

      {/* File Grid / List */}
      {loading ? (
        <p className="py-10 text-center text-sm text-muted">Loading dataset files…</p>
      ) : visibleFiles.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line px-6 py-12 text-center">
          <p className="text-sm font-medium">No matching files</p>
          <p className="mt-1 text-xs text-muted">
            {files.length === 0
              ? 'This dataset currently has no files.'
              : 'Try clearing your search or choosing a different status filter.'}
          </p>
          {(query || statusFilter !== 'all' || subfolderFilter) && (
            <button
              type="button"
              onClick={() => { setQuery(''); setStatusFilter('all'); setSubfolderFilter('') }}
              className={`${btnSecondary} mt-3`}
            >
              Reset filters
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {visibleFiles.map((file) => {
            const selected = selectedIds.has(file.id)
            const sub = fileSubfolder(file.relPath)
            const base = fileBasename(file.relPath)
            return (
              <li
                key={file.id}
                className={`group relative flex flex-col overflow-hidden rounded-lg border transition-colors ${
                  selected
                    ? 'border-accent bg-accent/10'
                    : 'border-line bg-panel hover:border-line-hover'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={(e) => toggleSelect(file.id, e.shiftKey)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault()
                      toggleSelect(file.id, e.shiftKey)
                    }
                  }}
                  className="relative aspect-[4/3] w-full cursor-pointer overflow-hidden bg-field focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                >
                  {file.kind === 'image' ? (
                    <img
                      src={thumbUrl(project.id, datasetId, file.id)}
                      alt={base}
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="grid size-full place-items-center text-faint">
                      <FolderIcon width={24} height={24} />
                    </div>
                  )}

                  {/* Selection checkbox */}
                  <span
                    aria-hidden="true"
                    className={`absolute top-2 left-2 grid size-5 place-items-center rounded border transition-colors ${
                      selected
                        ? 'border-accent bg-accent text-white'
                        : 'border-white/30 bg-black/50 text-transparent group-hover:border-white/60'
                    }`}
                  >
                    <CheckIcon width={12} height={12} />
                  </span>

                  {/* Status / duplicate pills */}
                  <div className="absolute top-2 right-2 flex items-center gap-1">
                    {file.duplicateGroupSize > 1 && (
                      <span className="rounded bg-warn/90 px-1.5 py-0.5 text-[10px] font-semibold text-black">
                        Dup ×{file.duplicateGroupSize}
                      </span>
                    )}
                    {file.kind === 'image' && file.reviewed && (
                      <span className="rounded bg-accent/90 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums">
                        {file.boxCount} {file.boxCount === 1 ? 'box' : 'boxes'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-xs text-fg" title={file.relPath}>{base}</p>
                    <p className="truncate text-[11px] text-faint">
                      {sub ? `${sub} · ` : ''}{formatBytes(file.size)}
                    </p>
                  </div>
                  {editorVisible && file.kind === 'image' && (
                    <Link
                      to={`/project/${project.id}/annotation?dataset=${encodeURIComponent(datasetId)}&image=${encodeURIComponent(file.relPath)}`}
                      title="Open in Editor"
                      className="shrink-0 rounded px-1.5 py-1 text-[11px] font-medium text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-field hover:text-accent-soft focus-visible:opacity-100"
                    >
                      Open
                    </Link>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
          {visibleFiles.map((file) => {
            const selected = selectedIds.has(file.id)
            const isEditing = renamingId === file.id
            const sub = fileSubfolder(file.relPath)
            const base = fileBasename(file.relPath)
            return (
              <li
                key={file.id}
                className={`flex flex-wrap items-center gap-3 px-3 py-2 text-xs transition-colors ${
                  selected ? 'bg-accent/10' : 'hover:bg-white/[0.02]'
                }`}
              >
                <input
                  type="checkbox"
                  aria-label={`Select ${file.relPath}`}
                  checked={selected}
                  onChange={(e) => toggleSelect(file.id, (e.nativeEvent as MouseEvent).shiftKey)}
                  className="size-3.5 cursor-pointer accent-accent"
                />
                <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded border border-line bg-field">
                  {file.kind === 'image' ? (
                    <img
                      src={thumbUrl(project.id, datasetId, file.id)}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  ) : (
                    <ImageIcon width={14} height={14} className="text-faint" />
                  )}
                </div>

                {isEditing ? (
                  <form
                    onSubmit={(e) => { e.preventDefault(); void saveInlineRename(file) }}
                    className="flex min-w-0 flex-1 items-center gap-1.5"
                  >
                    {sub && <span className="shrink-0 font-mono text-faint">{sub}/</span>}
                    <input
                      type="text"
                      aria-label="New filename"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className={`${inputField} min-w-0 flex-1 py-1 font-mono text-xs`}
                    />
                    <button type="submit" disabled={renamingBusy} className={`${btnPrimary} px-2.5 py-1 text-xs`}>Save</button>
                    <button type="button" onClick={() => setRenamingId(null)} className={`${btnSecondary} px-2.5 py-1 text-xs`}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-fg" title={file.relPath}>{file.relPath}</p>
                      <p className="text-[11px] tabular-nums text-faint">{formatBytes(file.size)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {file.duplicateGroupSize > 1 && (
                        <span className="rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[11px] text-warn">
                          Duplicate ×{file.duplicateGroupSize}
                        </span>
                      )}
                      {file.kind === 'image' ? (
                        file.reviewed ? (
                          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent-soft tabular-nums">
                            Reviewed · {file.boxCount} {file.boxCount === 1 ? 'box' : 'boxes'}
                          </span>
                        ) : (
                          <span className="rounded-full border border-line bg-field px-2 py-0.5 text-[11px] text-muted">
                            Unreviewed
                          </span>
                        )
                      ) : (
                        <span className="rounded-full border border-line bg-field px-2 py-0.5 text-[11px] text-faint">
                          Other
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Rename ${file.relPath}`}
                        title="Rename file"
                        onClick={() => { setRenamingId(file.id); setDraftName(base); setError('') }}
                        className={`${btnSecondary} px-2 py-1 text-xs`}
                      >
                        <PencilIcon width={12} height={12} />
                      </button>
                    </div>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {/* Sticky Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div
          role="region"
          aria-label="Selected file actions"
          className="fixed inset-x-0 bottom-4 z-30 mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-lg border border-line-hover bg-canvas/95 px-4 py-3 shadow-2xl backdrop-blur"
        >
          <div className="flex items-center gap-3 text-xs">
            <span className="font-semibold text-fg tabular-nums">
              {selectedIds.size} {selectedIds.size === 1 ? 'file' : 'files'} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="cursor-pointer text-muted hover:text-fg"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setTransferMode('move')} className={btnSecondary}>
              Move to dataset…
            </button>
            <button type="button" onClick={() => setTransferMode('copy')} className={btnSecondary}>
              Copy to dataset…
            </button>
            <button type="button" onClick={() => setBatchRenameOpen(true)} className={btnSecondary}>
              Subfolder / Rename…
            </button>
            <button
              type="button"
              onClick={() => setConfirmTrashOpen(true)}
              className={`${btnDanger} gap-1.5`}
            >
              <TrashIcon width={14} height={14} />
              Move to Trash
            </button>
          </div>
        </div>
      )}

      {/* Dialogs */}
      {dataset && (
        <TransferFilesDialog
          projectId={project.id}
          sourceDataset={dataset}
          otherDatasets={otherDatasets}
          fileIds={[...selectedIds]}
          mode={transferMode ?? 'move'}
          open={transferMode !== null}
          onClose={() => setTransferMode(null)}
          onCompleted={(reply) => {
            const verb = transferMode === 'move' ? 'Moved' : 'Copied'
            const dupNote = reply.skippedDuplicates > 0 ? ` (${reply.skippedDuplicates} duplicates skipped)` : ''
            setSelectedIds(new Set())
            setNotice({
              text: `${verb} ${reply.transferred} ${reply.transferred === 1 ? 'file' : 'files'} to “${reply.targetDataset.name}”${dupNote}.`,
              linkTo: `/project/${project.id}/data/${encodeURIComponent(reply.targetDataset.id)}`,
              linkLabel: `Open ${reply.targetDataset.name}`,
            })
            void refresh()
            void loadProjects()
          }}
        />
      )}

      <BatchRenameDialog
        projectId={project.id}
        datasetId={datasetId}
        selectedFiles={selectedFiles}
        existingSubfolders={subfolders}
        open={batchRenameOpen}
        onClose={() => setBatchRenameOpen(false)}
        onCompleted={(reply) => {
          setFiles(reply.files)
          setSelectedIds(new Set())
          setNotice({ text: `Reorganized ${reply.renamed} ${reply.renamed === 1 ? 'file' : 'files'}. Saved annotations were kept intact.` })
        }}
      />

      <Dialog open={confirmTrashOpen} onClose={() => setConfirmTrashOpen(false)} title="Move selected files to Trash?">
        <div className="mt-3 space-y-4 text-sm text-muted">
          <p>
            Move <strong className="text-fg">{selectedIds.size}</strong> selected {selectedIds.size === 1 ? 'file' : 'files'} to the OS Trash?
            {selectedReviewedCount > 0 && (
              <> This will also clear <strong className="text-fg">{selectedReviewedCount}</strong> saved image {selectedReviewedCount === 1 ? 'review' : 'reviews'} ({selectedBoxCount} {selectedBoxCount === 1 ? 'box' : 'boxes'}).</>
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmTrashOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="button" disabled={trashing} onClick={() => void confirmTrashSelected()} className={btnDanger}>
              {trashing ? 'Moving…' : 'Move to Trash'}
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  )
}
