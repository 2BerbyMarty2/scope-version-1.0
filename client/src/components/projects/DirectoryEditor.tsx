import { useId, useState } from 'react'
import { directoryName, normalizePath } from '@scope/shared/directories'
import type { DirectoryEditorState } from '../../hooks/useDirectoryEditor'
import { btnSecondary, inputField } from '../../styles'
import type { DirectoryAccess } from '@scope/shared/types'
import { requestProjectImage } from '../annotate/ProjectImageList'
import { CloseIcon, FolderIcon, PlusIcon } from '../ui/icons'

// Assigns folders to a project. One bordered panel: the assigned folders, each with a tick for
// reading from it and one for saving to it (both ticked is "read and save", and one always
// stays ticked), then the box to add another, which starts as read only.
// A browser can't browse the disk for a real path, so Browse… asks the server to open the system's
// folder picker; a path can still be typed, such as one on a drive that isn't connected.
export function DirectoryEditor({ editor }: { editor: DirectoryEditorState }) {
  const errorId = useId()
  const { directories, path, error } = editor
  const [choosing, setChoosing] = useState(false)

  async function browse() {
    editor.setError(null)
    setChoosing(true)
    try {
      const reply = await requestProjectImage<{ path?: string }>('pick-directory', { start: path.trim() }, { method: 'POST' })
      // Cancelling the picker leaves the form as it was.
      if (reply.path) editor.setPath(normalizePath(reply.path))
    } catch (failure) {
      editor.setError(failure instanceof Error ? failure.message : 'Could not open the folder picker.')
    } finally {
      setChoosing(false)
    }
  }

  return (
    <div className="overflow-hidden rounded-md border border-line bg-panel">
      {directories.length > 0 && (
        <ul aria-label="Assigned directories" className="divide-y divide-line border-b border-line">
          {directories.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 pl-3 pr-2">
              <span className="shrink-0 text-muted">
                <FolderIcon />
              </span>
              <div className="min-w-32 flex-1">
                <p className="truncate text-sm font-medium" title={d.path}>
                  {directoryName(d.path)}
                </p>
                <p className="truncate font-mono text-xs text-muted" title={d.path}>
                  {d.path}
                </p>
              </div>
              <AccessTicks access={d.access} path={d.path} onChange={(next) => editor.changeAccess(d.id, next)} />
              <button
                type="button"
                aria-label={`Remove ${d.path}`}
                title="Remove"
                onClick={() => editor.remove(d.id)}
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:bg-danger/15 hover:text-danger-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft"
              >
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 p-2.5">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-48 flex-1">
            <FolderIcon
              width={16}
              height={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
            />
            <input
              type="text"
              value={path}
              onChange={(e) => editor.setPath(e.target.value)}
              // Enter adds the directory; it must not submit the form this sits in.
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  editor.add()
                }
              }}
              placeholder="Paste a folder path"
              aria-label="Directory path"
              aria-invalid={error !== null}
              aria-describedby={error ? errorId : undefined}
              spellCheck={false}
              autoComplete="off"
              className={`${inputField} w-full pl-9 font-mono`}
            />
          </div>
          <button type="button" onClick={editor.add} className={`${btnSecondary} shrink-0`}>
            <PlusIcon />
            Add
          </button>
          <button type="button" onClick={() => void browse()} disabled={choosing} className={`${btnSecondary} shrink-0`}>
            Browse…
          </button>
        </div>

        {choosing && <p role="status" className="text-sm text-muted">Choose a folder in the system picker…</p>}

        {error && (
          <p id={errorId} role="alert" className="text-sm text-danger-soft">
            {error}
          </p>
        )}
      </div>

      <p className="sr-only" aria-live="polite">
        {directories.length === 0 ? 'None assigned' : `${directories.length} assigned`}
      </p>
    </div>
  )
}

function AccessTicks({ access, path, onChange }: { access: DirectoryAccess; path: string; onChange: (next: DirectoryAccess) => void }) {
  const read = access !== 'write'
  const write = access !== 'read'

  function set(nextRead: boolean, nextWrite: boolean) {
    // Unticking the only tick does nothing: a folder that is neither read nor saved to has no use.
    if (!nextRead && !nextWrite) return
    onChange(nextRead && nextWrite ? 'both' : nextRead ? 'read' : 'write')
  }

  return (
    <fieldset className="flex shrink-0 gap-3.5">
      <legend className="sr-only">What the project does with {path}</legend>
      <Tick label="Read from" checked={read} only={!write} onChange={(on) => set(on, write)} />
      <Tick label="Save to" checked={write} only={!read} onChange={(on) => set(read, on)} />
    </fieldset>
  )
}

function Tick({ label, checked, only, onChange }: { label: string; checked: boolean; only: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-sm" title={only ? 'A folder needs at least one of these' : undefined}>
      <input
        type="checkbox"
        checked={checked}
        aria-disabled={only || undefined}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 cursor-pointer accent-accent"
      />
      {label}
    </label>
  )
}
