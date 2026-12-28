import { useId, useState } from 'react'
import { publishRequest, type Run } from '@scope/shared/trainingSchema'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { trainingApi } from '../training/api'
import { when } from './format'

interface Props {
  projectId: string
  projectName: string
  // The run to add; the dialog is closed without one.
  run: Run | undefined
  onClose: () => void
  onPublished: (run: Run) => void
}

export function PublishDialog({ projectId, projectName, run, onClose, onPublished }: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={!!run} locked={busy} onClose={() => { if (!busy) onClose() }} title="Add to model library">
      {run && <Form key={run.id} {...{ projectId, projectName, run, busy, setBusy, onClose, onPublished }} />}
    </Dialog>
  )
}

function Form({ projectId, projectName, run, busy, setBusy, onClose, onPublished }:
  Omit<Props, 'run'> & { run: Run; busy: boolean; setBusy: (busy: boolean) => void }) {
  const id = useId()
  const [name, setName] = useState(run.datasetName.slice(0, 60))
  const [error, setError] = useState('')

  async function submit() {
    const parsed = publishRequest.safeParse({ name })
    if (!parsed.success) {
      setError('Give the model a name of up to 60 characters.')
      return
    }
    setBusy(true)
    setError('')
    try {
      onPublished(await trainingApi<Run>(projectId, `/${encodeURIComponent(run.id)}/publish`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.data),
      }))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The model could not be added.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form noValidate className="mt-2 flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <p className="break-words text-sm text-muted">
        The best weights of the run from {when(run.createdAt)} are copied into the models folder as a new trained model,
        which is also assigned to the project {projectName}. The page may reload afterwards.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-name`} className="text-xs font-medium text-muted">Model name</label>
        <input id={`${id}-name`} value={name} maxLength={60} autoFocus readOnly={busy} className={`${inputField} w-full`}
          aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => { setName(e.target.value); setError('') }} />
        {error && <p id={`${id}-error`} role="alert" className="break-words text-xs text-danger-soft">{error}</p>}
      </div>
      <div className="flex justify-end gap-3">
        <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className={btnPrimary} disabled={busy}>{busy ? 'Adding…' : 'Add model'}</button>
      </div>
    </form>
  )
}
