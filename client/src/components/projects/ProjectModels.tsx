import { useState } from 'react'
import { models } from '../../data/models'
import { useProjectsStore } from '../../store/projects'
import type { Project } from '@scope/shared/types'
import { btnSecondary } from '../../styles'
import { AssignModelsDialog } from './AssignModelsDialog'
import { ModelRow } from '../models/ModelRow'
import { PlusIcon } from '../ui/icons'

// The models assigned to a project, shown on its Overview tab. The rows are the
// same ones as in the models library, so they open the model's page.
export function ProjectModels({ project }: { project: Project }) {
  const updateProject = useProjectsStore((s) => s.updateProject)
  const [assigning, setAssigning] = useState(false)

  const assigned = project.modelIds.flatMap((id) => models.find((m) => m.id === id) ?? [])
  const unsupported = assigned.filter((m) => m.support.status === 'unsupported').length

  return (
    <section id="project-models" aria-labelledby="project-models-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 id="project-models-heading" className="text-base font-semibold tracking-tight">
            Models
          </h2>
          <p className="text-sm text-muted">
            {assigned.length === 0
              ? 'No models assigned yet'
              : `${assigned.length} assigned${unsupported > 0 ? ` · ${unsupported} not supported yet` : ''}`}
          </p>
        </div>
        <button type="button" onClick={() => setAssigning(true)} className={btnSecondary}>
          <PlusIcon />
          Assign models
        </button>
      </div>

      {assigned.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
          Assign the models this project can use, such as detection, segmentation or classification models.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
          {assigned.map((model) => (
            <ModelRow key={model.id} model={model} />
          ))}
        </ul>
      )}

      <AssignModelsDialog
        open={assigning}
        initialIds={project.modelIds}
        onClose={() => setAssigning(false)}
        onSave={async (modelIds) => {
          const saved = await updateProject(project.id, { modelIds })
          if (saved) setAssigning(false)
          return saved
        }}
      />
    </section>
  )
}
