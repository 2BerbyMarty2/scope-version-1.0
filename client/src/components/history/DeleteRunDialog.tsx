import { useEffect, useState } from 'react'
import type { Run } from '@scope/shared/trainingSchema'
import { btnDanger, btnSecondary } from '../../styles'
import { trainingApi } from '../training/api'
import { Dialog } from '../ui/Dialog'
import { formatBytes, when } from './format'

interface Props {
  projectId: string
  // The run to delete; the dialog is closed without one.
  run: Run | undefined
  onClose: () => void
  onDeleted: (runId: string) => void
}

export function DeleteRunDialog({ projectId, run, onClose, onDeleted }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => setError(''), [run?.id])

  async function remove() {
    if (!run) return
    setBusy(true)
    setError('')
    try {
      await trainingApi(projectId, `/${encodeURIComponent(run.id)}`, { method: 'DELETE' })
      onDeleted(run.id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The run could not be deleted.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={!!run} onClose={onClose} title="Delete this training run?">
      {run && (
        <>
          <p className="mt-2 text-sm text-muted">
            The run of {when(run.createdAt)} leaves the history, and its folder ({formatBytes(run.diskBytes)}) goes to
            the Trash. The space is freed when you empty the Trash.
          </p>
          {run.publishedAs && <p className="mt-2 text-sm text-muted">The model added to the library from this run stays.</p>}
          {error && <p role="alert" className="mt-2 break-words text-sm text-danger-soft">{error}</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button type="button" className={btnSecondary} onClick={onClose}>Keep run</button>
            <button type="button" className={btnDanger} disabled={busy} onClick={() => void remove()}>
              {busy ? 'Deleting…' : 'Delete run'}
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}
