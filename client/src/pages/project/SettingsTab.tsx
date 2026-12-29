import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ExportProject } from '../../components/projects/ExportProject'
import { ProjectFormDialog } from '../../components/projects/ProjectFormDialog'
import { useProjectsStore } from '../../store/projects'
import { btnSecondary, inputField } from '../../styles'
import { useProject } from './useProject'

export function SettingsTab() {
  const project = useProject()
  const projects = useProjectsStore((s) => s.projects)
  const updateProject = useProjectsStore((s) => s.updateProject)
  const [editing, setEditing] = useState(false)
  const readable = project.directories.filter((d) => d.access !== 'write')

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Project settings</h1>
        <p className="mt-1 text-sm text-muted">These changes apply only to this project.</p>
      </div>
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
            {readable.length ? 'Automatically select this folder when opening Annotation & Preprocessing. Confirm folder access in the Images tab.' : 'Assign a directory with read access to choose a default.'}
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
        initialDirectories={project.directories} existingNames={projects.filter((p) => p.id !== project.id).map((p) => p.name)}
        onClose={() => setEditing(false)} onSubmit={async (changes) => {
          const saved = await updateProject(project.id, changes)
          if (saved) setEditing(false)
          return saved
        }} />
    </div>
  )
}
