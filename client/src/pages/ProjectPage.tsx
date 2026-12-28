import { useState } from 'react'
import { Link, Outlet, useParams } from 'react-router-dom'
import { useProjectsStore } from '../store/projects'
import { useSettings } from '../store/settings'
import { btnSecondary } from '../styles'
import { ProjectSidebar } from '../components/projects/ProjectSidebar'
import { ArrowLeftIcon } from '../components/ui/icons'

// The shell around an opened project: a collapsible sidebar with the project
// name and its tabs beside the content. Each tab is a nested route (see
// App.tsx) rendered into the Outlet.
export function ProjectPage() {
  const { projectId } = useParams()
  const ready = useProjectsStore((s) => s.ready)
  const error = useProjectsStore((s) => s.error)
  const project = useProjectsStore((s) => s.projects.find((p) => p.id === projectId))
  const [collapsed, setCollapsed] = useState(() => !useSettings.getState().expandSidebar)

  if (!ready) return <p className="p-6 text-sm text-muted">{error ? 'Project storage is unavailable.' : 'Loading project…'}</p>

  if (!project) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-base font-semibold">Project not found</h1>
        <p className="text-sm text-muted">It may have been deleted.</p>
        <Link to="/" className={`${btnSecondary} mt-2`}>
          <ArrowLeftIcon />
          Back to projects
        </Link>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <ProjectSidebar project={project} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <main className="min-w-0 flex-1 px-6 py-8 md:px-10">
        <Outlet context={{ project }} />
      </main>
    </div>
  )
}
