import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { isTabVisible, workflowUsesModels } from '@scope/shared/workflowSchema'
import { Dashboard } from '../../components/dashboard/Dashboard'
import { ProjectDataSection } from '../../components/data/ProjectDataSection'
import { ExportProposalBanner, useExportProposal } from '../../components/export/ExportProposalBanner'
import { ActiveJobsCard } from '../../components/projects/ActiveJobsCard'
import { ProjectModels } from '../../components/projects/ProjectModels'
import { WorkflowStepsCard } from '../../components/projects/WorkflowStepsCard'
import { btnSecondary } from '../../styles'
import { useProject } from './useProject'

export function OverviewTab() {
  const project = useProject()
  const location = useLocation()
  const navigate = useNavigate()
  const { proposal, dismiss } = useExportProposal(project.id)
  const hiddenTab = (location.state as { hiddenTab?: string } | null)?.hiddenTab
  const [dismissedHidden, setDismissedHidden] = useState(false)

  useEffect(() => {
    const id = location.hash.replace(/^#/, '')
    if (!id) return
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }, [location.hash])

  const showData = !project.workflow || isTabVisible(project, 'data')
  const showOutput = !project.workflow || isTabVisible(project, 'output')
  const showModels = workflowUsesModels(project.workflow) || project.modelIds.length > 0

  const sections = [
    { id: 'project-status', label: 'Status' },
    ...(showData ? [{ id: 'project-data', label: 'Data' }] : []),
    ...(showModels ? [{ id: 'project-models', label: 'Models' }] : []),
    ...(showOutput ? [{ id: 'project-output', label: 'Export' }] : []),
  ]

  function jumpTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Page header: project metadata + quick section jumps */}
      <header className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-2">
          <h1 className="break-words text-xl font-semibold tracking-tight">{project.name}</h1>
          {project.description && (
            <p className="max-w-2xl whitespace-pre-wrap break-words text-sm text-muted">{project.description}</p>
          )}
          {(project.purpose || !!project.tags?.length) && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
              {project.purpose && (
                <span className="text-muted">
                  <strong className="font-medium text-fg">Purpose:</strong> {project.purpose}
                </span>
              )}
              {project.purpose && !!project.tags?.length && <span aria-hidden="true" className="text-line-hover">·</span>}
              {!!project.tags?.length && (
                <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
                  {project.tags.map((tag) => (
                    <li key={tag} className="rounded-md border border-line bg-field px-2 py-0.5 text-[11px] text-muted">
                      {tag}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <nav aria-label="Jump to section" className="flex shrink-0 flex-wrap items-center gap-1">
          {sections.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => jumpTo(section.id)}
              className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-field hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
            >
              {section.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Contextual alerts & live background jobs */}
      {(hiddenTab && !dismissedHidden) || (showOutput && proposal) ? (
        <div className="flex flex-col gap-3">
          {hiddenTab && !dismissedHidden && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/40 bg-panel p-4 text-sm">
              <p className="text-muted">
                <strong className="text-fg">{hiddenTab}</strong> is hidden in this project’s workflow. Your saved work is still intact.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/project/${project.id}/settings#workflow-tabs`} className={btnSecondary}>
                  Open Workflow &amp; tabs
                </Link>
                <button type="button" onClick={() => setDismissedHidden(true)} className={btnSecondary}>
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {showOutput && proposal && (
            <ExportProposalBanner
              proposal={proposal}
              onReview={() => navigate(`/project/${project.id}/output?proposal=${encodeURIComponent(proposal.id)}`)}
              onDismiss={() => void dismiss(proposal.id)}
            />
          )}
        </div>
      ) : null}

      <ActiveJobsCard project={project} />

      {/* 1. Status & Progress */}
      <div id="project-status" className="flex flex-col gap-6">
        <WorkflowStepsCard project={project} />
        <Dashboard project={project} />
      </div>

      {/* 2. Data & Directories */}
      {showData && (
        <div className="border-t border-line pt-8">
          <ProjectDataSection project={project} />
        </div>
      )}

      {/* 3. Models */}
      {showModels && (
        <div className="border-t border-line pt-8">
          <ProjectModels project={project} />
        </div>
      )}
    </div>
  )
}
