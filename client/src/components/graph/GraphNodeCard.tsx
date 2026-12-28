import { Handle, Position, type NodeProps } from '@xyflow/react'
import { DIRECTORY_ACCESS_HINTS, DIRECTORY_ACCESS_LABELS } from '../../types'
import { ModelTypeBadge } from '../ModelTypeBadge'
import { SupportBadge } from '../SupportBadge'
import { CloseIcon, FolderIcon, ModelIcon } from '../icons'
import { useGraphNodeContext } from './GraphNodeContext'
import { NODE_WIDTH, type FlowNode } from './types'

// A model/directory node on the graph canvas. Dragging, selecting and connecting (via the two
// handles below) are all React Flow's own behavior — this component only renders the card.
export function GraphNodeCard({ id, data, selected }: NodeProps<FlowNode>) {
  const { resolve, onRemove } = useGraphNodeContext()
  const info = resolve(data)

  return (
    <div
      style={{ width: NODE_WIDTH }}
      className={`group flex overflow-hidden rounded-md border bg-panel shadow-lg ${
        selected ? 'border-accent-soft outline-2 outline-accent-soft' : 'border-line'
      }`}
    >
      <Handle type="target" position={Position.Left} />
      <span aria-hidden="true" className={`w-[3px] shrink-0 ${data.kind === 'model' ? 'bg-accent-soft/70' : 'bg-line-hover'}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1 px-2 py-1.5">
        <div className="flex items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-field text-muted">
            {data.kind === 'model' ? <ModelIcon width={16} height={16} /> : <FolderIcon width={16} height={16} />}
          </span>
          <p className="min-w-0 flex-1 truncate text-sm font-medium" title={info.label}>
            {info.label}
          </p>
          <button
            type="button"
            aria-label={`Remove ${info.label} from the graph`}
            onClick={(e) => {
              e.stopPropagation()
              onRemove(id)
            }}
            className="nodrag shrink-0 rounded p-0.5 text-faint opacity-0 transition-opacity hover:bg-danger/15 hover:text-danger-soft focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent-soft group-hover:opacity-100"
          >
            <CloseIcon width={12} height={12} />
          </button>
        </div>

        {data.kind === 'model' && info.model && (
          <div className="flex flex-wrap items-center gap-1 pl-10">
            <ModelTypeBadge type={info.model.type} />
            <SupportBadge support={info.model.support} />
          </div>
        )}
        {data.kind === 'directory' && info.access && (
          <div className="flex flex-wrap items-center gap-1 pl-10">
            <span
              title={DIRECTORY_ACCESS_HINTS[info.access]}
              className="shrink-0 rounded border border-line bg-field px-1.5 py-px text-xs text-muted"
            >
              {DIRECTORY_ACCESS_LABELS[info.access]}
            </span>
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}
