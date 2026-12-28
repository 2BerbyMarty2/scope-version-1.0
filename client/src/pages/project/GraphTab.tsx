import { useEffect, useState } from 'react'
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
import { GraphSaveStatus } from '../../components/graph/GraphSaveStatus'
import {
  MAX_EDGES,
  MAX_FLOWS,
  MAX_NAME,
  MAX_NODES,
  copyName,
  durableContent,
  isResolved,
  toFlows,
  type GraphSaver,
} from '../../components/graph/persist'
import { useSavedGraph } from '../../components/graph/useSavedGraph'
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
import { directoryName } from '@scope/shared/directories'
import { models } from '../../data/models'
import { btnSecondary } from '../../styles'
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

// A canvas of model and directory nodes connected by lines, with several named flows, saved per
// project. The diagram only describes relationships: it never changes the project's own models or
// directories, and nothing here starts a job.
export function GraphTab() {
  const project = useProject()
  return <SavedGraphEditor key={project.id} />
}

// Nothing can be edited, or saved, until the stored graph has been read.
function SavedGraphEditor() {
  const project = useProject()
  const { saver, error, retry, reload } = useSavedGraph(project.id)

  if (error) {
    return (
      <div role="alert" className="flex min-h-[420px] flex-col items-center justify-center gap-3 rounded-lg border border-line text-center">
        <p className="text-sm text-danger-soft">The saved graph could not be loaded. {error}</p>
        <button type="button" onClick={retry} className={btnSecondary}>
          Retry
        </button>
      </div>
    )
  }
  if (!saver) return <p role="status" className="text-sm text-muted">Loading graph…</p>
  return <GraphEditor saver={saver} onReload={reload} />
}

function GraphEditor({ saver, onReload }: { saver: GraphSaver; onReload: () => void }) {
  const project = useProject()
  const assignedModels = project.modelIds.flatMap((id) => models.find((m) => m.id === id) ?? [])

  const [graph, setGraph] = useState(() => {
    const content = saver.content
    return { flows: toFlows(content), activeFlowId: content.activeFlowId }
  })
  const { flows, activeFlowId } = graph
  const [viewResetToken, setViewResetToken] = useState(0)
  const [currentKind, setCurrentKind] = useState<ConnectionKind>('related')

  // A drag is saved once, when it ends.
  useEffect(() => {
    if (graph.flows.some((f) => f.nodes.some((n) => n.dragging))) return
    saver.change(durableContent(graph.flows, graph.activeFlowId))
  }, [graph, saver])
  // Leaving the tab does not wait for the debounce.
  useEffect(() => () => void saver.flush(), [saver])

  const activeFlow = flows.find((f) => f.id === activeFlowId) ?? flows[0]

  // Updates build on the latest state: deleting a node reports its edges and itself separately.
  function updateActiveFlow(fn: (flow: GraphFlow) => GraphFlow) {
    setGraph((g) => ({ ...g, flows: g.flows.map((f) => (f.id === g.activeFlowId ? fn(f) : f)) }))
  }

  const onNodesChange: OnNodesChange<FlowNode> = (changes) => {
    updateActiveFlow((flow) => ({ ...flow, nodes: applyNodeChanges(changes, flow.nodes) }))
  }

  const onEdgesChange: OnEdgesChange<FlowEdge> = (changes) => {
    updateActiveFlow((flow) => ({ ...flow, edges: applyEdgeChanges(changes, flow.edges) }))
  }

  const onConnect: OnConnect = (connection) => {
    updateActiveFlow((flow) =>
      flow.edges.length >= MAX_EDGES
        ? flow
        : { ...flow, edges: addEdge({ ...connection, type: 'graphEdge', data: { kind: currentKind } }, flow.edges) },
    )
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
    if (activeFlow.nodes.length >= MAX_NODES) return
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

  function reassignNode(id: string, refId: string) {
    updateActiveFlow((flow) => ({
      ...flow,
      nodes: flow.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, refId } } : n)),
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
    const unresolved = !isResolved(data, project.modelIds, project.directories.map((d) => d.id))
    if (data.kind === 'model') {
      const model = models.find((m) => m.id === data.refId)
      return {
        label: model?.name ?? 'Unknown model',
        model,
        unresolved: unresolved || !model,
        choices: assignedModels.filter((m) => m.id !== data.refId).map((m) => ({ refId: m.id, label: m.name })),
      }
    }
    const directory = project.directories.find((d) => d.id === data.refId)
    return {
      label: directory ? directoryName(directory.path) : 'Unknown directory',
      access: directory?.access,
      unresolved,
      choices: project.directories.map((d) => ({ refId: d.id, label: directoryName(d.path) })),
    }
  }

  function switchFlow(id: string) {
    setGraph((g) => ({ ...g, activeFlowId: id }))
    setViewResetToken((t) => t + 1)
  }

  function addFlow(flow: GraphFlow) {
    if (flows.length >= MAX_FLOWS) return
    setGraph((g) => ({ ...g, flows: [...g.flows, flow] }))
    switchFlow(flow.id)
  }

  function createNewFlow() {
    addFlow(createFlow(`Flow ${flows.length + 1}`))
  }

  function renameFlow(id: string, name: string) {
    const trimmed = name.trim().slice(0, MAX_NAME).trim()
    if (trimmed) setGraph((g) => ({ ...g, flows: g.flows.map((f) => (f.id === id ? { ...f, name: trimmed } : f)) }))
  }

  function duplicateFlow(id: string) {
    const source = flows.find((f) => f.id === id)
    if (!source) return
    addFlow({
      id: crypto.randomUUID(),
      name: copyName(source.name),
      nodes: source.nodes.map((n) => ({ ...n })),
      edges: source.edges.map((e) => ({ ...e })),
      viewport: source.viewport,
    })
  }

  function deleteFlow(id: string) {
    const remaining = flows.filter((f) => f.id !== id)
    const nextFlows = remaining.length > 0 ? remaining : [createFlow('Main flow')]
    setGraph((g) => ({ ...g, flows: nextFlows }))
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
          onReassignNode={reassignNode}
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
          <Panel position="top-right">
            <GraphSaveStatus saver={saver} onReload={onReload} />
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
