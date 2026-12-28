import { useId, useState, type FormEvent } from 'react'
import { catalogIds, models } from '../../data/models'
import { importRequest, type ChosenFile } from '@scope/shared/modelFilesSchema'
import { formatBytes, modelRequest } from '../../store/downloads'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { readNotice, saveNotice } from './modelNoticeStorage'
import { PlusIcon } from '../ui/icons'

// The models a .pt file can have been trained from.
const bases = models.filter(
  (m) => catalogIds.has(m.id) && m.family === 'YOLO11' && m.type === 'detection' && m.kind === 'standard',
)

export function ImportWeights() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-field px-2 py-1 text-xs font-medium text-fg transition-colors hover:bg-line focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft"
      >
        <PlusIcon width={14} height={14} />
        Import weights
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Import weights" locked={busy}>
        <ImportForm busy={busy} setBusy={setBusy} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  )
}

function ImportForm({ busy, setBusy, onClose }: { busy: boolean; setBusy: (busy: boolean) => void; onClose: () => void }) {
  const [file, setFile] = useState<ChosenFile | null>(null)
  const [name, setName] = useState('')
  const [basedOn, setBasedOn] = useState(bases[0]?.id ?? '')
  const [trusted, setTrusted] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const id = useId()

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The model request failed.')
    } finally {
      setBusy(false)
    }
  }

  const choose = () =>
    run(async () => {
      const chosen = (await modelRequest<{ file: ChosenFile | null }>('/import/choose', 'POST', {})).file
      if (!chosen) return
      setFile(chosen)
      if (!name) setName(chosen.name.replace(/\.pt$/i, '').slice(0, 60))
    })

  function submit(e: FormEvent) {
    e.preventDefault()
    const request = importRequest.safeParse({ token: file?.token, name, basedOn, trusted })
    if (!request.success) {
      setError(!file ? 'Choose a file.' : !name.trim() ? 'Give the model a name.' : 'Confirm that you trust this file.')
      return
    }
    const notice = { kind: 'importing' as const, name: request.data.name, known: models.map((m) => m.id) }
    void run(async () => {
      saveNotice(notice)
      try {
        await modelRequest<{ id: string }>('/import', 'POST', request.data)
      } catch (error) {
        if (readNotice()?.kind === 'importing') saveNotice(null)
        throw error
      }
      setDone(true)
    })
  }

  if (done) {
    return (
      <div className="mt-3 flex flex-col gap-4">
        <p role="status" className="text-sm text-muted">
          {name.trim()} was imported.{' '}
          {import.meta.env.DEV
            ? 'The page reloads to show it; reload it yourself if it doesn’t.'
            : 'Reload the page to see it.'}
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={btnSecondary}>
            Close
          </button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-4 text-left">
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-medium">Weights file (.pt)</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void choose()} disabled={busy} className={btnSecondary}>
            {file ? 'Choose another' : 'Choose file'}
          </button>
          <p className="min-w-0 break-all text-sm text-muted" aria-live="polite">
            {file ? `${file.name} · ${formatBytes(file.bytes)}` : 'No file chosen'}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-name`} className="text-sm font-medium">
          Name
        </label>
        <input id={`${id}-name`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={inputField} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-base`} className="text-sm font-medium">
          Base model it was trained from
        </label>
        <select id={`${id}-base`} value={basedOn} onChange={(e) => setBasedOn(e.target.value)} className={inputField}>
          {bases.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-md border border-line bg-panel p-3 text-sm">
        <input
          type="checkbox"
          required
          checked={trusted}
          onChange={(e) => setTrusted(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 cursor-pointer accent-accent"
        />
        <span>A .pt file can run code on this computer when it is used. I trust where this file came from.</span>
      </label>
      {error && (
        <p role="alert" className="break-words text-sm text-danger-soft">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={btnSecondary}>
          Cancel
        </button>
        <button type="submit" disabled={busy || !file || !name.trim() || !trusted} className={btnPrimary}>
          {busy ? 'Working…' : 'Import'}
        </button>
      </div>
    </form>
  )
}
