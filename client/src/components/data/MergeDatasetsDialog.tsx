import { useEffect, useId, useState } from 'react'
import type { ManagedDataset, MergeDatasetsReply } from '@scope/shared/managedDataSchema'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'

export function MergeDatasetsDialog({
  projectId,
  datasets,
  initialDatasetId,
  open,
  onClose,
  onMerged,
}: {
  projectId: string
  datasets: ManagedDataset[]
  initialDatasetId?: string
  open: boolean
  onClose: () => void
  onMerged: (reply: MergeDatasetsReply) => void
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [name, setName] = useState('')
  const [skipDuplicates, setSkipDuplicates] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const nameId = useId()

  useEffect(() => {
    if (!open) return
    const initial = initialDatasetId
      ? [initialDatasetId, ...datasets.filter((d) => d.id !== initialDatasetId).slice(0, 1).map((d) => d.id)]
      : datasets.slice(0, 2).map((d) => d.id)
    setSelectedIds(initial)
    setName('Merged dataset')
    setSkipDuplicates(true)
    setError('')
  }, [open, initialDatasetId, datasets])

  function toggle(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy || selectedIds.length < 2 || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      const reply = await projectRequest<MergeDatasetsReply>(
        `/${encodeURIComponent(projectId)}/datasets/merge`,
        'POST',
        { sourceDatasetIds: selectedIds, name: name.trim(), skipDuplicates },
      )
      onMerged(reply)
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not merge datasets.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Merge datasets">
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-4 text-sm">
        <p className="text-muted">
          Combines the selected datasets into a new dataset. Source datasets stay untouched, and saved annotations are carried over.
        </p>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted">Datasets to include (pick at least 2)</span>
          <ul className="max-h-52 divide-y divide-line overflow-y-auto rounded-md border border-line bg-field">
            {datasets.map((ds) => {
              const checked = selectedIds.includes(ds.id)
              return (
                <li key={ds.id}>
                  <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-white/5">
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(ds.id)}
                        className="size-3.5 accent-accent"
                      />
                      <span className="truncate font-medium text-fg">{ds.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-faint">
                      {ds.imageCount} imgs · {ds.reviewedCount} reviewed
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className="text-xs font-medium text-muted">New dataset name</label>
          <input
            id={nameId}
            type="text"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputField}
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
          <input
            type="checkbox"
            checked={skipDuplicates}
            onChange={(e) => setSkipDuplicates(e.target.checked)}
            className="size-3.5 accent-accent"
          />
          Skip exact duplicate files (keeps the reviewed copy when duplicates collide)
        </label>

        {error && <p role="alert" className="text-xs text-danger-soft">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={busy || selectedIds.length < 2 || !name.trim()} className={btnPrimary}>
            {busy ? 'Merging…' : `Merge ${selectedIds.length} datasets`}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
