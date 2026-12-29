import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import type { ExportProposal } from '@scope/shared/agentSchema'
import { isTabVisible, workflowUsesModels } from '@scope/shared/workflowSchema'
import { Dashboard } from '../../components/dashboard/Dashboard'
import { DatasetExport } from '../../components/export/DatasetExport'
import { ExportProposalBanner, useExportProposal } from '../../components/export/ExportProposalBanner'
import { ActiveJobsCard } from '../../components/projects/ActiveJobsCard'
import { ProjectDirectories } from '../../components/projects/ProjectDirectories'
import { ProjectModels } from '../../components/projects/ProjectModels'
import { WorkflowStepsCard } from '../../components/projects/WorkflowStepsCard'
import { btnSecondary } from '../../styles'
import { useProject } from './useProject'

export function OverviewTab() {
  const project = useProject()
  const location = useLocation()
  const navigate = useNavigate()
  const { proposal, refresh, dismiss } = useExportProposal(project.id)
  // The one being reviewed in the export form, which keeps its settings after the banner is gone.
  const [reviewing, setReviewing] = useState<ExportProposal>()
  const hiddenTab = (location.state as { hiddenTab?: string } | null)?.hiddenTab
  const [dismissedHidden, setDismissedHidden] = useState(false)

  // Legacy projects (no workflow) keep DatasetExport right on Overview.
  // Configured projects show DatasetExport on the Output tab instead so there are never two copies,
  // unless an agent proposal is being reviewed while Output (or its training split) is hidden.
  const outputHostsDatasetExport = Boolean(project.workflow && isTabVisible(project, 'output') && project.workflow.outputTools.trainingSplit)
  const showOverviewDatasetExport = !project.workflow || (!outputHostsDatasetExport && Boolean(reviewing?.projectId === project.id))
  const showModels = workflowUsesModels(project.workflow) || project.modelIds.length > 0

  return (
    <div className="flex flex-col gap-8">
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

      <ActiveJobsCard project={project} />

      {proposal && (
        <ExportProposalBanner
          proposal={proposal}
          onReview={() => {
            if (outputHostsDatasetExport) {
              navigate(`/project/${project.id}/output?proposal=${encodeURIComponent(proposal.id)}`)
            } else {
              setReviewing({ ...proposal })
            }
          }}
          onDismiss={() => void dismiss(proposal.id)}
        />
      )}

      <WorkflowStepsCard project={project} />

      {(project.description || project.purpose || !!project.tags?.length) && (
        <section aria-label="Project details" className="space-y-3 rounded-lg border border-line bg-panel p-4">
          <h2 className="text-base font-semibold">Project details</h2>
          {project.description && <p className="whitespace-pre-wrap break-words text-sm text-muted">{project.description}</p>}
          {project.purpose && <p className="break-words text-sm text-muted"><strong className="text-fg">Purpose</strong> {project.purpose}</p>}
          {!!project.tags?.length && (
            <ul aria-label="Tags" className="flex flex-wrap gap-2">
              {project.tags.map((tag) => <li key={tag} className="rounded-md bg-field px-2 py-1 text-xs text-muted">{tag}</li>)}
            </ul>
          )}
        </section>
      )}

      <Dashboard project={project} />
      {showModels && <ProjectModels project={project} />}
      <ProjectDirectories project={project} />
      {showOverviewDatasetExport && (
        <DatasetExport
          key={project.id}
          project={project}
          proposal={reviewing?.projectId === project.id ? reviewing : undefined}
          onClose={() => setReviewing(undefined)}
          onStarted={() => void refresh()}
        />
      )}
    </div>
  )
}
