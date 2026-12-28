import { useState } from 'react'
import { useProjectsStore } from '../../store/projects'
import { btnPrimary, btnSecondary } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { ModelPicker } from '../models/ModelPicker'

interface AssignModelsDialogProps {
  open: boolean
  initialIds: string[]
  onClose: () => void
  onSave: (modelIds: string[]) => Promise<boolean>
}

export function AssignModelsDialog({ open, initialIds, onClose, onSave }: AssignModelsDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title="Assign models" size="lg">
      <AssignModelsForm initialIds={initialIds} onCancel={onClose} onSave={onSave} />
    </Dialog>
  )
}

function AssignModelsForm({
  initialIds,
  onCancel,
  onSave,
}: {
  initialIds: string[]
  onCancel: () => void
  onSave: (modelIds: string[]) => Promise<boolean>
}) {
  const [ids, setIds] = useState(initialIds)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setSaving(true)
    const saved = await onSave(ids)
    if (!saved) setError(useProjectsStore.getState().error)
    setSaving(false)
  }

  return (
    <div className="mt-2 flex flex-col gap-4">
      <p className="text-sm text-muted">Choose the models this project can use.</p>
      <ModelPicker selectedIds={ids} onChange={setIds} />
      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={btnSecondary}>
          Cancel
        </button>
        <button type="button" onClick={() => void save()} disabled={saving} className={btnPrimary}>
          Save
        </button>
      </div>
    </div>
  )
}
