import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { projectStartPath } from '@scope/shared/workflowSchema'
import { models } from '../../data/models'
import type { Project } from '@scope/shared/types'
import { IconButton } from '../ui/IconButton'
import { SUPPORT_STYLES } from '../models/SupportBadge'
import { ArrowRightIcon, FolderIcon, ModelIcon, PencilIcon, TrashIcon } from '../ui/icons'

interface ProjectCardProps {
  project: Project
  onEdit: (project: Project) => void
  onDelete: (project: Project) => void
}

// How many of the project's models are named on the card; the rest are counted.
const MAX_CHIPS = 3

// The whole card opens the project. The project's name is the one real link for
// that (its ::after stretches over the card); the Edit and Delete buttons sit
// above it (z-10) so they still work on their own.
export function ProjectCard({ project, onEdit, onDelete }: ProjectCardProps) {
  const created = new Date(project.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })
  const count = project.modelIds.length
  const dirCount = project.directories.length
  // The same initial tile as the project's top bar, so the card and the project look like one thing.
  const initial = Array.from(project.name.trim())[0]?.toUpperCase() ?? '?'
  // Assigned models that are in the list (one that was removed from the catalog has nothing to show).
  const assigned = project.modelIds.flatMap((id) => models.find((m) => m.id === id) ?? [])
  const shown = assigned.slice(0, MAX_CHIPS)
  const more = assigned.length - shown.length

  return (
    <article className="group relative flex flex-col gap-4 rounded-lg border border-line bg-panel p-4 transition-colors hover:border-line-hover hover:bg-white/5 has-[a:focus-visible]:border-accent-soft">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-md bg-accent/20 text-lg font-semibold text-accent-soft"
        >
          {initial}
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <h3 className="truncate text-[15px] font-semibold leading-snug" title={project.name}>
            <Link to={projectStartPath(project)} className="after:absolute after:inset-0 focus-visible:outline-none">
              {project.name}
            </Link>
          </h3>
          <p className="mt-0.5 text-xs text-muted">Created {created}</p>
        </div>
        <div className="relative z-10 -mr-1.5 -mt-1 flex shrink-0 gap-0.5">
          <IconButton label={`Edit ${project.name}`} tooltip="Edit project" onClick={() => onEdit(project)}>
            <PencilIcon />
          </IconButton>
          <IconButton label={`Delete ${project.name}`} tooltip="Delete project" tone="danger" onClick={() => onDelete(project)}>
            <TrashIcon />
          </IconButton>
        </div>
      </div>

      <div className="mt-auto flex items-center gap-3 border-t border-line pt-3">
        {shown.length === 0 ? (
          <p className="min-w-0 flex-1 text-xs text-faint">{count === 0 ? 'No models assigned yet' : 'Its models are no longer available'}</p>
        ) : (
          <ul aria-label="Assigned models" className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {shown.map((m) => (
              <li
                key={m.id}
                className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded border border-line bg-field px-1.5 py-0.5 text-xs text-muted"
              >
                <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${SUPPORT_STYLES[m.support.status].dot}`} />
                <span className="truncate">{m.name}</span>
                <span className="sr-only">, {SUPPORT_STYLES[m.support.status].label}</span>
              </li>
            ))}
            {more > 0 && <li className="px-0.5 py-0.5 text-xs text-faint">+{more} more</li>}
          </ul>
        )}
        <div className="flex shrink-0 items-center gap-2.5 text-xs text-faint">
          {count > 0 && (
            <Count label={`${count} ${count === 1 ? 'model' : 'models'}`} n={count} icon={<ModelIcon width={14} height={14} />} />
          )}
          {dirCount > 0 && (
            <Count
              label={`${dirCount} ${dirCount === 1 ? 'directory' : 'directories'}`}
              n={dirCount}
              icon={<FolderIcon width={14} height={14} />}
            />
          )}
          <ArrowRightIcon
            width={16}
            height={16}
            className="transition-all group-hover:translate-x-0.5 group-hover:text-fg"
          />
        </div>
      </div>
    </article>
  )
}

// A small icon and number, such as the models or the directories assigned to the project.
function Count({ label, n, icon }: { label: string; n: number; icon: ReactNode }) {
  return (
    <span title={label} className="inline-flex items-center gap-1">
      {icon}
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}
