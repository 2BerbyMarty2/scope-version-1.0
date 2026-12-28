import { useId, useState, type FormEvent } from 'react'
import { renameRequest } from '@scope/shared/modelFilesSchema'
import { modelRequest } from '../../store/downloads'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { Model } from '@scope/shared/types'
import { Dialog } from '../ui/Dialog'
import { PencilIcon } from '../ui/icons'

export function RenameModel({ model }: { model: Model }) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  // Set in a built app, which doesn't reload by itself to show the new name.
  const [renamed, setRenamed] = useState('')

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btnSecondary}>
        <PencilIcon width={16} height={16} />
        Rename
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Rename model" locked={saving}>
        <RenameForm
          model={model}
          saving={saving}
          setSaving={setSaving}
          onClose={() => setOpen(false)}
          onRenamed={(name) => {
            setOpen(false)
            if (!import.meta.env.DEV) setRenamed(name)
          }}
        />
      </Dialog>
      {renamed && (
        <p role="status" className="w-full text-sm text-muted">
          Renamed to {renamed}. Reload the page to see it.
        </p>
      )}
    </>
  )
}

interface RenameFormProps {
  model: Model
  saving: boolean
  setSaving: (saving: boolean) => void
  onClose: () => void
  onRenamed: (name: string) => void
}

function RenameForm({ model, saving, setSaving, onClose, onRenamed }: RenameFormProps) {
  const [name, setName] = useState(model.name)
  const [error, setError] = useState('')
  const id = useId()

  async function submit(e: FormEvent) {
    e.preventDefault()
    const request = renameRequest.safeParse({ name })
    if (!request.success) {
      setError('Give the model a name of up to 60 characters.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await modelRequest('/' + encodeURIComponent(model.id), 'PATCH', request.data)
      onRenamed(request.data.name)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The model request failed.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          Name
        </label>
        <input id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={inputField} />
        <p className="text-xs text-muted">
          Its id and folder, models/{model.id}/, stay the same.
        </p>
      </div>
      {error && (
        <p role="alert" className="break-words text-sm text-danger-soft">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={saving} className={btnSecondary}>
          Cancel
        </button>
        <button type="submit" disabled={saving || !name.trim()} className={btnPrimary}>
          Save
        </button>
      </div>
    </form>
  )
}
