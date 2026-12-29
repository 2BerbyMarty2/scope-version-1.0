import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { presetWorkflow, type ProjectWorkflow } from '@scope/shared/workflowSchema'
import { ExportProject } from '../../components/projects/ExportProject'
import { ProjectFormDialog } from '../../components/projects/ProjectFormDialog'
import { WorkflowCustomizer, WorkflowPresetSelect } from '../../components/projects/WorkflowEditor'
import { useProjectsStore } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { useProject } from './useProject'

export function SettingsTab() {
  const project = useProject()
  const projects = useProjectsStore((s) => s.projects)
  const updateProject = useProjectsStore((s) => s.updateProject)
  const [editing, setEditing] = useState(false)
  const readable = project.directories.filter((d) => d.access !== 'write')

  // Local draft for Workflow & tabs so Cancel discards pending changes cleanly.
  const [draft, setDraft] = useState<ProjectWorkflow | undefined>(project.workflow)
  const [savingWorkflow, setSavingWorkflow] = useState(false)
  const [workflowStatus, setWorkflowStatus] = useState('')
  const presetId = useId()

  useEffect(() => {
    setDraft(project.workflow)
  }, [project.id, project.workflow])

  const workflowDirty = JSON.stringify(draft ?? null) !== JSON.stringify(project.workflow ?? null)

  async function saveWorkflow() {
    if (!draft || savingWorkflow) return
    setSavingWorkflow(true)
    setWorkflowStatus('')
    const saved = await updateProject(project.id, { workflow: draft })
    setSavingWorkflow(false)
    setWorkflowStatus(saved ? 'Workflow settings saved.' : 'Could not save workflow settings.')
  }

  function restorePreset() {
    if (!draft) return
    const target = draft.preset === 'custom' ? (project.workflow?.preset && project.workflow.preset !== 'custom' ? project.workflow.preset : 'all') : draft.preset
    setDraft(presetWorkflow(target))
    setWorkflowStatus('')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Project settings</h1>
        <p className="mt-1 text-sm text-muted">These changes apply only to this project.</p>
      </div>

      <section id="workflow-tabs" aria-labelledby="workflow-tabs-heading" className="rounded-lg border border-line bg-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="workflow-tabs-heading" className="text-sm font-semibold">Workflow &amp; tabs</h2>
            <p className="mt-1 text-sm text-muted">
              Choose which tabs, tools and guided steps this project shows. Changing this never cancels jobs or deletes saved work.
            </p>
          </div>
          <div className="w-full sm:w-56">
            <label htmlFor={presetId} className="sr-only">Workflow preset</label>
            <WorkflowPresetSelect
              id={presetId}
              value={draft ? draft.preset : 'legacy'}
              allowLegacy={!project.workflow}
              onSelectPreset={(preset) => {
                setDraft(presetWorkflow(preset))
                setWorkflowStatus('')
              }}
              onSelectLegacy={() => {
                setDraft(undefined)
                setWorkflowStatus('')
              }}
            />
          </div>
        </div>

        {!draft ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-field p-4">
            <p className="max-w-lg text-sm text-muted">
              This project uses the classic six-tab layout with dataset export on Overview. Pick a preset above or enable configurable tabs to customize it.
            </p>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                setDraft(presetWorkflow('all'))
                setWorkflowStatus('')
              }}
            >
              Configure workflow &amp; tabs
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <WorkflowCustomizer
              workflow={draft}
              onChange={(next) => {
                setDraft(next)
                setWorkflowStatus('')
              }}
              baseline={project.workflow}
            />
            {workflowStatus && (
              <p role="status" className="text-sm text-muted">{workflowStatus}</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <button
                type="button"
                className={btnSecondary}
                onClick={restorePreset}
              >
                Restore preset
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!workflowDirty || savingWorkflow}
                  className={btnSecondary}
                  onClick={() => {
                    setDraft(project.workflow)
                    setWorkflowStatus('')
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!workflowDirty || savingWorkflow}
                  className={btnPrimary}
                  onClick={() => void saveWorkflow()}
                >
                  {savingWorkflow ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="divide-y divide-line rounded-lg border border-line bg-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{project.name}</h2>
            <p className="mt-1 text-sm text-muted">Change the name, description, purpose and tags.</p>
          </div>
          <button type="button" className={btnSecondary} onClick={() => setEditing(true)}>Edit project</button>
        </div>
        <div className="p-5">
          <label htmlFor="image-directory" className="text-sm font-semibold">Default image directory</label>
          <p className="mt-1 mb-3 text-sm text-muted">
            {readable.length ? 'Automatically select this folder when opening the editor. Confirm folder access in the Images tab.' : 'Assign a directory with read access to choose a default.'}
          </p>
          <select id="image-directory" className={`${inputField} w-full truncate disabled:opacity-50`}
            disabled={!readable.length} value={project.defaultImageDirectoryId ?? ''}
            onChange={(e) => updateProject(project.id, { defaultImageDirectoryId: e.target.value || null })}>
            <option value="">Choose each time</option>
            {readable.map((d) => <option key={d.id} value={d.id}>{d.path}</option>)}
          </select>
        </div>
        <ExportProject project={project} />
      </div>
      <Link className="text-sm text-accent-soft hover:underline" to="/settings">Open app settings</Link>
      <ProjectFormDialog mode="edit" open={editing} initialName={project.name} initialMetadata={project} initialModelIds={project.modelIds}
        initialDirectories={project.directories} initialWorkflow={project.workflow}
        existingNames={projects.filter((p) => p.id !== project.id).map((p) => p.name)}
        onClose={() => setEditing(false)} onSubmit={async (changes) => {
          const saved = await updateProject(project.id, changes)
          if (saved) setEditing(false)
          return saved
        }} />
    </div>
  )
}
