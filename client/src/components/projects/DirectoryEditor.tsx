import { useId, useState } from 'react'
import { directoryName, normalizePath } from '@scope/shared/directories'
import type { DirectoryEditorState } from '../../hooks/useDirectoryEditor'
import { btnSecondary, inputField } from '../../styles'
import { DIRECTORY_ACCESS_HINTS, DIRECTORY_ACCESS_LABELS, type DirectoryAccess } from '@scope/shared/types'
import { requestProjectImage } from '../annotate/ProjectImageList'
import { AccessMenu } from './AccessMenu'
import { CloseIcon, FolderIcon, PlusIcon } from '../ui/icons'

const ACCESS_OPTIONS = Object.keys(DIRECTORY_ACCESS_LABELS) as DirectoryAccess[]

// Assigns directories to a project. One bordered panel, like the model picker: at the top,
// type a full path, say whether the project reads from it, saves to it or both, and add it;
// below, the directories already assigned, each its own entry that can be changed or removed.
// A browser can't browse the disk for a real path, so Browse… asks the server to open the system's
// folder picker; a path can still be typed, such as one on a drive that isn't connected.
export function DirectoryEditor({ editor }: { editor: DirectoryEditorState }) {
  const errorId = useId()
  const radioName = useId()
  const { directories, path, access, error } = editor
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
      <div className="flex flex-col gap-2 p-3">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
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
              placeholder="/Users/you/photos"
              aria-label="Directory path"
              aria-invalid={error !== null}
              aria-describedby={error ? errorId : undefined}
              spellCheck={false}
              autoComplete="off"
              className={`${inputField} w-full pl-9 font-mono`}
            />
          </div>
          <button type="button" onClick={() => void browse()} disabled={choosing} className={`${btnSecondary} shrink-0`}>
            Browse…
          </button>
          <button type="button" onClick={editor.add} className={`${btnSecondary} shrink-0`}>
            <PlusIcon />
            Add
          </button>
        </div>

        {choosing && <p role="status" className="text-sm text-muted">Choose a folder in the system picker…</p>}

        {error && (
          <p id={errorId} role="alert" className="text-sm text-danger-soft">
            {error}
          </p>
        )}

        <fieldset className="min-w-0">
          <legend className="sr-only">What the project does with this directory</legend>
          <div className="grid grid-cols-3 gap-0.5 rounded-md border border-line bg-field p-0.5">
            {ACCESS_OPTIONS.map((option) => (
              <label
                key={option}
                className="cursor-pointer rounded px-2 py-1 text-center text-xs text-muted transition-colors hover:text-fg has-[:checked]:bg-white/10 has-[:checked]:text-fg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-soft"
              >
                <input
                  type="radio"
                  name={radioName}
                  value={option}
                  checked={access === option}
                  onChange={() => editor.setAccess(option)}
                  className="sr-only"
                />
                {DIRECTORY_ACCESS_LABELS[option]}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-xs text-faint">{DIRECTORY_ACCESS_HINTS[access]}.</p>
      </div>

      {directories.length > 0 && (
        <ul aria-label="Assigned directories" className="divide-y divide-line border-t border-line">
          {directories.map((d) => (
            <li key={d.id} className="flex items-center gap-2.5 py-2 pl-3 pr-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-field text-muted">
                <FolderIcon />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={d.path}>
                  {directoryName(d.path)}
                </p>
                <p className="truncate font-mono text-xs text-muted" title={d.path}>
                  {d.path}
                </p>
              </div>
              <AccessMenu
                value={d.access}
                onChange={(next) => editor.changeAccess(d.id, next)}
                label={`What the project does with ${d.path}`}
              />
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

      <p className="border-t border-line px-3 py-1.5 text-xs text-muted" aria-live="polite">
        {directories.length === 0 ? 'None assigned' : `${directories.length} assigned`}
      </p>
    </div>
  )
}
