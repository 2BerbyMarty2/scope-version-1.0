import { useState } from 'react'
import { backUpDatabase } from '../../api/storage'
import { btnSecondary } from '../../styles'

export function DatabaseBackup() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function start() {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const path = await backUpDatabase()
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
