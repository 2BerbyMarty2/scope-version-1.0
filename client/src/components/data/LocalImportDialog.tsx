import { useId, useState } from 'react'
import type { ImportJob, LocalImportScan } from '@scope/shared/managedDataSchema'
import type { Project } from '@scope/shared/types'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function LocalImportDialog({
  project,
  open,
  onClose,
  onStarted,
}: {
  project: Project
  open: boolean
  onClose: () => void
  onStarted: (job: ImportJob) => void
}) {
  const [scan, setScan] = useState<LocalImportScan | null>(null)
  const [name, setName] = useState('')
  const [scanning, setScanning] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const nameId = useId()

  async function pickFolder() {
    setScanning(true)
    setError('')
    try {
      const reply = await projectRequest<LocalImportScan | { cancelled: true }>(
        `/${encodeURIComponent(project.id)}/datasets/scan-local`,
        'POST',
        {},
      )
      if ('cancelled' in reply) return
      setScan(reply)
      setName(reply.suggestedName)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not scan that folder.')
    } finally {
      setScanning(false)
    }
  }

  async function startImport() {
    if (!scan || starting || !name.trim()) return
    setStarting(true)
    setError('')
    try {
      const job = await projectRequest<ImportJob>(
        `/${encodeURIComponent(project.id)}/datasets/import-local`,
        'POST',
        { token: scan.token, name: name.trim() },
      )
      setScan(null)
      setName('')
      onStarted(job)
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not start the import.')
    } finally {
      setStarting(false)
    }
  }

  const enoughSpace = scan ? scan.bytes <= scan.freeBytes : true
  const hasImages = scan ? scan.images > 0 : false

  return (
    <Dialog open={open} onClose={onClose} title={`Import folder into ${project.name}`} size="lg">
      <div className="mt-4 flex flex-col gap-4">
        <p className="text-sm text-muted">
          Copies images and accompanying files into this project’s local workspace. Originals are never moved or modified, nothing is uploaded, and the copy works offline.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={scanning || starting} onClick={() => void pickFolder()} className={btnSecondary}>
            {scanning ? 'Waiting for folder picker…' : scan ? 'Choose a different folder…' : 'Choose folder…'}
          </button>
          {scan && <span className="text-sm text-muted">Selected: <strong className="text-fg">{scan.folderName}</strong></span>}
        </div>

        {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}

        {scan && (
          <div className="space-y-4 rounded-md border border-line bg-field p-4 text-sm">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={nameId} className="text-xs font-medium text-muted">Dataset name</label>
              <input
                id={nameId}
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputField}
              />
            </div>

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded bg-panel px-2.5 py-2">
                <dt className="text-xs text-muted">Supported images</dt>
                <dd className="text-base font-semibold tabular-nums">{scan.images.toLocaleString()}</dd>
              </div>
              <div className="rounded bg-panel px-2.5 py-2">
                <dt className="text-xs text-muted">Other files (inert)</dt>
                <dd className="text-base font-semibold tabular-nums">{scan.otherFiles.toLocaleString()}</dd>
              </div>
              <div className="rounded bg-panel px-2.5 py-2">
                <dt className="text-xs text-muted">Estimated size</dt>
                <dd className="text-base font-semibold tabular-nums">{formatBytes(scan.bytes)}</dd>
              </div>
              <div className="rounded bg-panel px-2.5 py-2">
                <dt className="text-xs text-muted">Free space</dt>
                <dd className={`text-base font-semibold tabular-nums ${enoughSpace ? '' : 'text-danger-soft'}`}>
                  {formatBytes(scan.freeBytes)}
                </dd>
              </div>
            </dl>

            {!hasImages && (
              <p role="alert" className="text-sm text-danger-soft">
                This folder contains no supported PNG, JPEG or WebP images.
              </p>
            )}
            {!enoughSpace && (
              <p role="alert" className="text-sm text-danger-soft">
                Not enough free disk space in the workspace ({formatBytes(scan.freeBytes)} available, {formatBytes(scan.bytes)} needed).
              </p>
            )}

            {scan.unsupportedExtensions.length > 0 && (
              <div className="space-y-1 text-xs text-muted">
                <p className="font-medium text-fg">Accompanying / non-image files kept as inert:</p>
                <p>
                  {scan.unsupportedExtensions.map((item) => `${item.ext} (${item.count})`).join(' · ')}
                </p>
                <p className="text-faint">
                  Scripts, weights and metadata are never executed or loaded, and images are never auto-marked reviewed.
                  {scan.labelCandidates > 0 && ` After import, you can preview and map ${scan.labelCandidates} .txt files with Import YOLO labels.`}
                </p>
              </div>
            )}

            {scan.excluded > 0 && (
              <div className="space-y-1 text-xs text-muted">
                <p className="font-medium text-warn">Excluded ({scan.excluded}): hidden files, symlinks or special files</p>
                <ul className="max-h-24 overflow-y-auto font-mono text-[11px]">
                  {scan.excludedExamples.map((ex) => (
                    <li key={ex.name}>{ex.name} — {ex.reason}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button
            type="button"
            disabled={!scan || !hasImages || !enoughSpace || !name.trim() || starting}
            onClick={() => void startImport()}
            className={btnPrimary}
          >
            {starting ? 'Starting…' : `Import to ${project.name}`}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
