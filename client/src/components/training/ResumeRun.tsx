import { useState } from 'react'
import type { Run } from '@scope/shared/trainingSchema'
import { btnSecondary } from '../../styles'
import { trainingApi } from './api'

// Goes on with a run that stopped early, after saying how much is left.
export function ResumeRun({ projectId, run, onResumed }: { projectId: string; run: Run; onResumed: (run: Run) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const left = run.epochs - run.epoch

  async function resume() {
    setBusy(true)
    setError('')
    try {
      onResumed(await trainingApi<Run>(projectId, `/${encodeURIComponent(run.id)}/resume`, { method: 'POST' }))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The run could not be resumed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void resume()}>
          {busy ? 'Resuming…' : 'Resume run'}
        </button>
        <p className="text-sm text-muted">{run.epoch} of {run.epochs} epochs done, {left} to go.</p>
      </div>
      {error && <p role="alert" className="break-words text-sm text-danger-soft">{error}</p>}
    </div>
  )
}
