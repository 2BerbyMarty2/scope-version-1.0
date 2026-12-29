import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Dialog } from '../ui/Dialog'
import { directoryName } from '@scope/shared/directories'
import { btnDanger, btnSecondary } from '../../styles'
import type { Model, Project } from '@scope/shared/types'
import { ArrangeIcon, ChevronDownIcon, FolderIcon, ModelIcon, TrashIcon } from '../ui/icons'
import { CONNECTION_KINDS, type ConnectionKind, type GraphNodeKind } from './types'

const POPOVER_WIDTH = 260

interface RibbonItem {
  refId: string
  label: string
}

interface RibbonMenuProps {
  kind: GraphNodeKind
  label: string
  emptyText: string
  icon: ReactNode
  items: RibbonItem[]
  onAddNode: (kind: GraphNodeKind, refId: string) => void
}

// One "Add …" button and its dropdown of the project's assigned items. Each row is both
// draggable (dropped onto the canvas at the cursor) and clickable (added at a default position —
// the fallback for anyone who isn't dragging). The popover positioning follows the same
// `popover="auto"` + `beforetoggle` pattern as DirectoryMenu.tsx, but opens upward from the ribbon.
function RibbonMenu({ kind, label, emptyText, icon, items, onAddNode }: RibbonMenuProps) {
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return

    function place(e: Event) {
      const button = buttonRef.current
      if (!button || (e as ToggleEvent).newState !== 'open') return
      const box = button.getBoundingClientRect()
      const screenWidth = document.documentElement.clientWidth
      const width = Math.min(POPOVER_WIDTH, screenWidth - 16)
      menu!.style.width = `${width}px`
      menu!.style.left = `${Math.max(8, Math.min(box.left, screenWidth - width - 8))}px`
      menu!.style.bottom = `${window.innerHeight - box.top + 8}px`
      menu!.style.top = 'auto'
    }
    function toggled(e: Event) {
      setOpen((e as ToggleEvent).newState === 'open')
    }
    menu.addEventListener('beforetoggle', place)
    menu.addEventListener('toggle', toggled)
    return () => {
      menu.removeEventListener('beforetoggle', place)
      menu.removeEventListener('toggle', toggled)
    }
  }, [])

  function choose(refId: string) {
    onAddNode(kind, refId)
    menuRef.current?.hidePopover()
    buttonRef.current?.focus()
  }

  function onDragStart(e: DragEvent, refId: string) {
    e.dataTransfer.setData('application/json', JSON.stringify({ kind, refId }))
    e.dataTransfer.effectAllowed = 'copy'
    // Dragging a chip out means the user is placing it themselves — the popover should get
    // out of the way instead of covering the canvas it's about to be dropped on.
    menuRef.current?.hidePopover()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-muted transition hover:bg-white/10 hover:text-fg active:scale-[0.97] aria-expanded:bg-white/10 aria-expanded:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft"
      >
        {icon}
        {label}
        <ChevronDownIcon width={14} height={14} />
      </button>

      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        role="listbox"
        aria-label={label}
        className="fixed m-0 max-h-72 overflow-y-auto rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl"
      >
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted">{emptyText}</p>
        ) : (
          items.map((item) => (
            <button
              key={item.refId}
              type="button"
              role="option"
              draggable
              onDragStart={(e) => onDragStart(e, item.refId)}
              onClick={() => choose(item.refId)}
              className="flex w-full cursor-grab items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft active:cursor-grabbing"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded bg-field text-muted">
                {kind === 'model' ? <ModelIcon width={14} height={14} /> : <FolderIcon width={14} height={14} />}
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          ))
        )}
      </div>
    </>
  )
}

interface GraphRibbonProps {
  models: Model[]
  directories: Project['directories']
  onAddNode: (kind: GraphNodeKind, refId: string) => void
  hasNodes: boolean
  onArrange: () => void
  onClear: () => void
  currentKind: ConnectionKind
  onSetCurrentKind: (kind: ConnectionKind) => void
}

// The floating "dynamic island" toolbar under the canvas: add a model or directory node (by
// dragging its chip onto the canvas, or clicking it), auto-arrange them, or clear the canvas.
// Connecting nodes is a canvas gesture (drag from a node's handle) rather than a ribbon action —
// the kind picker here just sets what a newly-drawn connection is labeled/colored as.
export function GraphRibbon({
  models,
  directories,
  onAddNode,
  hasNodes,
  onArrange,
  onClear,
  currentKind,
  onSetCurrentKind,
}: GraphRibbonProps) {
  const modelItems = models.map((m) => ({ refId: m.id, label: m.name }))
  const directoryItems = directories.map((d) => ({ refId: d.id, label: directoryName(d.path) }))
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const currentKindInfo = CONNECTION_KINDS.find((k) => k.value === currentKind) ?? CONNECTION_KINDS[0]

  return (
    <>
      <div className="flex flex-wrap items-center justify-center gap-1 rounded-full border border-line bg-panel/85 px-2 py-1.5 shadow-2xl backdrop-blur-md">
        <RibbonMenu
          kind="model"
          label="Add model"
          emptyText="No models assigned to this project yet. Assign some from Overview."
          icon={<ModelIcon width={16} height={16} />}
          items={modelItems}
          onAddNode={onAddNode}
        />
        <RibbonMenu
          kind="directory"
          label="Add directory"
          emptyText="No directories assigned to this project yet. Assign some from Overview."
          icon={<FolderIcon width={16} height={16} />}
          items={directoryItems}
          onAddNode={onAddNode}
        />
        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <label
          title="New connections you draw will use this kind"
          className="flex cursor-pointer items-center gap-1.5 rounded-full pl-2.5 pr-1 text-sm text-muted transition hover:bg-white/10 hover:text-fg"
        >
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: currentKindInfo.color }} />
          <select
            value={currentKind}
            onChange={(e) => onSetCurrentKind(e.target.value as ConnectionKind)}
            aria-label="New connections will be"
            className="cursor-pointer rounded-full bg-transparent py-1.5 pr-1 text-sm text-inherit focus-visible:outline-2 focus-visible:outline-accent-soft"
          >
            {CONNECTION_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
        <button
          type="button"
          disabled={!hasNodes}
          title="Lay models and directories out into two tidy columns"
          onClick={onArrange}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-muted transition hover:bg-white/10 hover:text-fg active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft disabled:pointer-events-none disabled:opacity-40"
        >
          <ArrangeIcon width={16} height={16} />
          Arrange
        </button>
        <button
          type="button"
          disabled={!hasNodes}
          onClick={() => setClearConfirmOpen(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-muted transition hover:bg-danger/15 hover:text-danger-soft active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft disabled:pointer-events-none disabled:opacity-40"
        >
          <TrashIcon width={16} height={16} />
          Clear
        </button>
      </div>

      <Dialog open={clearConfirmOpen} onClose={() => setClearConfirmOpen(false)} title="Clear the canvas?">
        <p className="mt-3 text-sm text-muted">Every node and connection on this graph will be removed. This can’t be undone.</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => setClearConfirmOpen(false)} className={btnSecondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onClear()
              setClearConfirmOpen(false)
            }}
            className={btnDanger}
          >
            Clear
          </button>
        </div>
      </Dialog>
    </>
  )
}
