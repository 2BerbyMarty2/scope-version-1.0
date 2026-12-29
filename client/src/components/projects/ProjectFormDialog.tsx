import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useDirectoryEditor } from '../../hooks/useDirectoryEditor'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import type { Project, ProjectDirectory } from '@scope/shared/types'
import type { ProjectInput } from '@scope/shared/projectSchema'
import {
  presetWorkflow,
  visibleProjectTabs,
  workflowUsesModels,
  type ProjectWorkflow,
} from '@scope/shared/workflowSchema'
import { useProjectsStore } from '../../store/projects'
import { Dialog } from '../ui/Dialog'
import { DirectoryEditor } from './DirectoryEditor'
import { ModelPicker } from '../models/ModelPicker'
import { WorkflowCustomizer, WorkflowPresetCards } from './WorkflowEditor'

interface ProjectFormDialogProps {
  mode: 'create' | 'edit'
  open: boolean
  initialName?: string
  initialMetadata?: Pick<Project, 'description' | 'purpose' | 'tags'>
  initialModelIds?: string[]
  initialDirectories?: ProjectDirectory[]
  initialWorkflow?: ProjectWorkflow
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
  initialWorkflow,
  existingNames,
  onClose,
  onSubmit,
}: ProjectFormDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title={mode === 'create' ? 'New project' : 'Edit project'} size="2xl" closeButton>
      <ProjectForm
        mode={mode}
        submitLabel={mode === 'create' ? 'Create project' : 'Save changes'}
        initialName={initialName}
        initialMetadata={initialMetadata}
        initialModelIds={initialModelIds}
        initialDirectories={initialDirectories}
        initialWorkflow={initialWorkflow}
        existingNames={existingNames}
        onCancel={onClose}
        onSubmit={onSubmit}
      />
    </Dialog>
  )
}

interface ProjectFormProps {
  mode: 'create' | 'edit'
  submitLabel: string
  initialName: string
  initialMetadata?: Pick<Project, 'description' | 'purpose' | 'tags'>
  initialModelIds: string[]
  initialDirectories: ProjectDirectory[]
  initialWorkflow?: ProjectWorkflow
  existingNames: string[]
  onCancel: () => void
  onSubmit: (input: ProjectInput) => Promise<boolean>
}

