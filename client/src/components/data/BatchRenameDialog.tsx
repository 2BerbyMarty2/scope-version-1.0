import { useEffect, useId, useMemo, useState } from 'react'
import type { BatchRenameFilesReply, ManagedDatasetFile } from '@scope/shared/managedDataSchema'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { previewBatchRename } from './organizerUtils'

export function BatchRenameDialog({
  projectId,
  datasetId,
  selectedFiles,
  existingSubfolders,
  open,
  onClose,
  onCompleted,
}: {
  projectId: string
  datasetId: string
  selectedFiles: ManagedDatasetFile[]
  existingSubfolders: string[]
  open: boolean
  onClose: () => void
  onCompleted: (reply: BatchRenameFilesReply) => void
}) {
  const [mode, setMode] = useState<'subfolder' | 'prefix_seq'>('subfolder')
  const [subfolder, setSubfolder] = useState('')
  const [prefix, setPrefix] = useState('img_')
  const [startAt, setStartAt] = useState(1)
  const [padWidth, setPadWidth] = useState(3)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const subfolderId = useId()
  const prefixId = useId()
  const startId = useId()
  const padId = useId()

  useEffect(() => {
    if (!open) return
    setError('')
  }, [open])

  const preview = useMemo(() => {
    const sample = selectedFiles.slice(0, 5)
    return mode === 'subfolder'
      ? previewBatchRename(sample, { mode: 'subfolder', subfolder })
      : previewBatchRename(sample, { mode: 'prefix_seq', prefix: prefix || 'img_', startAt, padWidth })
  }, [selectedFiles, mode, subfolder, prefix, startAt, padWidth])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy || selectedFiles.length === 0) return
    if (mode === 'prefix_seq' && !prefix.trim()) return
    setBusy(true)
    setError('')
    try {
      const body = mode === 'subfolder'
        ? { mode: 'subfolder', fileIds: selectedFiles.map((f) => f.id), subfolder: subfolder.trim() }
        : { mode: 'prefix_seq', fileIds: selectedFiles.map((f) => f.id), prefix: prefix.trim(), startAt, padWidth }
      const reply = await projectRequest<BatchRenameFilesReply>(
        `/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(datasetId)}/files/batch-rename`,
        'POST',
        body,
      )
      onCompleted(reply)
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not reorganize files.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Reorganize ${selectedFiles.length} ${selectedFiles.length === 1 ? 'file' : 'files'}`}>
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-4 text-sm">
        <p className="text-xs text-muted">
          Saved annotations and review status automatically follow every renamed or moved file.
        </p>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('subfolder')}
            className={`flex-1 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'subfolder'
                ? 'border-accent bg-accent/15 text-accent-soft'
                : 'border-line bg-field text-muted hover:text-fg'
            }`}
          >
            Move to subfolder
          </button>
          <button
            type="button"
            onClick={() => setMode('prefix_seq')}
            className={`flex-1 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'prefix_seq'
                ? 'border-accent bg-accent/15 text-accent-soft'
                : 'border-line bg-field text-muted hover:text-fg'
            }`}
          >
            Sequential rename
          </button>
        </div>

        {mode === 'subfolder' ? (
          <div className="space-y-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={subfolderId} className="text-xs font-medium text-muted">
                Subfolder path (leave blank to move to root)
              </label>
              <input
                id={subfolderId}
                type="text"
                maxLength={120}
                placeholder="e.g. hard-cases or batch-2"
                value={subfolder}
                onChange={(e) => setSubfolder(e.target.value)}
                className={inputField}
              />
            </div>
            {existingSubfolders.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-faint">Existing:</span>
                {existingSubfolders.slice(0, 8).map((folder) => (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => setSubfolder(folder)}
                    className="rounded border border-line bg-field px-2 py-0.5 font-mono text-[11px] text-muted hover:text-fg"
                  >
                    {folder}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-3 flex flex-col gap-1.5 sm:col-span-1">
              <label htmlFor={prefixId} className="text-xs font-medium text-muted">Prefix</label>
              <input
                id={prefixId}
                type="text"
                maxLength={60}
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                className={inputField}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={startId} className="text-xs font-medium text-muted">Start at</label>
              <input
                id={startId}
                type="number"
                min={0}
                max={999999}
                value={startAt}
                onChange={(e) => setStartAt(Math.max(0, Number(e.target.value) || 0))}
                className={inputField}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={padId} className="text-xs font-medium text-muted">Digits</label>
              <input
                id={padId}
                type="number"
                min={1}
                max={6}
                value={padWidth}
                onChange={(e) => setPadWidth(Math.min(6, Math.max(1, Number(e.target.value) || 1)))}
                className={inputField}
              />
            </div>
          </div>
        )}

        <div className="rounded-md border border-line bg-field p-3">
          <p className="mb-1.5 text-[11px] font-medium text-muted">
            Preview ({Math.min(5, selectedFiles.length)} of {selectedFiles.length})
          </p>
          <ul className="space-y-1 font-mono text-xs">
            {preview.map((row) => (
              <li key={row.id} className="flex items-center gap-2 truncate">
                <span className="truncate text-faint">{row.before}</span>
                <span className="shrink-0 text-faint">→</span>
                <span className="truncate text-fg">{row.after}</span>
              </li>
            ))}
          </ul>
        </div>

        {error && <p role="alert" className="text-xs text-danger-soft">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button
            type="submit"
            disabled={busy || (mode === 'prefix_seq' && !prefix.trim())}
            className={btnPrimary}
          >
            {busy ? 'Applying…' : 'Apply changes'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
