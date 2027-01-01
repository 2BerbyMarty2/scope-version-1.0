import { Link, useNavigate } from 'react-router-dom'
import { KaggleBrowser } from '../../components/data/KaggleBrowser'
import { ArrowLeftIcon } from '../../components/ui/icons'
import { useProject } from './useProject'

export function KagglePage() {
  const project = useProject()
  const navigate = useNavigate()

  return (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <Link
          to={`/project/${project.id}#project-data`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
        >
          <ArrowLeftIcon width={14} height={14} />
          Back to Overview
        </Link>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Browse Kaggle</h1>
          <p className="mt-1 text-sm text-muted">
            Download a pinned Kaggle dataset version straight into <strong className="text-fg">{project.name}</strong> for offline use.
          </p>
        </div>
      </div>

      <KaggleBrowser
        project={project}
        onStarted={() => navigate(`/project/${project.id}#project-data`)}
      />
    </div>
  )
}
