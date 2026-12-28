import { createContext, useContext } from 'react'
import type { ConnectionKind } from './types'

interface GraphEdgeContextValue {
  onRemove: (id: string) => void
  onSetKind: (id: string, kind: ConnectionKind) => void
}

// Carries the remove/re-kind callbacks down to GraphEdge without threading them through every
// edge's own data, mirroring GraphNodeContext.
export const GraphEdgeContext = createContext<GraphEdgeContextValue>({
  onRemove: () => {},
  onSetKind: () => {},
})

export function useGraphEdgeContext() {
  return useContext(GraphEdgeContext)
}
