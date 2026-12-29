import { Link, Outlet, useMatch, useParams } from 'react-router-dom'
import { useProjectsStore } from '../store/projects'
import { btnSecondary } from '../styles'
import { ProjectHeader } from '../components/projects/ProjectHeader'
import { ArrowLeftIcon } from '../components/ui/icons'

// The shell around an opened project: a top bar with the project
// name and its tabs above the content. Each tab is a nested route (see
// App.tsx) rendered into the Outlet.
export function ProjectPage() {
  const { projectId } = useParams()
  const ready = useProjectsStore((s) => s.ready)
  const error = useProjectsStore((s) => s.error)
  const project = useProjectsStore((s) => s.projects.find((p) => p.id === projectId))
  // Annotation and Graph are canvases that use the whole window; the other tabs
  // keep the same readable width as the rest of the app.
  const annotation = useMatch('/project/:projectId/annotation')
  const graph = useMatch('/project/:projectId/graph')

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
    <div className="min-h-screen">
      <ProjectHeader project={project} />
      {/* Graph, and Annotation on a wide screen, fill the window below the h-14 bar; the other tabs scroll with the page. */}
      <main
        className={
          graph ? 'h-[calc(100dvh-3.5rem)] p-4'
            : annotation ? 'p-4 lg:h-[calc(100dvh-3.5rem)]'
            : 'mx-auto max-w-6xl px-6 py-8 md:px-10'
        }
      >
        <Outlet context={{ project }} />
      </main>
    </div>
  )
}
