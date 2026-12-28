import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useProjectsStore } from '../../store/projects'
import type { Model } from '@scope/shared/types'
import { btnSecondary } from '../../styles'
import { PlusIcon } from '../ui/icons'
import { AssignToProjectsDialog } from './AssignToProjectsDialog'
import { Panel } from './Panel'

export function UsedBy({ model }: { model: Model }) {
  const projects = useProjectsStore((s) => s.projects)
  const [assigning, setAssigning] = useState(false)
  const used = projects.filter((p) => p.modelIds.includes(model.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <Panel
      id="model-used-by"
      title="Used by"
      flush
      action={
        <button type="button" onClick={() => setAssigning(true)} className={`${btnSecondary}`}>
          <PlusIcon />
          Assign to project
        </button>
      }
    >
      {used.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted">No project uses this model yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {used.map((project) => (
            <li key={project.id}>
              <Link
                to={`/project/${project.id}`}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-white/5"
              >
                <span className="min-w-0 truncate font-medium">{project.name}</span>
                <span className="shrink-0 text-xs text-muted">
                  Created {new Date(project.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <AssignToProjectsDialog open={assigning} model={model} onClose={() => setAssigning(false)} />
    </Panel>
  )
}
