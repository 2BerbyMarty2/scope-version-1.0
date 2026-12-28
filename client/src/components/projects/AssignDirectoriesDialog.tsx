import { useState } from 'react'
import { useDirectoryEditor } from '../../hooks/useDirectoryEditor'
import { useProjectsStore } from '../../store/projects'
import { btnPrimary, btnSecondary } from '../../styles'
import type { ProjectDirectory } from '@scope/shared/types'
import { DirectoryEditor } from './DirectoryEditor'
import { Dialog } from '../ui/Dialog'

interface AssignDirectoriesDialogProps {
  open: boolean
  initial: ProjectDirectory[]
  onClose: () => void
  onSave: (directories: ProjectDirectory[]) => Promise<boolean>
}

export function AssignDirectoriesDialog({ open, initial, onClose, onSave }: AssignDirectoriesDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title="Assign directories" size="lg">
      <AssignDirectoriesForm initial={initial} onCancel={onClose} onSave={onSave} />
    </Dialog>
  )
}

function AssignDirectoriesForm({
  initial,
  onCancel,
  onSave,
}: {
  initial: ProjectDirectory[]
  onCancel: () => void
  onSave: (directories: ProjectDirectory[]) => Promise<boolean>
}) {
  const editor = useDirectoryEditor(initial)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    const directories = editor.finish()
    if (!directories) return
    setSaving(true)
    const saved = await onSave(directories)
    if (!saved) setError(useProjectsStore.getState().error)
    setSaving(false)
  }

  return (
    <div className="mt-2 flex flex-col gap-4">
      <p className="text-sm text-muted">Choose the directories this project can take data from or save to.</p>
      <DirectoryEditor editor={editor} />
      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={btnSecondary}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()} disabled={saving} className={btnPrimary}
        >
          Save
        </button>
      </div>
    </div>
  )
}
