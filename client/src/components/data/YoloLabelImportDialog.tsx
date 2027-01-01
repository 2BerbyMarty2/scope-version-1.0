import { useEffect, useState } from 'react'
import type { ApplyYoloLabelsReply, ApplyYoloLabelsRequest, ManagedDataset, YoloLabelPreview } from '@scope/shared/managedDataSchema'
import type { Project } from '@scope/shared/types'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'

type ClassChoice = ApplyYoloLabelsRequest['classMap'][string]

// Validated YOLO detection label import with class mapping and preview (Plan 17.2).
export function YoloLabelImportDialog({
  project,
  dataset,
  open,
  onClose,
  onApplied,
}: {
  project: Project
  dataset: ManagedDataset | null
  open: boolean
  onClose: () => void
  onApplied: () => void
}) {
  const [preview, setPreview] = useState<YoloLabelPreview | null>(null)
  const [classMap, setClassMap] = useState<Record<string, ClassChoice>>({})
  const [overwriteReviewed, setOverwriteReviewed] = useState(false)
  const [markEmptyAsReviewed, setMarkEmptyAsReviewed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<ApplyYoloLabelsReply | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !dataset) return
    let active = true
    setLoading(true)
    setError('')
    setPreview(null)
    setResult(null)
    void projectRequest<YoloLabelPreview>(
      `/${encodeURIComponent(project.id)}/datasets/${encodeURIComponent(dataset.id)}/yolo-labels/preview`,
    ).then((reply) => {
      if (!active) return
      setPreview(reply)
      const initial: Record<string, ClassChoice> = {}
      for (const cls of reply.discoveredClasses) {
        const match = reply.existingClasses.find((c) => c.name.toLowerCase() === cls.suggestedName.toLowerCase())
        initial[String(cls.index)] = match
          ? { mode: 'existing', classId: match.id }
          : { mode: 'new', name: cls.suggestedName }
      }
      setClassMap(initial)
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Could not scan YOLO label files.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [open, project.id, dataset])

  async function apply() {
    if (!dataset || !preview || applying) return
    setApplying(true)
    setError('')
    try {
      const reply = await projectRequest<ApplyYoloLabelsReply>(
        `/${encodeURIComponent(project.id)}/datasets/${encodeURIComponent(dataset.id)}/yolo-labels/apply`,
        'POST',
        { classMap, overwriteReviewed, markEmptyAsReviewed },
      )
      setResult(reply)
      onApplied()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not apply YOLO labels.')
    } finally {
      setApplying(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={dataset ? `Import YOLO labels · ${dataset.name}` : 'Import YOLO labels'} size="lg">
      <div className="mt-4 flex flex-col gap-4">
        {loading && <p role="status" className="text-sm text-muted">Scanning accompanying .txt files…</p>}
        {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}

        {result && (
          <div role="status" className="rounded-md border border-accent/50 bg-field p-4 text-sm">
            <p className="font-medium">Labels imported</p>
            <p className="mt-1 text-muted">
              Applied {result.boxesAdded} boxes across {result.appliedImages} images
              {result.classesCreated > 0 ? ` (${result.classesCreated} new classes created)` : ''}.
              {result.skippedReviewed > 0 ? ` Skipped ${result.skippedReviewed} already-reviewed images.` : ''}
            </p>
          </div>
        )}

        {preview && !result && (
          <>
            <p className="text-sm text-muted">
              Found <strong className="text-fg">{preview.matchedImages}</strong> matched images ({preview.totalBoxes} boxes, {preview.emptyLabelFiles} empty label files).
              {preview.alreadyReviewedMatches > 0 && ` ${preview.alreadyReviewedMatches} images in this dataset already have reviews.`}
            </p>

            {preview.invalidFiles.length > 0 && (
              <div className="rounded-md border border-warn/40 bg-field p-3 text-xs text-muted">
                <p className="font-medium text-warn">{preview.invalidFiles.length} label files had validation errors and will be ignored:</p>
                <ul className="mt-1 max-h-24 overflow-y-auto font-mono">
                  {preview.invalidFiles.map((f) => <li key={f.path}>{f.path}: {f.reason}</li>)}
                </ul>
              </div>
            )}

            {preview.unmatchedLabelFiles.length > 0 && (
              <p className="text-xs text-faint">
                {preview.unmatchedLabelFiles.length} .txt files did not match any image and will remain inert.
              </p>
            )}

            {preview.discoveredClasses.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Class mapping</h3>
                <div className="divide-y divide-line rounded-md border border-line bg-field">
                  {preview.discoveredClasses.map((cls) => {
                    const key = String(cls.index)
                    const choice = classMap[key] ?? { mode: 'new' as const, name: cls.suggestedName }
                    return (
                      <div key={key} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                        <div className="min-w-36">
                          <p className="font-medium">Class {cls.index}</p>
                          <p className="text-xs text-faint">{cls.boxCount} boxes · {cls.imageCount} images</p>
                        </div>
                        <select
                          aria-label={`Mapping mode for class ${cls.index}`}
                          value={choice.mode}
                          onChange={(e) => {
                            const mode = e.target.value as ClassChoice['mode']
                            if (mode === 'skip') setClassMap((m) => ({ ...m, [key]: { mode: 'skip' } }))
                            else if (mode === 'existing' && preview.existingClasses[0]) {
                              setClassMap((m) => ({ ...m, [key]: { mode: 'existing', classId: preview.existingClasses[0].id } }))
                            } else {
                              setClassMap((m) => ({ ...m, [key]: { mode: 'new', name: cls.suggestedName } }))
                            }
                          }}
                          className={`${inputField} text-xs`}
                        >
                          <option value="new">Create new class</option>
                          {preview.existingClasses.length > 0 && <option value="existing">Use existing class</option>}
                          <option value="skip">Skip this class</option>
                        </select>

                        {choice.mode === 'new' && (
                          <input
                            type="text"
                            maxLength={60}
                            aria-label={`New class name for class ${cls.index}`}
                            value={choice.name}
                            onChange={(e) => setClassMap((m) => ({ ...m, [key]: { mode: 'new', name: e.target.value } }))}
                            className={`${inputField} flex-1 text-xs`}
                          />
                        )}
                        {choice.mode === 'existing' && (
                          <select
                            aria-label={`Existing class for class ${cls.index}`}
                            value={choice.classId}
                            onChange={(e) => setClassMap((m) => ({ ...m, [key]: { mode: 'existing', classId: e.target.value } }))}
                            className={`${inputField} flex-1 text-xs`}
                          >
                            {preview.existingClasses.map((existing) => (
                              <option key={existing.id} value={existing.id}>{existing.name}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2 text-sm text-muted">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={overwriteReviewed} onChange={(e) => setOverwriteReviewed(e.target.checked)} className="size-3.5 accent-accent" />
                Overwrite existing reviews for matched images
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" checked={markEmptyAsReviewed} onChange={(e) => setMarkEmptyAsReviewed(e.target.checked)} className="size-3.5 accent-accent" />
                Mark empty label files as confirmed empty reviews
              </label>
            </div>
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecondary}>{result ? 'Done' : 'Cancel'}</button>
          {preview && !result && (
            <button
              type="button"
              disabled={applying || preview.matchedImages === 0}
              onClick={() => void apply()}
              className={btnPrimary}
            >
              {applying ? 'Applying labels…' : 'Apply labels'}
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
