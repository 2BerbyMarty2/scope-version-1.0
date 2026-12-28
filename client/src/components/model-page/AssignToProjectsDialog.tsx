import { useState } from 'react'
import { useProjectsStore } from '../../store/projects'
import type { Model } from '@scope/shared/types'
import { btnPrimary, btnSecondary } from '../../styles'
import { Dialog } from '../ui/Dialog'

interface AssignToProjectsDialogProps {
  open: boolean
  model: Model
  onClose: () => void
}

// The reverse of assigning models to a project: pick which projects use this model.
export function AssignToProjectsDialog({ open, model, onClose }: AssignToProjectsDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title="Assign to projects">
      <AssignForm model={model} onClose={onClose} />
    </Dialog>
  )
}

function AssignForm({ model, onClose }: { model: Model; onClose: () => void }) {
  const stored = useProjectsStore((s) => s.projects)
  const projects = [...stored].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const updateProject = useProjectsStore((s) => s.updateProject)
  const [selected, setSelected] = useState(() => new Set(projects.filter((p) => p.modelIds.includes(model.id)).map((p) => p.id)))

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setSaving(true)
    setError('')
    for (const project of projects) {
      const has = project.modelIds.includes(model.id)
      const wants = selected.has(project.id)
      if (has === wants) continue
      const saved = await updateProject(project.id, {
        modelIds: wants ? [...project.modelIds, model.id] : project.modelIds.filter((id) => id !== model.id),
      })
      if (!saved) {
        setError(useProjectsStore.getState().error)
        setSaving(false)
        return
      }
    }
    setSaving(false)
    onClose()
  }

  return (
    <div className="mt-2 flex flex-col gap-4">
      <p className="text-sm text-muted">Choose the projects that can use {model.name}.</p>

      {projects.length === 0 ? (
        <p className="rounded-md border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
          You have no projects yet. Create a project first, then assign models to it.
        </p>
      ) : (
        <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-md border border-line bg-panel">
          {projects.map((project) => (
            <li key={project.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-white/5 has-[:focus-visible]:bg-white/5">
                <input
                  type="checkbox"
                  checked={selected.has(project.id)}
                  onChange={() => toggle(project.id)}
                  className="size-4 shrink-0 cursor-pointer accent-accent"
                />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{project.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btnSecondary}>
          Cancel
        </button>
        {projects.length > 0 && (
          <button type="button" onClick={() => void save()} disabled={saving} className={btnPrimary}>
            Save
          </button>
        )}
      </div>
    </div>
  )
}
