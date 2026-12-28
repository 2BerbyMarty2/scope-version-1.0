import '@xyflow/react/dist/style.css'
import './graph-theme.css'
import { useSettings } from '../../store/settings'

import { useEffect, type DragEvent, type ReactNode } from 'react'
import {
  Background,
  BackgroundVariant,
  MarkerType,
  Panel,
  ReactFlow,
  useReactFlow,
  useViewport,
  type Connection,
  type OnConnect,
  type OnEdgesChange,
  type OnNodesChange,
  type Viewport,
} from '@xyflow/react'
import { FitIcon, ZoomInIcon, ZoomOutIcon } from '../ui/icons'
import { GraphEdge } from './GraphEdge'
import { GraphEdgeContext } from './GraphEdgeContext'
import { GraphNodeCard } from './GraphNodeCard'
import { GraphNodeContext } from './GraphNodeContext'
import {
  NODE_WIDTH,
  type ConnectionKind,
  type FlowEdge,
  type FlowNode,
  type GraphNodeData,
  type GraphNodeKind,
  type ResolvedGraphNode,
} from './types'

// Stable references — React Flow warns (and can misbehave) if these are recreated every render.
const nodeTypes = { graphNode: GraphNodeCard }
const edgeTypes = { graphEdge: GraphEdge }
const defaultEdgeOptions = {
  type: 'graphEdge',
  markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--color-line-hover)', width: 16, height: 16 },
}

interface GraphCanvasProps {
  nodes: FlowNode[]
  edges: FlowEdge[]
  onNodesChange: OnNodesChange<FlowNode>
  onEdgesChange: OnEdgesChange<FlowEdge>
  onConnect: OnConnect
  viewport: Viewport
  // Bumped whenever the viewport should be imperatively re-applied — switching flows, Arrange,
  // or Clear — without fighting the user's own live panning/zooming the rest of the time.
  viewResetToken: number
  onViewportChange: (viewport: Viewport) => void
  resolve: (data: GraphNodeData) => ResolvedGraphNode
  onRemoveNode: (id: string) => void
  onReassignNode: (id: string, refId: string) => void
  onRemoveEdge: (id: string) => void
  onSetEdgeKind: (id: string, kind: ConnectionKind) => void
  onDropItem: (kind: GraphNodeKind, refId: string, x: number, y: number) => void
  // The flow bar and ribbon, positioned via React Flow's own <Panel>, which must live inside
  // <ReactFlow> to place itself correctly.
  children?: ReactNode
}

// The bordered canvas: a dotted-grid, pannable/zoomable React Flow instance holding draggable,
// connectable nodes. Dragging a chip from the ribbon and dropping it here adds a node at the
// drop point; dragging from a node's handle to another connects them; Delete/Backspace removes
// whatever's selected — all React Flow's own behavior, not hand-rolled.
export function GraphCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onConnect,
  viewport,
  viewResetToken,
  onViewportChange,
  resolve,
  onRemoveNode,
  onReassignNode,
  onRemoveEdge,
  onSetEdgeKind,
  onDropItem,
  children,
}: GraphCanvasProps) {
  const { screenToFlowPosition, setViewport, zoomIn, zoomOut, fitView } = useReactFlow()
  const { zoom } = useViewport()
  const gridSize = useSettings((s) => s.gridSize)
  const snapToGrid = useSettings((s) => s.snapToGrid)
  const reduceMotion = useSettings((s) => s.reduceMotion)

  // Only a model can connect to a directory (or vice versa) — not two of the same kind. React
  // Flow shows this live (a red/green hint) while a connection is being dragged.
  function isValidConnection(candidate: FlowEdge | Connection) {
    const sourceNode = nodes.find((n) => n.id === candidate.source)
    const targetNode = nodes.find((n) => n.id === candidate.target)
    return !!sourceNode && !!targetNode && sourceNode.data.kind !== targetNode.data.kind
  }

  useEffect(() => {
    setViewport(viewport, { duration: reduceMotion ? 0 : 200 })
    // Deliberately keyed only on the token, not on `viewport` itself — reading the latest
    // `viewport` prop here without re-running on every change of it (which would otherwise
    // reset the view on every pan/zoom the user does).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewResetToken])

  function handleDrop(e: DragEvent) {
    e.preventDefault()
    const raw = e.dataTransfer.getData('application/json')
    if (!raw) return
    try {
      const { kind, refId } = JSON.parse(raw) as { kind: GraphNodeKind; refId: string }
      const point = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      onDropItem(kind, refId, point.x - NODE_WIDTH / 2, point.y - 24)
    } catch {
      // Not one of the ribbon's chips (e.g. a stray drag from elsewhere) — ignore it.
    }
  }

  return (
    <GraphNodeContext.Provider value={{ resolve, onRemove: onRemoveNode, onReassign: onReassignNode }}>
      <GraphEdgeContext.Provider value={{ onRemove: onRemoveEdge, onSetKind: onSetEdgeKind }}>
        <ReactFlow
          snapToGrid={snapToGrid}
          snapGrid={[gridSize, gridSize]}
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          defaultViewport={viewport}
          isValidConnection={isValidConnection}
          onMoveEnd={(_, vp) => onViewportChange(vp)}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={defaultEdgeOptions}
          deleteKeyCode={['Delete', 'Backspace']}
          minZoom={0.5}
          maxZoom={2}
          colorMode="dark"
          onDrop={handleDrop}
          onDragOver={(e) => e.preventDefault()}
          className="h-full min-h-[420px] rounded-lg border border-line"
        >
          <Background variant={BackgroundVariant.Dots} gap={gridSize} size={1} />
          {children}

          <Panel position="bottom-right">
            <div className="flex items-center gap-0.5 rounded-full border border-line bg-panel/90 p-1 shadow-lg backdrop-blur-md">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => zoomOut()}
                className="grid size-7 cursor-pointer place-items-center rounded-full text-muted transition hover:bg-white/10 hover:text-fg active:scale-[0.97]"
              >
                <ZoomOutIcon width={15} height={15} />
              </button>
              <span className="w-9 select-none text-center text-xs text-muted">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => zoomIn()}
                className="grid size-7 cursor-pointer place-items-center rounded-full text-muted transition hover:bg-white/10 hover:text-fg active:scale-[0.97]"
              >
                <ZoomInIcon width={15} height={15} />
              </button>
              <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />
              <button
                type="button"
                aria-label="Fit view to nodes"
                title="Fit to nodes"
                onClick={() => fitView({ padding: 0.2 })}
                className="grid size-7 cursor-pointer place-items-center rounded-full text-muted transition hover:bg-white/10 hover:text-fg active:scale-[0.97]"
              >
                <FitIcon width={15} height={15} />
              </button>
            </div>
          </Panel>
        </ReactFlow>
      </GraphEdgeContext.Provider>
    </GraphNodeContext.Provider>
  )
}
