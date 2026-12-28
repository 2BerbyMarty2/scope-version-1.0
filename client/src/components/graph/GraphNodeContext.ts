import { createContext, useContext } from 'react'
import type { GraphNodeData, ResolvedGraphNode } from './types'

interface GraphNodeContextValue {
  resolve: (data: GraphNodeData) => ResolvedGraphNode
  onRemove: (id: string) => void
  onReassign: (id: string, refId: string) => void
}

// React Flow only gives a custom node component its own `data` (kind + refId) — this carries
// the rest (resolving that against live models/directories, and removing a node) down to
// GraphNodeCard without threading callbacks through node.data itself.
export const GraphNodeContext = createContext<GraphNodeContextValue>({
  resolve: () => ({ label: 'Unknown' }),
  onRemove: () => {},
  onReassign: () => {},
})

export function useGraphNodeContext() {
  return useContext(GraphNodeContext)
}
