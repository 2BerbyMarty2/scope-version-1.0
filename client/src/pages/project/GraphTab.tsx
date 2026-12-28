import { useState } from 'react'
import {
  ReactFlowProvider,
  Panel,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type OnConnect,
  type OnEdgesChange,
  type OnNodesChange,
  type Viewport,
} from '@xyflow/react'
import { GraphCanvas } from '../../components/graph/GraphCanvas'
import { GraphFlowBar } from '../../components/graph/GraphFlowBar'
import { GraphRibbon } from '../../components/graph/GraphRibbon'
import {
  DEFAULT_VIEWPORT,
  createFlow,
  type ConnectionKind,
  type FlowEdge,
  type FlowNode,
  type GraphFlow,
  type GraphNodeData,
  type GraphNodeKind,
  type ResolvedGraphNode,
} from '../../components/graph/types'
import { directoryName } from '../../data/directories'
import { models } from '../../data/models'
import { useProject } from './useProject'

// A default position for a node added by clicking (rather than dragging) a ribbon chip, cascading
// so a run of clicks doesn't stack every node in the same spot. Starts below the flow bar in the
// top-left corner so a fresh flow's first nodes don't land underneath it.
function cascadePosition(index: number) {
  const step = index % 6
  return { x: 40 + step * 28, y: 70 + step * 24 }
}

const ARRANGE_START_X = 40
const ARRANGE_START_Y = 70
const ARRANGE_COLUMN_GAP = 260
const ARRANGE_ROW_GAP = 110