function ProjectForm({
  mode,
  submitLabel,
  initialName,
  initialMetadata,
  initialModelIds,
  initialDirectories,
  initialWorkflow,
  existingNames,
  onCancel,
  onSubmit,
}: ProjectFormProps) {
  const [name, setName] = useState(initialName)
  // New projects default to All tools; existing projects without a workflow stay on the legacy layout until the user opts in.
  const [workflow, setWorkflow] = useState<ProjectWorkflow | undefined>(() =>
    mode === 'create' ? (initialWorkflow ?? presetWorkflow('all')) : initialWorkflow,
  )
  const [customizing, setCustomizing] = useState(false)
  const [modelIds, setModelIds] = useState(initialModelIds)
  const [showModelsAnyway, setShowModelsAnyway] = useState(initialModelIds.length > 0)
  const directoryEditor = useDirectoryEditor(initialDirectories)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const workflowId = useId()
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const [hasDetails] = useState(() =>
    Boolean(initialMetadata?.description || initialMetadata?.purpose || initialMetadata?.tags?.length),
  )

  const usesModels = workflowUsesModels(workflow)
  const showModels = usesModels || showModelsAnyway
  const tabsPreview = visibleProjectTabs({ workflow })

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
      const payload: ProjectInput = {
        name: trimmed, modelIds, directories, tags,
        description: String(fields.get('description') ?? '').trim(),
        purpose: String(fields.get('purpose') ?? '').trim(),
        ...(workflow ? { workflow } : mode === 'edit' && initialWorkflow ? { workflow: null } : {}),
      }
      const saved = await onSubmit(payload)
      if (!saved) setSaveError(useProjectsStore.getState().error || 'Could not save the project.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-5 flex flex-col">
      <div className="-mx-6 grid grid-cols-1 border-t border-line md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5 p-6">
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

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <p id={workflowId} className="text-sm font-medium">What will you do?</p>
              <button
                type="button"
                aria-expanded={customizing}
                onClick={() => {
                  if (!workflow) setWorkflow(presetWorkflow('all'))
                  setCustomizing((open) => !open)
                }}
                className="text-xs font-medium text-accent-soft hover:underline"
              >
                {customizing ? 'Hide customize' : 'Customize'}
              </button>
            </div>
            <WorkflowPresetCards
              labelledBy={workflowId}
              value={workflow ? workflow.preset : 'legacy'}
              allowLegacy={mode === 'edit' && !initialWorkflow}
              onSelectPreset={(preset) => setWorkflow(presetWorkflow(preset))}
              onSelectLegacy={() => {
                setWorkflow(undefined)
                setCustomizing(false)
              }}
            />
            <p className="text-xs text-faint">
              Tabs: <span className="text-muted">{tabsPreview.map((tab) => tab.label).join(' · ')}</span>
            </p>
            {customizing && workflow && (
              <WorkflowCustomizer workflow={workflow} onChange={setWorkflow} compact />
            )}
          </div>

          <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">
              Folders
              <span className="ml-1.5 font-normal text-faint">optional</span>
            </legend>
            <DirectoryEditor editor={directoryEditor} />
            <p className="text-xs text-faint">Tick both to read images from a folder and save back to it.</p>
          </fieldset>

          {/* Closed unless there is something in it; the fields are submitted either way. */}
          <details open={hasDetails} className="group rounded-lg border border-line">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent-soft [&::-webkit-details-marker]:hidden">
              <span>
                <span aria-hidden="true" className="mr-1.5 inline-block text-faint transition-transform group-open:rotate-90">›</span>
                Description, purpose and tags
              </span>
              <span className="text-xs font-normal text-faint">optional</span>
            </summary>
            <div className="flex flex-col gap-4 border-t border-line p-3">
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
            </div>
          </details>
        </div>

        {/* The models column is as tall as the details column beside it (from md up): the fieldset is
            positioned inside this box instead of adding to its height, so the list of models fills
            the space and scrolls, rather than leaving the column short. The column is there for every
            workflow, so choosing one never changes the dialog's layout. */}
        <div className="relative min-w-0 border-t border-line p-6 md:min-h-96 md:border-l md:border-t-0">
          <fieldset className="flex min-w-0 flex-col gap-1.5 md:absolute md:inset-6">
            <legend className="float-left mb-1.5 flex w-full items-baseline justify-between text-sm font-medium">
              <span>
                Models
                <span className="ml-1.5 font-normal text-faint">optional</span>
              </span>
              <span className="text-xs font-normal text-faint" aria-live="polite">
                {modelIds.length === 0 ? 'None selected' : `${modelIds.length} selected`}
              </span>
            </legend>
            {showModels ? (
              <>
                <ModelPicker selectedIds={modelIds} onChange={setModelIds} fill showCount={false} />
                <p className="text-xs text-faint">You can change models and folders later.</p>
              </>
            ) : (
              <div className="clear-both flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line px-6 py-8 text-center md:min-h-0 md:flex-1">
                <p className="text-sm text-muted">This workflow doesn’t use models.</p>
                <button type="button" onClick={() => setShowModelsAnyway(true)} className="text-sm font-medium text-accent-soft hover:underline">
                  Choose models anyway
                </button>
              </div>
            )}
          </fieldset>
        </div>
      </div>

      {/* Stays at the bottom of the dialog while the form scrolls under it. */}
      <div className="sticky bottom-0 z-10 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-panel px-6 py-3.5">
        {saveError ? (
          <p role="alert" className="mr-auto text-sm text-danger-soft">{saveError}</p>
        ) : (
          <p className="mr-auto hidden text-xs text-faint sm:block">Only a name is required.</p>
        )}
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
