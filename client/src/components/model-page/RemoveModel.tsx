import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { catalogIds, models } from '../../data/models'
import type { ModelUsage } from '@scope/shared/modelFilesSchema'
import { modelRequest, useDownloadsStore } from '../../store/downloads'
import { btnDanger, btnSecondary } from '../../styles'
import type { Model } from '@scope/shared/types'
import { Dialog } from '../ui/Dialog'
import { saveNotice } from '../models/modelNoticeStorage'
import { TrashIcon } from '../ui/icons'

export function RemoveModel({ model }: { model: Model }) {
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState(false)

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btnSecondary}>
        <TrashIcon width={16} height={16} />
        Remove
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Remove ${model.name}?`} locked={removing}>
        <RemoveForm model={model} removing={removing} setRemoving={setRemoving} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  )
}

interface RemoveFormProps {
  model: Model
  removing: boolean
  setRemoving: (removing: boolean) => void
  onClose: () => void
}

function RemoveForm({ model, removing, setRemoving, onClose }: RemoveFormProps) {
  const [usage, setUsage] = useState<ModelUsage | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const markRemoved = useDownloadsStore((s) => s.markRemoved)
  const navigate = useNavigate()
  const inCatalog = catalogIds.has(model.id)
  const basedOnThis = models.filter((m) => m.basedOn === model.id)

  useEffect(() => {
    let current = true
    setError('')
    modelRequest<ModelUsage>(`/${encodeURIComponent(model.id)}/usage`)
      .then((value) => current && setUsage(value))
      .catch((e: unknown) => current && setError(e instanceof Error ? e.message : 'The model request failed.'))
    return () => {
      current = false
    }
  }, [model.id, attempt])

  async function remove() {
    setRemoving(true)
    setError('')
    saveNotice({ kind: 'removed', id: model.id, name: model.name })
    try {
      await modelRequest('/' + encodeURIComponent(model.id), 'DELETE')
    } catch (e) {
      saveNotice(null)
      setError(e instanceof Error ? e.message : 'The model request failed.')
      setRemoving(false)
      return
    }
    setRemoving(false)
    onClose()
    markRemoved(model.id)
    // A model of your own leaves the library, so its page goes too.
    if (!inCatalog && import.meta.env.DEV) {
      const next = models.find((m) => m.id !== model.id)
      navigate(next ? `/models/${next.id}` : '/models', { replace: true })
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-4 text-sm">
      <p className="break-words text-muted">
        The folder <code className="rounded bg-field px-1.5 py-0.5 text-xs text-fg">models/{model.id}/</code> moves to the
        Trash. You can restore it from there.{' '}
        {inCatalog
          ? 'The model stays in the catalog, so it remains listed.'
          : 'This is not a catalog model, so it leaves the library.'}
      </p>

      {usage ? (
        <>
          <div>
            <p className="font-medium">
              {usage.projects.length === 0 ? 'No project uses it.' : 'Projects that use it'}
            </p>
            {usage.projects.length > 0 && (
              <ul className="mt-1 max-h-40 divide-y divide-line overflow-y-auto rounded-md border border-line bg-panel">
                {usage.projects.map((p) => (
                  <li key={p.id}>
                    <Link to={`/project/${p.id}`} className="block truncate px-3 py-2 hover:bg-white/5">
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p>
            {usage.runs === 0
              ? 'No training run started from it.'
              : `${usage.runs} training ${usage.runs === 1 ? 'run' : 'runs'} started from it. Runs not yet added to the library can't be added while it is gone.`}
          </p>
          {basedOnThis.length > 0 && (
            <p className="break-words text-muted">Models trained from it: {basedOnThis.map((m) => m.name).join(', ')}.</p>
          )}
          {usage.active && (
            <p className="text-danger-soft">A training run is using it now. Remove it after the run ends.</p>
          )}
        </>
      ) : (
        !error && (
          <p role="status" className="text-muted">
            Checking where it is used…
          </p>
        )
      )}

      {error && (
        <p role="alert" className="break-words text-danger-soft">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={removing} className={btnSecondary}>
          Cancel
        </button>
        {!usage && error ? (
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={btnSecondary}>
            Try again
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void remove()}
            disabled={!usage || usage.active || removing}
            className={btnDanger}
          >
            {removing ? 'Removing…' : 'Move to Trash'}
          </button>
        )}
      </div>
    </div>
  )
}
