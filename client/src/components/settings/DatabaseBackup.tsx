import { useState } from 'react'
import { btnSecondary } from '../../styles'

async function backUp(): Promise<string | null> {
  const response = await fetch('/api/system/backup-db', { method: 'POST' })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Backups need S.C.O.P.E.’s local server.')
  }
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'The backup failed.')
  return data.path
}

export function DatabaseBackup() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function start() {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const path = await backUp()
      setMessage(path ? `Saved ${path}` : 'No folder was chosen, so nothing was saved.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The backup failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold">Backup</h2>
      <div className="rounded-lg border border-line bg-panel px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <p className="min-w-0 flex-1 basis-40 text-sm leading-5 text-muted">
            Save a copy of the database (projects, labels, recipes and graphs) to a folder you choose. Images, model weights and training run files are not part of it.
          </p>
          <button type="button" className={btnSecondary} disabled={busy} onClick={start}>
            {busy ? 'Waiting for the folder…' : 'Back up database'}
          </button>
        </div>
        {message && <p role="status" className="mt-3 break-all text-sm text-muted">{message}</p>}
        {error && <p role="alert" className="mt-3 text-sm text-danger-soft">{error}</p>}
      </div>
    </section>
  )
}
