import { useEffect, useState } from 'react'
import { FORMAT_LABELS, type SavedExport } from '@scope/shared/datasetSchema'
import { projectRequest } from '../../store/projects'
import { btnSecondary } from '../../styles'
import { requestProjectImage } from '../annotate/ProjectImageList'
import { count, SPLITS } from './labels'

const smallButton = `${btnSecondary} shrink-0 px-2 py-1 text-xs`

// The datasets this project has exported, newest first. `version` changes when a new one was saved.
export function ExportList({ projectId, version }: { projectId: string; version: number }) {
  const [exports, setExports] = useState<SavedExport[]>()
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const base = `/${encodeURIComponent(projectId)}/exports`

  useEffect(() => {
    let active = true
    projectRequest<SavedExport[]>(base).then(
      (list) => { if (active) setExports(list) },
      (failure: unknown) => { if (active) setError(failure instanceof Error ? failure.message : 'Could not load earlier exports.') },
    )
    return () => { active = false }
  }, [base, version, reload])

  async function act(action: () => Promise<unknown>) {
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'That did not work. Try again.')
    }
    // The folder may have been moved or deleted since the list was read.
    setReload((value) => value + 1)
  }

  return (
    <>
      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
      {!error && exports?.length === 0 && <p className="text-sm text-muted">No training datasets exported yet.</p>}
      {!!exports?.length && (
        <ul aria-label="Earlier exports" className="max-h-96 divide-y divide-line overflow-y-auto rounded-lg border border-line bg-panel">
          {exports.map((entry) => {
            const splits = SPLITS.flatMap(({ id, label }) => entry.counts[id] ? [{ label, ...entry.counts[id] }] : [])
            const images = splits.reduce((sum, split) => sum + split.images, 0)
            const boxes = splits.reduce((sum, split) => sum + split.boxes.reduce((a, b) => a + b, 0), 0)
            return (
              <li key={entry.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1 basis-60">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-sm font-semibold" title={entry.path}>{entry.name}</h3>
                    <span className="shrink-0 rounded-md border border-line px-1.5 text-xs text-muted">{FORMAT_LABELS[entry.format ?? 'yolo-detect']}</span>
                  </div>
                  <p className="text-xs text-muted">
                    {new Date(entry.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    {' · '}{count(images, 'image')}, {count(boxes, 'box', 'boxes')}
                    {' · '}{entry.recipe ? `${entry.recipe.name} (version ${entry.recipe.revision})` : 'Originals'}
                  </p>
                  <p className="text-xs text-faint">{splits.map(({ label, images: total }) => `${label} ${total}`).join(' · ')} · Seed {entry.seed}</p>
                  {!entry.present && <p className="break-all text-xs text-warn">Folder not found at {entry.path}</p>}
                </div>
                {entry.present
                  ? <button type="button" className={smallButton} aria-label={`Show ${entry.name} in its folder`}
                      onClick={() => void act(() => requestProjectImage('reveal-export', { project: projectId, export: entry.id }, { method: 'POST' }))}>Show in folder</button>
                  : <button type="button" className={smallButton} aria-label={`Remove ${entry.name} from the list`}
                      onClick={() => void act(() => projectRequest(`${base}/${entry.id}`, 'DELETE'))}>Remove from list</button>}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
