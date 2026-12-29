import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { ExportProposal } from '@scope/shared/agentSchema'
import { effectiveOutputTools } from '@scope/shared/workflowSchema'
import { DatasetExport } from '../../components/export/DatasetExport'
import { DeliveryExport } from '../../components/export/DeliveryExport'
import { ExportProposalBanner, useExportProposal } from '../../components/export/ExportProposalBanner'
import { useProject } from './useProject'

export function OutputTab() {
  const project = useProject()
  const tools = effectiveOutputTools(project.workflow)
  const [searchParams, setSearchParams] = useSearchParams()
  const { proposal, refresh, dismiss } = useExportProposal(project.id)
  const [reviewing, setReviewing] = useState<ExportProposal>()

  const requestedProposal = searchParams.get('proposal')
  useEffect(() => {
    if (!requestedProposal || !proposal || proposal.id !== requestedProposal) return
    setReviewing({ ...proposal })
    setSearchParams({}, { replace: true })
  }, [requestedProposal, proposal, setSearchParams])

  const showDelivery = tools.organize || tools.processedImages || tools.annotations
  const showTrainingSplit = tools.trainingSplit || Boolean(reviewing?.projectId === project.id)

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Output</h1>
        <p className="mt-1 text-sm text-muted">
          Organize and export images, labels or training datasets without touching your originals.
        </p>
      </div>

      {proposal && (
        <ExportProposalBanner
          proposal={proposal}
          onReview={() => setReviewing({ ...proposal })}
          onDismiss={() => void dismiss(proposal.id)}
        />
      )}

      {showDelivery && <DeliveryExport key={`${project.id}:delivery`} project={project} tools={tools} />}

      {showTrainingSplit && (
        <DatasetExport
          key={`${project.id}:dataset`}
          project={project}
          proposal={reviewing?.projectId === project.id ? reviewing : undefined}
          onClose={() => setReviewing(undefined)}
          onStarted={() => void refresh()}
        />
      )}
    </div>
  )
}
