import { BaseEdge, EdgeLabelRenderer, getBezierPath, useEdges, type EdgeProps } from '@xyflow/react'
import { CloseIcon } from '../ui/icons'
import { useGraphEdgeContext } from './GraphEdgeContext'
import { CONNECTION_KINDS, type ConnectionKind, type FlowEdge } from './types'

// A gentle bow through the midpoint, perpendicular to the line — used only when more than one
// connection runs between the same two nodes, so parallel connections don't collapse into one.
function bowedPath(sourceX: number, sourceY: number, targetX: number, targetY: number, bow: number) {
  const mx = (sourceX + targetX) / 2
  const my = (sourceY + targetY) / 2
  const dx = targetX - sourceX
  const dy = targetY - sourceY
  const len = Math.hypot(dx, dy) || 1
  const cx = mx + (-dy / len) * bow
  const cy = my + (dx / len) * bow
  return [`M ${sourceX} ${sourceY} Q ${cx} ${cy} ${targetX} ${targetY}`, cx, cy] as const
}

// A connection between two nodes: colored by its kind, with a small label pill when it has one.
// Selecting it (click, or Tab to it) shows a mini toolbar to change its kind or remove it —
// Delete/Backspace still works too, React Flow's own default.
export function GraphEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  data,
  markerEnd,
}: EdgeProps<FlowEdge>) {
  const { onRemove, onSetKind } = useGraphEdgeContext()
  const edges = useEdges<FlowEdge>()
  const kind = CONNECTION_KINDS.find((k) => k.value === data?.kind) ?? CONNECTION_KINDS[0]

  // Every edge connecting this same pair of nodes, regardless of direction, in a stable order —
  // so each one gets a different, consistent bow instead of them all drawing on top of each other.
  const parallel = edges.filter(
    (e) => (e.source === source && e.target === target) || (e.source === target && e.target === source),
  )
  const index = parallel.findIndex((e) => e.id === id)
  const bow = parallel.length > 1 ? (index - (parallel.length - 1) / 2) * 26 : 0

  const [edgePath, labelX, labelY] =
    bow === 0
      ? getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
      : bowedPath(sourceX, sourceY, targetX, targetY, bow)

  return (
    <>
      <BaseEdge id={id} path={edgePath} markerEnd={markerEnd} style={{ stroke: kind.color, strokeWidth: selected ? 2.5 : 2 }} />

      {selected ? (
        <EdgeLabelRenderer>
          <div
            style={{ position: 'absolute', pointerEvents: 'all', transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className="nodrag nopan flex items-center gap-1 rounded-full border border-line bg-canvas p-1 shadow-2xl"
          >
            <select
              value={kind.value}
              onChange={(e) => onSetKind(id, e.target.value as ConnectionKind)}
              aria-label="What this connection represents"
              className="cursor-pointer rounded-full bg-transparent px-1.5 py-0.5 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
            >
              {CONNECTION_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Remove this connection"
              onClick={() => onRemove(id)}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-faint transition-colors hover:bg-danger/15 hover:text-danger-soft"
            >
              <CloseIcon width={11} height={11} />
            </button>
          </div>
        </EdgeLabelRenderer>
      ) : (
        kind.value !== 'related' && (
          <EdgeLabelRenderer>
            <div
              style={{ position: 'absolute', transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
              className="pointer-events-none whitespace-nowrap rounded-full border border-line bg-canvas px-1.5 py-0.5 text-[10px] text-muted"
            >
              {kind.label}
            </div>
          </EdgeLabelRenderer>
        )
      )}
    </>
  )
}
