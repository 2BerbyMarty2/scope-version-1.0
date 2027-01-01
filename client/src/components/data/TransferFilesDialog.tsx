import { useEffect, useId, useState } from 'react'
import type { ManagedDataset, TransferDatasetFilesReply } from '@scope/shared/managedDataSchema'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { Dropdown } from '../ui/Dropdown'

export function TransferFilesDialog({
  projectId,
  sourceDataset,
  otherDatasets,
  fileIds,
  mode,
  open,
  onClose,
  onCompleted,
}: {
  projectId: string
  sourceDataset: ManagedDataset
  otherDatasets: ManagedDataset[]
  fileIds: string[]
  mode: 'move' | 'copy'
  open: boolean
  onClose: () => void
  onCompleted: (reply: TransferDatasetFilesReply) => void
}) {
  const [targetKind, setTargetKind] = useState<'existing' | 'new'>(otherDatasets.length > 0 ? 'existing' : 'new')
  const [targetDatasetId, setTargetDatasetId] = useState(otherDatasets[0]?.id ?? '')
  const [newName, setNewName] = useState('')
  const [includeAnnotations, setIncludeAnnotations] = useState(true)
  const [skipDuplicates, setSkipDuplicates] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const newNameId = useId()

  useEffect(() => {
    if (!open) return
    setTargetKind(otherDatasets.length > 0 ? 'existing' : 'new')
    setTargetDatasetId(otherDatasets[0]?.id ?? '')
    setNewName(`${sourceDataset.name} subset`.slice(0, 80))
    setIncludeAnnotations(true)
    setSkipDuplicates(true)
    setError('')
  }, [open, otherDatasets, sourceDataset.name])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy || fileIds.length === 0) return
    if (targetKind === 'existing' && !targetDatasetId) return
    if (targetKind === 'new' && !newName.trim()) return
    setBusy(true)
    setError('')
    try {
      const reply = await projectRequest<TransferDatasetFilesReply>(
        `/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(sourceDataset.id)}/files/transfer`,
        'POST',
        {
          mode,
          fileIds,
          target: targetKind === 'existing'
            ? { kind: 'existing', datasetId: targetDatasetId }
            : { kind: 'new', name: newName.trim() },
          includeAnnotations,
          skipDuplicates,
        },
      )
      onCompleted(reply)
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not transfer files.')
    } finally {
      setBusy(false)
    }
  }

  const verb = mode === 'move' ? 'Move' : 'Copy'
  const countLabel = `${fileIds.length.toLocaleString()} ${fileIds.length === 1 ? 'file' : 'files'}`

  return (
    <Dialog open={open} onClose={onClose} title={`${verb} ${countLabel}`}>
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-4 text-sm">
        <p className="text-muted">
          {mode === 'move'
            ? `Move ${countLabel} out of ${sourceDataset.name} into another dataset. Saved labels travel with each image.`
            : `Copy ${countLabel} from ${sourceDataset.name} into another dataset. Originals stay untouched.`}
        </p>

        <div className="flex gap-2">
          {otherDatasets.length > 0 && (
            <button
              type="button"
              onClick={() => setTargetKind('existing')}
              className={`flex-1 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                targetKind === 'existing'
                  ? 'border-accent bg-accent/15 text-accent-soft'
                  : 'border-line bg-field text-muted hover:text-fg'
              }`}
            >
              Existing dataset
            </button>
          )}
          <button
            type="button"
            onClick={() => setTargetKind('new')}
            className={`flex-1 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              targetKind === 'new'
                ? 'border-accent bg-accent/15 text-accent-soft'
                : 'border-line bg-field text-muted hover:text-fg'
            }`}
          >
            New dataset
          </button>
        </div>

        {targetKind === 'existing' && otherDatasets.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted">Destination dataset</span>
            <Dropdown
              options={otherDatasets.map((d) => ({
                value: d.id,
                label: d.name,
                meta: `${d.imageCount} imgs`,
              }))}
              value={targetDatasetId}
              onChange={setTargetDatasetId}
              label="Destination dataset"
              className="w-full"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={newNameId} className="text-xs font-medium text-muted">New dataset name</label>
            <input
              id={newNameId}
              type="text"
              maxLength={80}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className={inputField}
            />
          </div>
        )}

        <div className="space-y-2 pt-1">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={includeAnnotations}
              onChange={(e) => setIncludeAnnotations(e.target.checked)}
              className="size-3.5 accent-accent"
            />
            Keep saved bounding boxes and review status
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={skipDuplicates}
              onChange={(e) => setSkipDuplicates(e.target.checked)}
              className="size-3.5 accent-accent"
            />
            Skip files whose exact content already exists in destination
          </label>
        </div>

        {error && <p role="alert" className="text-xs text-danger-soft">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button
            type="submit"
            disabled={busy || (targetKind === 'new' ? !newName.trim() : !targetDatasetId)}
            className={btnPrimary}
          >
            {busy ? `${verb}ing…` : `${verb} ${countLabel}`}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
