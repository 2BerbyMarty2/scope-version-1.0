// What of a graph is saved, and when. No React or DOM, so Node can test it.
import type { GraphContent, SavedGraph } from '@scope/shared/graphSchema'
import type { FlowEdge, FlowNode, GraphFlow, GraphNodeData } from './types.ts'

// The server's limits (shared/src/graphSchema.ts).
export const MAX_FLOWS = 50
export const MAX_NAME = 60
export const MAX_NODES = 500
export const MAX_EDGES = 2000

export function copyName(name: string): string {
  const suffix = ' copy'
  return name.slice(0, MAX_NAME - suffix.length).trimEnd() + suffix
}

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places

// Only the lasting fields, so selecting or measuring a node is not a change. Keys are in the
// schema's order, which lets a stored graph be compared with a sent one as text.
export function durableContent(flows: GraphFlow[], activeFlowId: string): GraphContent {
  return {
    flows: flows.map((flow) => ({
      id: flow.id,
      name: flow.name,
      nodes: flow.nodes.map((n) => ({
        id: n.id,
        type: 'graphNode' as const,
        position: { x: round(n.position.x, 2), y: round(n.position.y, 2) },
        data: { kind: n.data.kind, refId: n.data.refId },
      })),
      edges: flow.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        ...(e.sourceHandle === undefined ? {} : { sourceHandle: e.sourceHandle }),
        ...(e.targetHandle === undefined ? {} : { targetHandle: e.targetHandle }),
        type: 'graphEdge' as const,
        data: { kind: e.data?.kind ?? 'related' },
      })),
      viewport: { x: round(flow.viewport.x, 2), y: round(flow.viewport.y, 2), zoom: round(flow.viewport.zoom, 4) },
    })),
    activeFlowId,
  }
}

export function toFlows(content: GraphContent): GraphFlow[] {
  return content.flows.map((flow) => ({
    ...flow,
    nodes: flow.nodes.map((n): FlowNode => ({ ...n })),
    edges: flow.edges.map((e): FlowEdge => ({ ...e })),
  }))
}

// Whether what a node refers to is still assigned to the project.
export function isResolved(data: GraphNodeData, modelIds: string[], directoryIds: string[]): boolean {
  return (data.kind === 'model' ? modelIds : directoryIds).includes(data.refId)
}

export type SaveStatus = 'clean' | 'pending' | 'saving' | 'saved' | 'error' | 'conflict'

interface SaverOptions {
  content: GraphContent
  revision: number
  send: (revision: number, content: GraphContent) => Promise<{ revision: number }>
  // Reads what is stored now, to tell a stale save from any other failure.
  check: () => Promise<SavedGraph>
  delay?: number
}

// Saves a graph after edits: debounced, one request at a time, always with the latest content.
// A save based on an old revision stops it for good.
export class GraphSaver {
  status: SaveStatus = 'clean'
  message = ''
  private options: SaverOptions
  private revision: number
  private latest: string
  private saved: string
  // Sent but never answered: it may have been stored all the same.
  private unanswered: string | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<void> | undefined
  private listeners = new Set<() => void>()

  constructor(options: SaverOptions) {
    this.options = options
    this.revision = options.revision
    this.latest = this.saved = JSON.stringify(options.content)
  }

  get content(): GraphContent {
    return JSON.parse(this.latest)
  }

  get dirty() {
    return this.latest !== this.saved
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  change(content: GraphContent) {
    const next = JSON.stringify(content)
    if (next === this.latest) return
    this.latest = next
    if (this.status === 'conflict') return
    this.clearTimer()
    if (!this.dirty && !this.running) return this.set('saved')
    this.timer = setTimeout(() => void this.flush(), this.options.delay ?? 800)
    if (!this.running) this.set('pending')
  }

  // Saves now. Also the retry after a failure.
  flush(): Promise<void> {
    this.clearTimer()
    this.running ??= this.drain().finally(() => {
      this.running = undefined
    })
    return this.running
  }

  private async drain() {
    // A waiting timer means newer edits are still settling; it will save them.
    while (this.dirty && !this.timer && this.status !== 'conflict') {
      const sending = this.latest
      this.set('saving')
      try {
        this.revision = (await this.options.send(this.revision, JSON.parse(sending))).revision
        this.saved = sending
        this.unanswered = undefined
      } catch (error) {
        const stored = await this.options.check().catch(() => undefined)
        if (stored && stored.revision !== this.revision) {
          // Our own save whose reply was lost, or someone else's.
          const found = JSON.stringify(stored.content)
          if (found !== sending && found !== this.unanswered) return this.set('conflict')
          this.revision = stored.revision
          this.saved = found
          this.unanswered = undefined
        } else {
          if (!stored) this.unanswered = sending
          return this.set('error', error instanceof Error ? error.message : 'The request failed.')
        }
      }
    }
    if (this.status === 'conflict') return
    this.set(this.dirty ? 'pending' : this.status === 'clean' ? 'clean' : 'saved')
  }

  private clearTimer() {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private set(status: SaveStatus, message = '') {
    this.status = status
    this.message = message
    this.listeners.forEach((listener) => {
      listener()
    })
  }
}
