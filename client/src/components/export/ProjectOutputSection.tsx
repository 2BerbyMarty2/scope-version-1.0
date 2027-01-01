import { useSearchParams } from 'react-router-dom'
import type { ExportProposal } from '@scope/shared/agentSchema'
import type { Project } from '@scope/shared/types'
import { effectiveOutputTools } from '@scope/shared/workflowSchema'
import { DatasetExport } from './DatasetExport'
import { DeliveryExport } from './DeliveryExport'

interface ProjectOutputSectionProps {
  project: Project
  proposal: ExportProposal | undefined
  onCloseProposal: () => void
  onStarted: () => void
}

type OutputMode = 'delivery' | 'dataset'

export function ProjectOutputSection({ project, proposal, onCloseProposal, onStarted }: ProjectOutputSectionProps) {
  const tools = effectiveOutputTools(project.workflow)
  const showDelivery = tools.organize || tools.processedImages || tools.annotations
  const showTrainingSplit = tools.trainingSplit || Boolean(proposal?.projectId === project.id)
  const both = showDelivery && showTrainingSplit

  const [params, setParams] = useSearchParams()
  const mode = params.get('mode')
  function setMode(next: OutputMode) {
    setParams({ mode: next })
  }

  if (!showDelivery && !showTrainingSplit) return null

  const activeMode: OutputMode = showTrainingSplit && (!showDelivery || mode === 'dataset') ? 'dataset' : 'delivery'

  return (
    <section aria-label="Export options" className="flex flex-col gap-4">
      {both && (
        <div role="group" aria-label="Export mode" className="flex items-center gap-1 text-xs">
          <button
            type="button"
            aria-pressed={activeMode === 'delivery'}
            onClick={() => setMode('delivery')}
            className={`cursor-pointer rounded-md px-2.5 py-1.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-soft ${
              activeMode === 'delivery'
                ? 'bg-field text-fg ring-1 ring-inset ring-line-hover'
                : 'text-muted hover:bg-field/60 hover:text-fg'
            }`}
          >
            Files &amp; labels
          </button>
          <button
            type="button"
            aria-pressed={activeMode === 'dataset'}
            onClick={() => setMode('dataset')}
            className={`cursor-pointer rounded-md px-2.5 py-1.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-soft ${
              activeMode === 'dataset'
                ? 'bg-field text-fg ring-1 ring-inset ring-line-hover'
                : 'text-muted hover:bg-field/60 hover:text-fg'
            }`}
          >
            Training dataset
          </button>
        </div>
      )}

      {showDelivery && (
        <div hidden={activeMode !== 'delivery'}>
          <DeliveryExport project={project} tools={tools} />
        </div>
      )}
      <DatasetExport
        enabled={showTrainingSplit}
        active={activeMode === 'dataset'}
        project={project}
        proposal={proposal}
        onClose={onCloseProposal}
        onStarted={onStarted}
      />
    </section>
  )
}
