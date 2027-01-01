import { useId, useState } from 'react'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { CheckIcon, PencilIcon, PlusIcon, TrashIcon } from '../ui/icons'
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
  const [managing, setManaging] = useState(false)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string; error?: string }>()
  const errorId = useId()
  const original = classes.find((item) => item.id === editing?.id)

  function saveName() {
    if (!editing) return
    const error = renameError(classes, editing.id, editing.name)
    if (error) {
      setEditing({ ...editing, error })
      return
    }
    onRename(editing.id, editing.name.trim())
    setEditing(undefined)
  }

  function submit() {
    const trimmed = name.trim()
    if (!trimmed) return
    onAdd(trimmed)
    setName('')
  }

  const counts = new Map<string, number>()
  for (const box of boxes) counts.set(box.classId, (counts.get(box.classId) ?? 0) + 1)

  return (
    <section aria-label="Drawing classes" className="shrink-0 border-b border-line p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Classes</h3>
        <span className="text-[11px] tabular-nums text-faint">{classes.length}</span>
        {classes.length > 0 && (
          <button
            type="button"
            aria-pressed={managing}
            disabled={!!editing}
            onClick={() => setManaging(!managing)}
            className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-field hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft aria-pressed:text-accent-soft disabled:opacity-50"
          >
            {managing ? <CheckIcon width={12} height={12} /> : <PencilIcon width={11} height={11} />}
            {managing ? 'Done' : 'Edit'}
          </button>
        )}
      </div>

      {classes.length === 0 ? (
        <p className="py-2 text-xs text-faint">Add a class to start drawing boxes.</p>
      ) : (
        <ul className="relative max-h-48 space-y-0.5 overflow-y-auto [scrollbar-width:thin]">
          {classes.map((c, index) => {
            const count = counts.get(c.id) ?? 0
            const selected = c.id === currentClassId
            return (
              <li
                key={c.id}
                className={`relative flex items-center rounded-md px-2 py-1 transition-colors ${
                  selected
                    ? 'bg-accent/15 text-fg ring-1 ring-inset ring-accent-soft/50'
                    : 'text-muted hover:bg-field hover:text-fg'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSetCurrent(c.id)}
                  aria-pressed={selected}
                  aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
                  title={`${c.name} · ${count} ${count === 1 ? 'box' : 'boxes'} on this image`}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-xs after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent-soft"
                >
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                  <span className={`truncate ${selected ? 'font-medium text-fg' : ''}`}>{c.name}</span>
                </button>
                {managing ? (
                  <div className="relative z-10 flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      aria-label={`Rename ${c.name}`}
                      title="Rename class"
                      onClick={() => setEditing({ id: c.id, name: c.name })}
                      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
                    >
                      <PencilIcon width={12} height={12} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${c.name}`}
                      title={count > 0 ? 'Remove every box using this class first' : 'Remove class'}
                      disabled={count > 0}
                      onClick={() => onRemove(c.id)}
                      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted transition-colors hover:bg-danger/15 hover:text-danger-soft disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <TrashIcon width={12} height={12} />
                    </button>
                  </div>
                ) : (
                  <span className="flex shrink-0 items-center gap-2 pl-2">
                    <span className="text-[11px] tabular-nums text-faint">
                      {count}
                      <span className="sr-only"> {count === 1 ? 'box' : 'boxes'}</span>
                    </span>
                    {index < 9 && (
                      <kbd className="grid size-[18px] place-items-center rounded border border-line bg-canvas text-[10px] tabular-nums text-faint">
                        {index + 1}
                      </kbd>
                    )}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-2.5 flex items-center gap-1.5">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            submit()
          }}
          maxLength={MAX_CLASS_NAME}
          placeholder="New class name…"
          aria-label="New class name"
          className="min-w-0 flex-1 rounded-md border border-line bg-canvas px-2.5 py-1.5 text-xs text-fg placeholder:text-faint focus:border-accent-soft focus:outline-none"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!name.trim()}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-field px-2.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-line focus-visible:outline-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-40"
        >
          <PlusIcon width={12} height={12} /> Add
        </button>
      </div>

      <Dialog open={!!editing && !!original} title="Rename class" onClose={() => setEditing(undefined)}>
        {editing && original && (
          <form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); saveName() }}>
            <p className="text-sm text-muted">The new name applies to every image in this project.</p>
            <input autoFocus onFocus={(event) => event.target.select()} value={editing.name}
              onChange={(event) => setEditing({ id: editing.id, name: event.target.value })}
              maxLength={MAX_CLASS_NAME} aria-label={`New name for ${original.name}`}
              aria-invalid={!!editing.error} aria-describedby={editing.error ? errorId : undefined}
              className={`${inputField} w-full`} />
            {editing.error && <p id={errorId} role="alert" className="text-sm text-danger-soft">{editing.error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(undefined)} className={btnSecondary}>Cancel</button>
              <button type="submit" className={btnPrimary}>Save name</button>
            </div>
          </form>
        )}
      </Dialog>
    </section>
  )
}
