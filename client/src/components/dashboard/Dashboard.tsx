import { useEffect, useState } from 'react'
import { isTabVisible } from '@scope/shared/workflowSchema'
import { btnSecondary } from '../../styles'
import type { Project } from '@scope/shared/types'
import { CountsCard } from './CountsCard'
import { ExportCard } from './ExportCard'
import { RunsCards } from './RunsCards'

// The counts, latest export and training runs shown on a project's Overview tab.
export function Dashboard({ project }: { project: Project }) {
  return <Cards key={project.id} project={project} />
}

function Cards({ project }: { project: Project }) {
  const [version, setVersion] = useState(0)
  const refresh = () => setVersion((value) => value + 1)

  // Labels, exports and runs may have changed while the page was hidden.
  useEffect(() => {
    const look = () => { if (!document.hidden) setVersion((value) => value + 1) }
    document.addEventListener('visibilitychange', look)
    window.addEventListener('scope-exports-changed', look)
    return () => {
      document.removeEventListener('visibilitychange', look)
      window.removeEventListener('scope-exports-changed', look)
    }
  }, [])

  const showRuns = !project.workflow || isTabVisible(project, 'training') || isTabVisible(project, 'history')
  const showExports = !project.workflow || isTabVisible(project, 'output') || isTabVisible(project, 'training')

  return (
    <section aria-labelledby="dashboard-heading" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="dashboard-heading" className="text-base font-semibold tracking-tight">Dashboard</h2>
        <button type="button" onClick={refresh} className={btnSecondary} aria-label="Refresh dashboard">Refresh</button>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <CountsCard project={project} version={version} />
        {showExports && <ExportCard project={project} version={version} />}
        {showRuns && <RunsCards project={project} version={version} />}
      </div>
    </section>
  )
}
