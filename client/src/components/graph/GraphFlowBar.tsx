import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Dialog } from '../ui/Dialog'
import { btnDanger, btnSecondary } from '../../styles'
import { CheckIcon, ChevronDownIcon, CopyIcon, PencilIcon, PlusIcon, TrashIcon } from '../ui/icons'
import { MAX_FLOWS, MAX_NAME } from './persist'
import type { GraphFlow } from './types'

const POPOVER_WIDTH = 260

interface GraphFlowBarProps {
  flows: GraphFlow[]
  activeFlowId: string
  onSwitch: (id: string) => void
  onCreate: () => void
  onRename: (id: string, name: string) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
}

// A floating pill at the top-left of the canvas for switching between a project's saved flows —
// separate diagrams for the same project, e.g. "Training pipeline" vs "Inference sources". Kept
// as its own control rather than folded into the bottom ribbon, since it picks *which* canvas
// you're looking at rather than acting on the one you're on.
export function GraphFlowBar({ flows, activeFlowId, onSwitch, onCreate, onRename, onDuplicate, onDelete }: GraphFlowBarProps) {
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [pendingDelete, setPendingDelete] = useState<GraphFlow | null>(null)

  const activeFlow = flows.find((f) => f.id === activeFlowId)
  const full = flows.length >= MAX_FLOWS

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
      menu!.style.top = `${box.bottom + 8}px`
    }
    function toggled(e: Event) {
      const isOpen = (e as ToggleEvent).newState === 'open'
      setOpen(isOpen)
      if (!isOpen) setRenamingId(null)
    }
    menu.addEventListener('beforetoggle', place)
    menu.addEventListener('toggle', toggled)
    return () => {
      menu.removeEventListener('beforetoggle', place)
      menu.removeEventListener('toggle', toggled)
    }
  }, [])

  function startRename(flow: GraphFlow) {
    setRenamingId(flow.id)
    setDraftName(flow.name)
  }

  function commitRename() {
    if (renamingId && draftName.trim()) onRename(renamingId, draftName.trim())
    setRenamingId(null)
  }

  function onRenameKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault()
      commitRename()
    } else if (e.key === 'Escape') {
      setRenamingId(null)
    }
  }

  return (
    <>
      <div className="flex items-center gap-1 rounded-full border border-line bg-panel/85 py-1.5 pl-3 pr-1.5 shadow-2xl backdrop-blur-md">
        <button
          ref={buttonRef}
          type="button"
          popoverTarget={menuId}
          aria-haspopup="true"
          aria-expanded={open}
          className="inline-flex max-w-48 cursor-pointer items-center gap-1.5 rounded-full text-sm text-fg transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft"
        >
          <span className="truncate font-medium">{activeFlow?.name ?? 'Flow'}</span>
          <ChevronDownIcon width={14} height={14} className="shrink-0 text-muted" />
        </button>
        <span className="h-4 w-px bg-line" aria-hidden="true" />
        <button
          type="button"
          aria-label="New flow"
          title={full ? `A project can have ${MAX_FLOWS} flows` : 'New flow'}
          disabled={full}
          onClick={onCreate}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition hover:bg-white/10 hover:text-fg active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft disabled:pointer-events-none disabled:opacity-30"
        >
          <PlusIcon width={14} height={14} />
        </button>
      </div>

      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        role="group"
        aria-label="Flows"
        className="fixed m-0 max-h-80 overflow-y-auto rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl"
      >
        <ul className="flex flex-col gap-0.5">
          {flows.map((flow) => {
            const isRenaming = renamingId === flow.id
            const selected = flow.id === activeFlowId
            return (
              <li key={flow.id} className="group flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-white/5">
                {isRenaming ? (
                  <input
                    autoFocus
                    value={draftName}
                    maxLength={MAX_NAME}
                    aria-label={`New name for ${flow.name}`}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={onRenameKeyDown}
                    className="min-w-0 flex-1 rounded border border-line bg-field px-1.5 py-1 text-sm focus-visible:border-accent focus-visible:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => {
                      onSwitch(flow.id)
                      menuRef.current?.hidePopover()
                      buttonRef.current?.focus()
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                  >
                    <span className="grid size-4 shrink-0 place-items-center text-accent-soft">
                      {selected && <CheckIcon width={14} height={14} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{flow.name}</span>
                    <span className="shrink-0 text-xs text-faint">{flow.nodes.length}</span>
                  </button>
                )}

                {!isRenaming && (
                  <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label={`Rename ${flow.name}`}
                      title="Rename"
                      onClick={() => startRename(flow)}
                      className="grid size-6 cursor-pointer place-items-center rounded text-faint hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
                    >
                      <PencilIcon width={13} height={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Duplicate ${flow.name}`}
                      title="Duplicate"
                      disabled={full}
                      onClick={() => onDuplicate(flow.id)}
                      className="grid size-6 cursor-pointer place-items-center rounded text-faint hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft disabled:pointer-events-none disabled:opacity-30"
                    >
                      <CopyIcon width={13} height={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${flow.name}`}
                      title="Delete"
                      disabled={flows.length <= 1}
                      onClick={() => setPendingDelete(flow)}
                      className="grid size-6 cursor-pointer place-items-center rounded text-faint hover:bg-danger/15 hover:text-danger-soft focus-visible:outline-2 focus-visible:outline-accent-soft disabled:pointer-events-none disabled:opacity-30"
                    >
                      <TrashIcon width={13} height={13} />
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>

      <Dialog open={pendingDelete !== null} onClose={() => setPendingDelete(null)} title="Delete this flow?">
        {pendingDelete && (
          <>
            <p className="mt-3 text-sm text-muted">
              <span className="font-medium text-fg">{pendingDelete.name}</span> and everything on it will be removed.
              This can’t be undone.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setPendingDelete(null)} className={btnSecondary}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDelete(pendingDelete.id)
                  setPendingDelete(null)
                }}
                className={btnDanger}
              >
                Delete
              </button>
            </div>
          </>
        )}
      </Dialog>
    </>
  )
}
