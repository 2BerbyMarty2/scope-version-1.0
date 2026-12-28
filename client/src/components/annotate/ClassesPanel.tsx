import { useEffect, useId, useRef, useState } from 'react'
import { btnSecondary, inputField } from '../../styles'
import { PencilIcon, PlusIcon, TrashIcon } from '../ui/icons'
import { MAX_CLASS_NAME, renameError } from './classRename'
import type { AnnotationClass, BoxAnnotation } from './types'

interface ClassesPanelProps {
  classes: AnnotationClass[]
  boxes: BoxAnnotation[]
  currentClassId: string | null
  onAdd: (name: string) => void
  onSetCurrent: (id: string) => void
  onRemove: (id: string) => void
  onRename: (id: string, name: string) => void
}

// The classes a project labels with. Click a row to make it "current" — new boxes drawn on the
// canvas use it. A class with boxes on it can't be removed, so nothing goes orphaned.
export function ClassesPanel({ classes, boxes, currentClassId, onAdd, onSetCurrent, onRemove, onRename }: ClassesPanelProps) {
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string; error?: string }>()
  const errorId = useId()
  const renameButtons = useRef(new Map<string, HTMLButtonElement>())
  // The rename button to focus again once its row is back.
  const refocus = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!refocus.current || editing) return
    renameButtons.current.get(refocus.current)?.focus()
    refocus.current = undefined
  }, [editing])

  function stopEditing() {
    refocus.current = editing?.id
    setEditing(undefined)
  }

  function saveName() {
    if (!editing) return
    const error = renameError(classes, editing.id, editing.name)
    if (error) {
      setEditing({ ...editing, error })
      return
    }
    onRename(editing.id, editing.name.trim())
    stopEditing()
  }

  function submit() {
    const trimmed = name.trim()
    if (!trimmed) return
    onAdd(trimmed)
    setName('')
  }

  return (
    <div>
      <h3 className="text-sm font-semibold">Classes</h3>

      <div className="mt-2 flex gap-1.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
          }}
          maxLength={100}
          placeholder="Class name"
          aria-label="New class name"
          className={`${inputField} min-w-0 flex-1`}
        />
        <button type="button" onClick={submit} className={`${btnSecondary} shrink-0 px-2 py-1 text-xs`}>
          <PlusIcon width={14} height={14} />
          Add
        </button>
      </div>

      {classes.length === 0 ? (
        <p className="mt-2 text-sm text-faint">No classes yet. Add one to start labeling.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-0.5">
          {classes.map((c) => {
            const count = boxes.filter((b) => b.classId === c.id).length
            const selected = c.id === currentClassId
            if (editing?.id === c.id) return (
              <li key={c.id} className="flex flex-col gap-1.5 py-1">
                <input
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  value={editing.name}
                  onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== 'Escape') return
                    // Enter that confirms an input method's text isn't a save.
                    if (e.nativeEvent.isComposing) return
                    e.preventDefault()
                    e.stopPropagation()
                    if (e.key === 'Enter') saveName()
                    else stopEditing()
                  }}
                  maxLength={MAX_CLASS_NAME}
                  aria-label={`New name for ${c.name}`}
                  aria-invalid={!!editing.error}
                  aria-describedby={editing.error ? errorId : undefined}
                  className={`${inputField} w-full`}
                />
                {editing.error && <p id={errorId} role="alert" className="text-xs text-danger-soft">{editing.error}</p>}
                <p className="text-xs text-faint">The new name applies to every image in this project.</p>
                <div className="flex gap-1.5">
                  <button type="button" onClick={saveName} className={`${btnSecondary} px-2 py-1 text-xs`}>Save name</button>
                  <button type="button" onClick={stopEditing} className={`${btnSecondary} px-2 py-1 text-xs`}>Cancel</button>
                </div>
              </li>
            )
            return (
              <li key={c.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSetCurrent(c.id)}
                  aria-pressed={selected}
                  title="Make this the current class for new boxes"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-white/5 aria-pressed:bg-white/10 aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-accent-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                >
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="shrink-0 text-xs text-faint">{count}</span>
                </button>
                <button
                  type="button"
                  ref={(element) => {
                    if (element) renameButtons.current.set(c.id, element)
                    else renameButtons.current.delete(c.id)
                  }}
                  aria-label={`Rename ${c.name}`}
                  title="Rename class"
                  onClick={() => setEditing({ id: c.id, name: c.name })}
                  className="grid size-7 shrink-0 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
                >
                  <PencilIcon width={13} height={13} />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${c.name}`}
                  title={count > 0 ? 'Remove every box using this class first' : 'Remove class'}
                  disabled={count > 0}
                  onClick={() => onRemove(c.id)}
                  className="grid size-7 shrink-0 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-danger/15 hover:text-danger-soft disabled:pointer-events-none disabled:opacity-30"
                >
                  <TrashIcon width={13} height={13} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
