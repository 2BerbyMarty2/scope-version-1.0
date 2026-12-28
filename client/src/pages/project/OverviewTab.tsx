import { useState } from 'react'
import type { ExportProposal } from '@scope/shared/agentSchema'
import { Dashboard } from '../../components/dashboard/Dashboard'
import { DatasetExport } from '../../components/export/DatasetExport'
import { ExportProposalBanner, useExportProposal } from '../../components/export/ExportProposalBanner'
import { ProjectDirectories } from '../../components/projects/ProjectDirectories'
import { ProjectModels } from '../../components/projects/ProjectModels'
import { useProject } from './useProject'

export function OverviewTab() {
  const project = useProject()
  const { proposal, refresh, dismiss } = useExportProposal(project.id)
  // The one being reviewed in the export form, which keeps its settings after the banner is gone.
  const [reviewing, setReviewing] = useState<ExportProposal>()

  return (
    <div className="flex flex-col gap-8">
      {proposal && (
        <ExportProposalBanner proposal={proposal} onReview={() => setReviewing({ ...proposal })}
          onDismiss={() => void dismiss(proposal.id)} />
      )}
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
      <ProjectModels project={project} />
      <ProjectDirectories project={project} />
      <DatasetExport key={project.id} project={project} proposal={reviewing?.projectId === project.id ? reviewing : undefined}
        onClose={() => setReviewing(undefined)} onStarted={() => void refresh()} />
    </div>
  )
}
