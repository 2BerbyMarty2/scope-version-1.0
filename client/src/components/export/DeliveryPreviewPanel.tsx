import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { resolvePatternWithIndex } from '@scope/shared/deliveryNaming'
import type { DeliveryContent, DeliveryPreview } from '@scope/shared/deliverySchema'
import { btnSecondary } from '../../styles'
import { ChevronDownIcon, FolderIcon } from '../ui/icons'
import { type DeliveryBranch, deliveryRoot, deliveryTree } from './deliveryTree'
import { count } from './labels'
import { formatDeliveryBytes } from './useDeliverySession'

const PREVIEW_LIMIT = 40

const PROBLEM_REASONS = {
  missing: 'File not found',
  changed: 'Changed since it was labeled',
  unreadable: 'Cannot be read',
  invalid: 'Has an invalid box or class',
} as const

export function DeliveryPreviewPanel({
  projectId,
  editorVisible,
  content,
  folderName,
  zip,
  pattern,
  padding,
  preview,
  previewing,
  hasSources,
  error,
  resultName,
  confirmedAffected,
  skipProblems,
  onRefresh,
  onResolveCollisions,
  onConfirmedAffectedChange,
  onSkipProblemsChange,
}: {
  projectId: string
  editorVisible: boolean
  content: DeliveryContent
  folderName: string
  zip: boolean
  pattern: string
  padding: number
  preview: DeliveryPreview | undefined
  previewing: boolean
  hasSources: boolean
  error: string
  resultName?: string
  confirmedAffected: boolean
  skipProblems: boolean
  onRefresh: () => void
  onResolveCollisions: (nextPattern: string) => void
  onConfirmedAffectedChange: (checked: boolean) => void
  onSkipProblemsChange: (checked: boolean) => void
}) {
  const [view, setView] = useState<'Folder tree' | 'File list'>('Folder tree')
  return (
    <div className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Output preview</h3>
        <button type="button" disabled={!hasSources || previewing} onClick={onRefresh} className={`${btnSecondary} px-2 py-1 text-xs`}>
          Refresh preview
        </button>
      </div>
      <div role="status" className="text-sm text-muted">
        {!hasSources ? (
          <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-line px-4 py-12 text-center">
            <FolderIcon className="size-6 text-faint" />
            Select a source folder to preview the exported files.
          </div>
        ) : previewing ? 'Updating preview…' : !preview ? (
          error ? <span className="text-danger-soft">Preview failed. {error}</span> : 'Preparing preview…'
        ) : (
          <>
            <p className="text-fg">
              {preview.includedCount
                ? `${count(preview.includedCount, 'image')} included · estimated ${formatDeliveryBytes(preview.estimatedBytes)}`
                : content === 'images' ? 'No images found.' : 'No reviewed images found.'}
            </p>
            {content !== 'images' && (
              <p className="mt-1 text-xs">
                {preview.labeledCount} with boxes · {preview.emptyCount} confirmed empty
                {preview.unreviewedCount > 0 && ` · ${preview.unreviewedCount} unreviewed excluded`}
              </p>
            )}
          </>
        )}
      </div>

      {preview?.folderError && <p role="alert" className="text-sm text-danger-soft">{preview.folderError}</p>}
      {preview?.patternError && <p role="alert" className="text-sm text-danger-soft">{preview.patternError}</p>}

      {preview && preview.collisions.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/40 bg-panel p-3 text-sm">
          <p className="text-danger-soft">
            {count(preview.collisions.length, 'filename collision')} detected (duplicate or case-insensitive stems).
          </p>
          <button
            type="button"
            onClick={() => onResolveCollisions(resolvePatternWithIndex(pattern, padding))}
            className={`${btnSecondary} px-2.5 py-1 text-xs`}
          >
            Resolve with numbering
          </button>
        </div>
      )}

      {preview && content !== 'images' && preview.affectedImages.length > 0 && (
        <div className="space-y-2 rounded-md border border-warn/40 bg-panel p-3 text-sm">
          <p className="font-medium text-warn">
            Preprocessing modifies boxes on {count(preview.affectedImages.length, 'image')} ({preview.cutBoxes} clipped, {preview.droppedBoxes} dropped).
          </p>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-muted">
            {preview.affectedImages.map((img) => (
              <li key={`${img.directory}/${img.name}`}>
                {editorVisible ? (
                  <Link
                    to={`/project/${projectId}/annotation?${new URLSearchParams({ directory: img.directory, image: img.name, panel: 'preprocess' })}`}
                    className="text-fg underline"
                  >
                    {img.sourceFolder}/{img.name}
                  </Link>
                ) : `${img.sourceFolder}/${img.name}`}
                : {img.cutBoxes} clipped, {img.droppedBoxes} dropped
              </li>
            ))}
          </ul>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
            <input
              type="checkbox"
              checked={confirmedAffected}
              onChange={(e) => onConfirmedAffectedChange(e.target.checked)}
              className="size-3.5 accent-accent"
            />
            I have reviewed the affected images and want to export these transformed labels.
          </label>
        </div>
      )}

      {preview && preview.problemCount > 0 && (
        <div className="space-y-2 rounded-md border border-warn/40 bg-panel p-3 text-xs text-muted">
          <p className="font-medium text-warn">{count(preview.problemCount, 'image')} with a problem.</p>
          <ul className="max-h-28 overflow-y-auto">
            {preview.problems.map((p) => (
              <li key={`${p.directory}/${p.name}`}>
                {p.sourceFolder}/{p.name}: {PROBLEM_REASONS[p.reason]}
              </li>
            ))}
          </ul>
          <label className="flex cursor-pointer items-center gap-2 text-fg">
            <input type="checkbox" checked={skipProblems} onChange={(e) => onSkipProblemsChange(e.target.checked)} className="size-3.5 accent-accent" />
            Skip images with problems
          </label>
        </div>
      )}

      {preview && preview.items.length > 0 && (
        <>
          <div role="group" aria-label="Preview format" className="flex w-fit gap-1 rounded-md border border-line bg-field p-1">
            {(['Folder tree', 'File list'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={mode === view}
                onClick={() => setView(mode)}
                className="rounded px-3 py-1 text-xs text-muted hover:text-fg aria-pressed:bg-line aria-pressed:text-fg"
              >
                {mode}
              </button>
            ))}
          </div>
          <div className="rounded-md border border-line bg-field">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2 font-mono text-xs">
              <FolderIcon className="size-4 shrink-0 text-accent-soft" />
              {resultName || deliveryRoot(folderName, zip)}/
            </div>
            <div key={view} role="region" aria-label={view} tabIndex={0} className="max-h-[55vh] overflow-y-auto">
              {view === 'Folder tree'
                ? <FolderTree preview={preview} content={content} />
                : <FileList preview={preview} content={content} />}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function FolderTree({ preview, content }: { preview: DeliveryPreview; content: DeliveryContent }) {
  const tree = useMemo(() => deliveryTree(preview.items, content), [preview.items, content])
  return <div className="p-2"><BranchContents branch={tree} depth={0} /></div>
}

function BranchContents({ branch, depth }: { branch: DeliveryBranch; depth: number }) {
  const [limit, setLimit] = useState(PREVIEW_LIMIT)
  const folders = useMemo(() => Array.from(branch.folders), [branch])
  const total = folders.length + branch.files.length
  return (
    <ul className="font-mono text-xs">
      {folders.slice(0, limit).map(([name, child]) => (
        <FolderRow key={name} name={name} branch={child} depth={depth} />
      ))}
      {branch.files.slice(0, Math.max(0, limit - folders.length)).map((file, index) => (
        <li key={`${index}:${file.name}`} className="px-2 py-1 text-muted">
          {file.name}
          {file.error && <p className="font-sans text-danger-soft">{file.error}</p>}
        </li>
      ))}
      {total > limit && (
        <li><ShowMore limit={limit} total={total} setLimit={setLimit} /></li>
      )}
    </ul>
  )
}

function FolderRow({ name, branch, depth }: { name: string; branch: DeliveryBranch; depth: number }) {
  const [open, setOpen] = useState(depth === 0 && branch.fileCount <= PREVIEW_LIMIT)
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 rounded px-1 py-1.5 text-left hover:bg-line"
      >
        <ChevronDownIcon className={`size-3 shrink-0 text-muted ${open ? '' : '-rotate-90'}`} />
        <FolderIcon className="size-4 shrink-0 text-accent-soft" />
        {name}/
        <span className="ml-auto shrink-0 font-sans text-faint">{count(branch.fileCount, 'file')}</span>
        {branch.errorCount > 0 && <span className="font-sans text-danger-soft">{count(branch.errorCount, 'error')}</span>}
      </button>
      {open && (
        <div className="ml-2 border-l border-line pl-3">
          <BranchContents branch={branch} depth={depth + 1} />
        </div>
      )}
    </li>
  )
}

function ShowMore({ limit, total, setLimit }: { limit: number; total: number; setLimit: (limit: number) => void }) {
  return (
    <button type="button" onClick={() => setLimit(limit + PREVIEW_LIMIT)} className="px-3 py-2 font-sans text-xs text-accent-soft hover:underline">
      Show more ({limit} of {total})
    </button>
  )
}

function FileList({ preview, content }: { preview: DeliveryPreview; content: DeliveryContent }) {
  const [limit, setLimit] = useState(PREVIEW_LIMIT)
  return (
    <>
      <table className="w-full table-fixed text-left text-xs">
        <thead className="sticky top-0 border-b border-line bg-panel text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Source</th>
            <th className="px-3 py-2 font-medium">Output path</th>
            <th className="px-3 py-2 font-medium">Details</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {preview.items.slice(0, limit).map((item) => (
            <tr key={`${item.directory}:${item.sourceName}`} className={item.error ? 'bg-danger/10' : undefined}>
              <td className="px-3 py-1.5 font-mono text-muted">
                {item.sourceFolder}/{item.sourceName}
              </td>
              <td className="px-3 py-1.5 font-mono text-fg">
                {item.outImagePath && <div>{item.outImagePath}</div>}
                {item.outLabelPath && <div className="text-muted">{item.outLabelPath}</div>}
                {item.error && <div className="font-sans text-danger-soft">{item.error}</div>}
              </td>
              <td className="px-3 py-1.5 text-muted">
                {item.outWidth}×{item.outHeight}
                {content !== 'images' && ` · ${item.boxCount === 0 ? 'empty' : count(item.boxCount, 'box', 'boxes')}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {preview.items.length > limit && <ShowMore limit={limit} total={preview.items.length} setLimit={setLimit} />}
    </>
  )
}
