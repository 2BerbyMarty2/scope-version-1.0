import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { ExportProposal } from '@scope/shared/agentSchema'
import { ExportProposalBanner, useExportProposal } from '../../components/export/ExportProposalBanner'
import { ProjectOutputSection } from '../../components/export/ProjectOutputSection'
import { useFocusHeading } from '../../hooks/useFocusHeading'
import { usePageTitle } from '../../hooks/usePageTitle'
import { useProject } from './useProject'

export function OutputTab() {
  const project = useProject()
  usePageTitle(`Export · ${project.name}`)
  const heading = useFocusHeading(project.id)
  const [params, setParams] = useSearchParams()
  const { proposal, checked, failed, refresh, dismiss } = useExportProposal(project.id)
  const [reviewing, setReviewing] = useState<ExportProposal>()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [project.id])

  const requested = params.get('proposal')

  // Keep the reviewed settings stable if the agent proposes another export.
  useEffect(() => {
    if (!requested || proposal?.id !== requested) return
    setReviewing(proposal)
    setParams({ mode: 'dataset' }, { replace: true })
  }, [requested, proposal, setParams])

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header>
        <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight">Export</h1>
        <p className="mt-1 text-sm text-muted">Save a copy of your data. Your originals stay unchanged.</p>
      </header>
      {requested && failed && (
        <p role="alert" className="text-sm text-danger-soft">Could not load the proposal. <button type="button" className="underline" onClick={() => void refresh()}>Retry</button></p>
      )}
      {requested && !failed && checked && proposal?.id !== requested && (
        <p role="status" className="text-sm text-warn">This proposal has expired or is no longer available.</p>
      )}
      {proposal && proposal.id !== reviewing?.id && (
        <ExportProposalBanner
          proposal={proposal}
          onReview={() => setParams({ proposal: proposal.id })}
          onDismiss={() => void dismiss(proposal.id)}
        />
      )}
      <ProjectOutputSection
        key={project.id}
        project={project}
        proposal={reviewing?.projectId === project.id ? reviewing : undefined}
        onCloseProposal={() => setReviewing(undefined)}
        onStarted={() => void refresh()}
      />
    </div>
  )
}
