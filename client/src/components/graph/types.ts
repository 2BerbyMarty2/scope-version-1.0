import type { Node, Edge, Viewport } from '@xyflow/react'
import type { DirectoryAccess, Model } from '@scope/shared/types'

// What a graph node stands for: a model or a directory assigned to the project.
export type GraphNodeKind = 'model' | 'directory'

// The data React Flow's Node carries; kept minimal (just the reference) rather than the resolved
// label/model/access, so a node never goes stale if the underlying model/directory changes —
// GraphNodeContext resolves it live instead (see GraphNodeContext.ts).
export interface GraphNodeData extends Record<string, unknown> {
  kind: GraphNodeKind
  refId: string
}

export type FlowNode = Node<GraphNodeData, 'graphNode'>

// What a connection represents. 'related' is the neutral default (a plain line, no label);
// the rest are a small fixed, colored vocabulary rather than free text, so connections stay
// visually consistent. Colors are the first three steps of a validated categorical palette
// (see the dataviz skill's references/palette.md), used in their validated order.
export type ConnectionKind = 'related' | 'trains' | 'evaluates' | 'uses-data'

export interface GraphEdgeData extends Record<string, unknown> {
  kind: ConnectionKind
}

export type FlowEdge = Edge<GraphEdgeData, 'graphEdge'>

export const CONNECTION_KINDS: { value: ConnectionKind; label: string; color: string }[] = [
  { value: 'related', label: 'Related', color: 'var(--color-line-hover)' },
  { value: 'trains', label: 'Trains on', color: '#3987e5' },
  { value: 'evaluates', label: 'Evaluates against', color: '#d95926' },
  { value: 'uses-data', label: 'Uses data from', color: '#199e70' },
]

// What a node resolves to against the project's assigned models/directories, for GraphNodeCard
// to render — the label, plus whichever badge data applies to its kind.
export interface ResolvedGraphNode {
  label: string
  model?: Model
  access?: DirectoryAccess
  // Set when the model or directory is no longer assigned to the project; `choices` are the
  // assigned ones of the same kind it can be pointed at instead.
  unresolved?: boolean
  choices?: { refId: string; label: string }[]
}

// The node card's fixed width, used for the card's own layout and the Arrange column math.
// React Flow measures each node's actual rendered height itself, so no height constant is needed.
export const NODE_WIDTH = 192

export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 }

// A saved flow: its own nodes, edges and viewport, switchable from the flow bar (see persist.ts).
export interface GraphFlow {
  id: string
  name: string
  nodes: FlowNode[]
  edges: FlowEdge[]
  viewport: Viewport
}

export function createFlow(name: string): GraphFlow {
  return { id: crypto.randomUUID(), name, nodes: [], edges: [], viewport: DEFAULT_VIEWPORT }
}