// UI-only prototype (now on React Flow): a canvas of draggable model/directory nodes connected by
// lines, with multiple named flows to switch between. All of it — flows, node positions,
// connections, pan/zoom — is local component state, never written to the project (`modelIds` /
// `directories` stay untouched) or persisted anywhere.
export function GraphTab() {
  const project = useProject()
  const assignedModels = project.modelIds.flatMap((id) => models.find((m) => m.id === id) ?? [])

  const [flows, setFlows] = useState<GraphFlow[]>(() => [createFlow('Main flow')])
  const [activeFlowId, setActiveFlowId] = useState(() => flows[0].id)
  const [viewResetToken, setViewResetToken] = useState(0)
  const [currentKind, setCurrentKind] = useState<ConnectionKind>('related')

  const activeFlow = flows.find((f) => f.id === activeFlowId) ?? flows[0]

  function updateActiveFlow(fn: (flow: GraphFlow) => GraphFlow) {
    setFlows(flows.map((f) => (f.id === activeFlowId ? fn(f) : f)))
  }

  const onNodesChange: OnNodesChange<FlowNode> = (changes) => {
    updateActiveFlow((flow) => ({ ...flow, nodes: applyNodeChanges(changes, flow.nodes) }))
  }

  const onEdgesChange: OnEdgesChange<FlowEdge> = (changes) => {
    updateActiveFlow((flow) => ({ ...flow, edges: applyEdgeChanges(changes, flow.edges) }))
  }

  const onConnect: OnConnect = (connection) => {
    updateActiveFlow((flow) => ({
      ...flow,
      edges: addEdge({ ...connection, type: 'graphEdge', data: { kind: currentKind } }, flow.edges),
    }))
  }

  function removeEdge(id: string) {
    updateActiveFlow((flow) => ({ ...flow, edges: flow.edges.filter((e) => e.id !== id) }))
  }

  function setEdgeKind(id: string, kind: ConnectionKind) {
    updateActiveFlow((flow) => ({
      ...flow,
      edges: flow.edges.map((e) => (e.id === id ? { ...e, data: { ...e.data, kind } } : e)),
    }))
  }

  function onViewportChange(viewport: Viewport) {
    updateActiveFlow((flow) => ({ ...flow, viewport }))
  }

  function addNode(kind: GraphNodeKind, refId: string, position?: { x: number; y: number }) {
    const node: FlowNode = {
      id: crypto.randomUUID(),
      type: 'graphNode',
      position: position ?? cascadePosition(activeFlow.nodes.length),
      data: { kind, refId },
    }
    updateActiveFlow((flow) => ({ ...flow, nodes: [...flow.nodes, node] }))
  }

  function removeNode(id: string) {
    updateActiveFlow((flow) => ({
      ...flow,
      nodes: flow.nodes.filter((n) => n.id !== id),
      edges: flow.edges.filter((e) => e.source !== id && e.target !== id),
    }))
  }

  function arrange() {
    const column = (list: FlowNode[], x: number) =>
      list.map((n, i) => ({ ...n, position: { x, y: ARRANGE_START_Y + i * ARRANGE_ROW_GAP } }))
    updateActiveFlow((flow) => ({
      ...flow,
      nodes: [
        ...column(
          flow.nodes.filter((n) => n.data.kind === 'model'),
          ARRANGE_START_X,
        ),
        ...column(
          flow.nodes.filter((n) => n.data.kind === 'directory'),
          ARRANGE_START_X + ARRANGE_COLUMN_GAP,
        ),
      ],
      viewport: DEFAULT_VIEWPORT,
    }))
    setViewResetToken((t) => t + 1)
  }

  function clearCanvas() {
    updateActiveFlow((flow) => ({ ...flow, nodes: [], edges: [], viewport: DEFAULT_VIEWPORT }))
    setViewResetToken((t) => t + 1)
  }

  function resolveNode(data: GraphNodeData): ResolvedGraphNode {
    if (data.kind === 'model') {
      const model = models.find((m) => m.id === data.refId)
      return { label: model?.name ?? 'Unknown model', model }
    }
    const directory = project.directories.find((d) => d.id === data.refId)
    return { label: directory ? directoryName(directory.path) : 'Unknown directory', access: directory?.access }
  }

  function switchFlow(id: string) {
    setActiveFlowId(id)
    setViewResetToken((t) => t + 1)
  }

  function createNewFlow() {
    const flow = createFlow(`Flow ${flows.length + 1}`)
    setFlows([...flows, flow])
    switchFlow(flow.id)
  }

  function renameFlow(id: string, name: string) {
    setFlows(flows.map((f) => (f.id === id ? { ...f, name } : f)))
  }

  function duplicateFlow(id: string) {
    const source = flows.find((f) => f.id === id)
    if (!source) return
    const copy: GraphFlow = {
      id: crypto.randomUUID(),
      name: `${source.name} copy`,
      nodes: source.nodes.map((n) => ({ ...n })),
      edges: source.edges.map((e) => ({ ...e })),
      viewport: source.viewport,
    }
    setFlows([...flows, copy])
    switchFlow(copy.id)
  }

  function deleteFlow(id: string) {
    const remaining = flows.filter((f) => f.id !== id)
    const nextFlows = remaining.length > 0 ? remaining : [createFlow('Main flow')]
    setFlows(nextFlows)
    if (id === activeFlowId) switchFlow(nextFlows[0].id)
  }

  return (
    <div className="relative h-full">
      <ReactFlowProvider>
        <GraphCanvas
          nodes={activeFlow.nodes}
          edges={activeFlow.edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          viewport={activeFlow.viewport}
          viewResetToken={viewResetToken}
          onViewportChange={onViewportChange}
          resolve={resolveNode}
          onRemoveNode={removeNode}
          onRemoveEdge={removeEdge}
          onSetEdgeKind={setEdgeKind}
          onDropItem={(kind, refId, x, y) => addNode(kind, refId, { x, y })}
        >
          <Panel position="top-left">
            <GraphFlowBar
              flows={flows}
              activeFlowId={activeFlowId}
              onSwitch={switchFlow}
              onCreate={createNewFlow}
              onRename={renameFlow}
              onDuplicate={duplicateFlow}
              onDelete={deleteFlow}
            />
          </Panel>
          <Panel position="bottom-center">
            <GraphRibbon
              models={assignedModels}
              directories={project.directories}
              onAddNode={(kind, refId) => addNode(kind, refId)}
              hasNodes={activeFlow.nodes.length > 0}
              onArrange={arrange}
              onClear={clearCanvas}
              currentKind={currentKind}
              onSetCurrentKind={setCurrentKind}
            />
          </Panel>
        </GraphCanvas>
      </ReactFlowProvider>
    </div>
  )
}
