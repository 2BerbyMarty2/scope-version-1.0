import { Navigate } from 'react-router-dom'
import { models } from '../data/models'
import { getLastModelId } from '../data/lastModel'
import { useFocusHeading } from '../hooks/useFocusHeading'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { usePageTitle } from '../hooks/usePageTitle'
import { ModelsList } from '../components/models/ModelsList'
import { ModelNotice } from '../components/models/ModelNotice'

// There is no page that is only a list of models on a wide screen: the list lives
// on the left of every model's page, so /models opens the model you were last on
// (or the first one). A phone has no room for both, so there the list is its own
// page and each model opens on a page of its own.
export function ModelsPage() {
  const wide = useMediaQuery('(min-width: 1024px)')
  const headingRef = useFocusHeading('models')
  usePageTitle('Models · S.C.O.P.E.')

  if (models.length === 0) {
    return <p className="rounded-lg border border-dashed border-line px-6 py-16 text-center text-sm text-muted">No models found.</p>
  }

  if (wide) return <Navigate to={`/models/${getLastModelId() ?? models[0].id}`} replace />

  return (
    <section aria-labelledby="models-heading" className="flex flex-col gap-4">
      <h1 id="models-heading" ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
        Models
      </h1>
      <ModelNotice />
      <div className="flex max-h-[calc(100vh-11rem)] min-h-80 flex-col">
        <ModelsList currentId={getLastModelId() ?? undefined} />
      </div>
    </section>
  )
}
