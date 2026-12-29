import { useEffect, useState } from 'react'
import { graphContent, type SavedGraph } from '@scope/shared/graphSchema'
import { projectRequest, useProjectsStore } from '../../store/projects'
import { GraphSaver, durableContent, toFlows } from './persist'
import { createFlow } from './types'

// One saver per project, kept after the tab is left so a save that failed is not forgotten.
const savers = new Map<string, GraphSaver>()

window.addEventListener('beforeunload', (e) => {
  const { projects } = useProjectsStore.getState()
  if (projects.some((p) => savers.get(p.id)?.dirty)) e.preventDefault()
})

async function open(projectId: string): Promise<GraphSaver> {
  const kept = savers.get(projectId)
  if (kept) {
    await kept.flush()
    if (kept.dirty) return kept
  }
  const path = `/${encodeURIComponent(projectId)}/graph`
  const load = () => projectRequest<SavedGraph>(path)
  const stored = await load()
  let content: ReturnType<typeof durableContent>
  if (stored.content === null) {
    const flow = createFlow('Main flow')
    content = durableContent([flow], flow.id)
  } else {
    const parsed = graphContent.safeParse(stored.content)
    if (!parsed.success) throw new Error('The saved graph is in a shape this version cannot read.')
    content = durableContent(toFlows(parsed.data), parsed.data.activeFlowId)
  }
  return new GraphSaver({
    content,
    revision: stored.revision,
    send: (revision, next) => projectRequest<{ revision: number }>(path, 'PUT', { revision, content: next }),
    check: load,
  })
}

type Loaded = { saver?: GraphSaver; error?: string }

export function useSavedGraph(projectId: string) {
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>({})

  useEffect(() => {
    let cancelled = false
    setLoaded({})
    open(projectId).then(
      (saver) => {
        if (cancelled) return
        savers.set(projectId, saver)
        setLoaded({ saver })
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ error: error instanceof Error ? error.message : 'The request failed.' })
      },
    )
    return () => {
      cancelled = true
    }
  }, [projectId, attempt])

  return {
    ...loaded,
    retry: () => setAttempt((n) => n + 1),
    // Drops unsaved edits and reads the stored graph again.
    reload: () => {
      savers.delete(projectId)
      setLoaded({})
      setAttempt((n) => n + 1)
    },
  }
}
