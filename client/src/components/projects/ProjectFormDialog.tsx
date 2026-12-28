import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useDirectoryEditor } from '../../hooks/useDirectoryEditor'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { Project, ProjectDirectory } from '@scope/shared/types'
import type { ProjectInput } from '@scope/shared/projectSchema'
import { useProjectsStore } from '../../store/projects'
import { Dialog } from '../ui/Dialog'
import { DirectoryEditor } from './DirectoryEditor'
import { ModelPicker } from '../models/ModelPicker'

interface ProjectFormDialogProps {
  mode: 'create' | 'edit'
  open: boolean
  initialName?: string
  initialMetadata?: Pick<Project, 'description' | 'purpose' | 'tags'>
  initialModelIds?: string[]
  initialDirectories?: ProjectDirectory[]
  // Names of the other projects, for the duplicate-name check.
  existingNames: string[]
  onClose: () => void
  onSubmit: (input: ProjectInput) => Promise<boolean>
}

// The same form creates and edits a project; only the title, the starting values
// and the submit button's label differ.
export function ProjectFormDialog({
  mode,
  open,
  initialName = '',
  initialMetadata,
  initialModelIds = [],
  initialDirectories = [],
  existingNames,
  onClose,
  onSubmit,
}: ProjectFormDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={mode === 'create' ? 'New project' : 'Edit project'} size="xl">
      <ProjectForm
        submitLabel={mode === 'create' ? 'Create project' : 'Save changes'}
        initialName={initialName}
        initialMetadata={initialMetadata}
        initialModelIds={initialModelIds}
        initialDirectories={initialDirectories}
        existingNames={existingNames}
        onCancel={onClose}
        onSubmit={onSubmit}
      />
    </Dialog>
  )
}

interface ProjectFormProps {
  submitLabel: string
  initialName: string
  initialMetadata?: Pick<Project, 'description' | 'purpose' | 'tags'>
  initialModelIds: string[]
  initialDirectories: ProjectDirectory[]
  existingNames: string[]
  onCancel: () => void
  onSubmit: (input: ProjectInput) => Promise<boolean>
}

function ProjectForm({
  submitLabel,
  initialName,
  initialMetadata,
  initialModelIds,
  initialDirectories,
  existingNames,
  onCancel,
  onSubmit,
}: ProjectFormProps) {
  const [name, setName] = useState(initialName)
  const [modelIds, setModelIds] = useState(initialModelIds)
  const directoryEditor = useDirectoryEditor(initialDirectories)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Give your project a name.')
      return
    }
    if (existingNames.some((n) => n.toLowerCase() === trimmed.toLowerCase())) {
      setError('A project with this name already exists.')
      return
    }
    // A directory path that was typed but not added yet is added here; an invalid one stops the save.
    const directories = directoryEditor.finish()
    if (!directories) return
    const fields = new FormData(e.currentTarget)
    const tags = [...new Set(String(fields.get('tags') ?? '').split(',').map((tag) => tag.trim()).filter(Boolean))]
    setSaving(true)
    setSaveError('')
    try {
      const saved = await onSubmit({
        name: trimmed, modelIds, directories, tags,
        description: String(fields.get('description') ?? '').trim(),
        purpose: String(fields.get('purpose') ?? '').trim(),
      })
      if (!saved) setSaveError(useProjectsStore.getState().error || 'Could not save the project.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <Field id="project-name" label="Name">
            <input
              id="project-name"
              type="text"
              value={name}
              maxLength={60}
              placeholder="e.g. Tea leaf detection"
              onChange={(e) => {
                setName(e.target.value)
                setError(null)
              }}
              aria-invalid={error !== null}
              aria-describedby={error ? errorId : undefined}
              className={inputField}
            />
            {error && (
              <p id={errorId} role="alert" className="text-sm text-danger-soft">
                {error}
              </p>
            )}
          </Field>

          <Field id="project-description" label="Description" optional>
            <textarea
              id="project-description"
              name="description"
              defaultValue={initialMetadata?.description}
              maxLength={2000}
              rows={3}
              placeholder="What is this project about?"
              className={`${inputField} resize-none`}
            />
          </Field>

          <Field id="project-purpose" label="Purpose" optional>
            <input
              id="project-purpose"
              name="purpose"
              defaultValue={initialMetadata?.purpose}
              maxLength={300}
              type="text"
              placeholder="e.g. Detect diseased leaves on tea plants"
              className={inputField}
            />
          </Field>

          <Field id="project-tags" label="Tags" optional>
            <input
              id="project-tags"
              name="tags"
              defaultValue={initialMetadata?.tags?.join(', ')}
              maxLength={600}
              type="text"
              placeholder="Comma-separated, e.g. leaves, agriculture"
              className={inputField}
            />
          </Field>

          <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">
              Directories
              <span className="ml-1.5 font-normal text-faint">optional</span>
            </legend>
            <DirectoryEditor editor={directoryEditor} />
            <p className="text-xs text-faint">
              Add directories the project can take data from or save to. You can change this later.
            </p>
          </fieldset>
        </div>

        {/* The models column is as tall as the details column beside it (from md up): the fieldset is
            positioned inside this box instead of adding to its height, so the list of models fills
            the space and scrolls, rather than leaving the column short. */}
        <div className="relative min-w-0 md:min-h-96">
          <fieldset className="flex min-w-0 flex-col gap-1.5 md:absolute md:inset-0">
            <legend className="mb-1.5 text-sm font-medium">
              Models
              <span className="ml-1.5 font-normal text-faint">optional</span>
            </legend>
            <ModelPicker selectedIds={modelIds} onChange={setModelIds} fill />
            <p className="text-xs text-faint">Choose the models this project can use. You can change this later.</p>
          </fieldset>
        </div>
      </div>

      {saveError && <p role="alert" className="text-sm text-danger-soft">{saveError}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={btnSecondary}>
          Cancel
        </button>
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}

function Field({ id, label, optional, children }: { id: string; label: string; optional?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
        {optional && <span className="ml-1.5 font-normal text-faint">optional</span>}
      </label>
      {children}
    </div>
  )
}
