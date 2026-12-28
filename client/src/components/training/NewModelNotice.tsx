import { useEffect } from 'react'
import type { Run } from '@scope/shared/trainingSchema'
import { models } from '../../data/models'
import { useProjectsStore } from '../../store/projects'
import { btnSecondary } from '../../styles'

// The model list is read once, when the page loads. A model added from a run since then, here or by an
// agent app, needs a reload, which is left to the reader so nothing typed is lost unasked.
export function NewModelNotice({ runs }: { runs: Run[] | undefined }) {
  const loadProjects = useProjectsStore((s) => s.load)
  const unseen = (runs ?? []).flatMap((run) =>
    run.publishedAs && !models.some((model) => model.id === run.publishedAs) ? [run.publishedAs] : []).join(', ')

  // Publishing also assigned the model to the project.
  useEffect(() => {
    if (unseen) void loadProjects()
  }, [unseen, loadProjects])

  if (!unseen) return null
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel px-4 py-3">
      <p className="min-w-0 break-words text-sm text-muted">Added to the model library since this page loaded: {unseen}.</p>
      <button type="button" className={btnSecondary} onClick={() => window.location.reload()}>Reload</button>
    </div>
  )
}
