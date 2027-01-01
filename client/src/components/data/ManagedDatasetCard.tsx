import { useEffect, useId, useRef } from 'react'
import { Link } from 'react-router-dom'
import type { ManagedDataset } from '@scope/shared/managedDataSchema'
import { btnSecondary } from '../../styles'
import {
  ArrowRightIcon,
  CheckIcon,
  ExternalLinkIcon,
  FolderIcon,
  ImageIcon,
  MoreIcon,
  PencilIcon,
  TrashIcon,
} from '../ui/icons'
import { formatBytes } from './useProjectDataTab'

const MENU_WIDTH = 216

const menuItem =
  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-fg transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft'

function SourceBadge({ ds }: { ds: ManagedDataset }) {
  if (ds.sourceKind === 'derived') {
    return (
      <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-accent-soft">
        Processed · {ds.recipeName ?? 'Recipe'} v{ds.recipeRevision ?? 1}
      </span>
    )
  }
  if (ds.sourceKind === 'kaggle') {
    return (
      <span className="rounded-full border border-line bg-field px-2 py-0.5 text-[11px] text-muted">
        Kaggle · {ds.sourceRef}{ds.sourceVersion ? ` · v${ds.sourceVersion}` : ''}
      </span>
    )
  }
  return (
    <span className="rounded-full border border-line bg-field px-2 py-0.5 text-[11px] text-muted">
      Local copy
    </span>
  )
}

export function ManagedDatasetCard({
  projectId,
  dataset: ds,
  duplicateTarget,
  editorVisible,
  editorName,
  hasRecipes,
  canMerge,
  onDerive,
  onImportYolo,
  onMerge,
  onRename,
  onRemove,
}: {
  projectId: string
  dataset: ManagedDataset
  duplicateTarget?: ManagedDataset
  editorVisible: boolean
  editorName: string
  hasRecipes: boolean
  canMerge?: boolean
  onDerive: () => void
  onImportYolo: () => void
  onMerge?: () => void
  onRename: () => void
  onRemove: () => void
}) {
  const menuId = useId()
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    function place(event: Event) {
      const button = menuBtnRef.current
      if (!button || (event as ToggleEvent).newState !== 'open') return
      const box = button.getBoundingClientRect()
      const left = Math.min(window.innerWidth - MENU_WIDTH - 8, Math.max(8, box.right - MENU_WIDTH))
      menu!.style.left = `${left}px`
      menu!.style.top = `${box.bottom + 6}px`
    }
    menu.addEventListener('beforetoggle', place)
    return () => menu.removeEventListener('beforetoggle', place)
  }, [])

  const pct = ds.imageCount > 0 ? Math.min(100, Math.round((ds.reviewedCount / ds.imageCount) * 100)) : 0
  const allReviewed = ds.imageCount > 0 && ds.reviewedCount >= ds.imageCount

  function runMenuAction(fn: () => void) {
    menuRef.current?.hidePopover()
    fn()
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-4 transition-colors hover:border-line-hover">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-md border border-line bg-field text-muted">
            <ImageIcon width={16} height={16} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-fg">{ds.name}</h3>
              <SourceBadge ds={ds} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
              <span className="tabular-nums">
                {ds.imageCount.toLocaleString()} {ds.imageCount === 1 ? 'image' : 'images'}
              </span>
              {ds.otherFileCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-faint">·</span>
                  <span className="tabular-nums">
                    {ds.otherFileCount.toLocaleString()} {ds.otherFileCount === 1 ? 'other file' : 'other files'}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-faint">·</span>
              <span className="tabular-nums">{formatBytes(ds.totalBytes)}</span>
              <span aria-hidden="true" className="text-faint">·</span>
              <span>Added {new Date(ds.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>
              {ds.license && (
                <>
                  <span aria-hidden="true" className="text-faint">·</span>
                  <span className="text-faint">{ds.license}</span>
                </>
              )}
              {ds.sourceUrl && (
                <>
                  <span aria-hidden="true" className="text-faint">·</span>
                  <a
                    href={ds.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-0.5 text-accent-soft hover:underline"
                  >
                    Source <ExternalLinkIcon width={11} height={11} />
                  </a>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {editorVisible && (
            <Link
              to={`/project/${projectId}/annotation?dataset=${encodeURIComponent(ds.id)}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-accent/40 bg-accent/15 px-3 py-1.5 text-sm font-medium text-accent-soft transition-colors hover:border-accent hover:bg-accent hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-soft"
            >
              Open in {editorName}
              <ArrowRightIcon width={14} height={14} />
            </Link>
          )}
          <Link
            to={`/project/${projectId}/data/${encodeURIComponent(ds.id)}`}
            className={btnSecondary}
          >
            <FolderIcon width={14} height={14} className="text-muted" />
            Organize
          </Link>
          <button
            ref={menuBtnRef}
            type="button"
            popoverTarget={menuId}
            aria-label={`More actions for ${ds.name}`}
            title="More actions"
            className={`${btnSecondary} px-2 text-muted hover:text-fg`}
          >
            <MoreIcon />
          </button>
          <div
            ref={menuRef}
            id={menuId}
            popover="auto"
            style={{ width: MENU_WIDTH }}
            className="fixed m-0 rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl"
          >
            {hasRecipes && (
              <button type="button" className={menuItem} onClick={() => runMenuAction(onDerive)}>
                Create processed set…
              </button>
            )}
            {ds.labelFileCount > 0 && (
              <button type="button" className={menuItem} onClick={() => runMenuAction(onImportYolo)}>
                Import YOLO labels…
              </button>
            )}
            {canMerge && onMerge && (
              <button type="button" className={menuItem} onClick={() => runMenuAction(onMerge)}>
                Merge datasets…
              </button>
            )}
            <button type="button" className={menuItem} onClick={() => runMenuAction(onRename)}>
              <PencilIcon width={13} height={13} className="text-muted" />
              Rename dataset
            </button>
            <div className="my-1 border-t border-line" />
            <button
              type="button"
              className={`${menuItem} text-danger-soft hover:bg-danger/10`}
              onClick={() => runMenuAction(onRemove)}
            >
              <TrashIcon width={13} height={13} />
              Move to Trash
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 text-xs text-muted">
        <div
          role="progressbar"
          aria-label={`Review progress for ${ds.name}`}
          aria-valuenow={ds.reviewedCount}
          aria-valuemin={0}
          aria-valuemax={Math.max(1, ds.imageCount)}
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-field"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 tabular-nums">
          {allReviewed ? (
            <span className="inline-flex items-center gap-1 font-medium text-accent-soft">
              <CheckIcon width={13} height={13} />
              All {ds.imageCount.toLocaleString()} reviewed
            </span>
          ) : (
            <span>
              <strong className="font-medium text-fg">{ds.reviewedCount.toLocaleString()}</strong> / {ds.imageCount.toLocaleString()} reviewed ({pct}%)
            </span>
          )}
          <span aria-hidden="true" className="text-faint">·</span>
          <span>{ds.boxCount.toLocaleString()} {ds.boxCount === 1 ? 'box' : 'boxes'}</span>
        </span>
      </div>

      {duplicateTarget && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn/40 bg-field px-3 py-2 text-xs text-warn">
          <span>Identical file contents already exist in <strong>{duplicateTarget.name}</strong>.</span>
          {editorVisible && (
            <Link to={`/project/${projectId}/annotation?dataset=${encodeURIComponent(duplicateTarget.id)}`} className="font-medium text-fg underline">
              Open existing copy
            </Link>
          )}
        </div>
      )}
    </li>
  )
}
