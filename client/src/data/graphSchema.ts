import { z } from 'zod'

// A project's saved graphs. Only what lasts: no selection, drag or measured sizes.
const id = z.string().min(1).max(160)
const coordinate = z.number().finite().min(-1e7).max(1e7)
const point = z.object({ x: coordinate, y: coordinate })

export const graphNodeSchema = z.object({
  id, type: z.literal('graphNode'), position: point,
  data: z.object({ kind: z.enum(['model', 'directory']), refId: id }),
})

export const graphEdgeSchema = z.object({
  id: z.string().min(1).max(400), source: id, target: id,
  sourceHandle: z.string().max(40).nullish(), targetHandle: z.string().max(40).nullish(),
  type: z.literal('graphEdge'),
  data: z.object({ kind: z.enum(['related', 'trains', 'evaluates', 'uses-data']) }),
})

export const graphFlowSchema = z.object({
  id, name: z.string().trim().min(1).max(60),
  nodes: z.array(graphNodeSchema).max(500),
  edges: z.array(graphEdgeSchema).max(2000),
  viewport: z.object({ x: coordinate, y: coordinate, zoom: z.number().min(0.01).max(100) }),
})

export const graphContent = z.object({
  flows: z.array(graphFlowSchema).min(1).max(50),
  activeFlowId: id,
}).refine(({ flows, activeFlowId }) =>
  flows.some((flow) => flow.id === activeFlowId) && new Set(flows.map((flow) => flow.id)).size === flows.length)

// What a save sends. `revision` is the one it was based on; 0 before the first save.
export const graphSave = z.object({ revision: z.number().int().nonnegative(), content: graphContent })

export type GraphContent = z.infer<typeof graphContent>

// What GET returns. `content` is null until something was saved.
export interface SavedGraph {
  revision: number
  content: GraphContent | null
}
