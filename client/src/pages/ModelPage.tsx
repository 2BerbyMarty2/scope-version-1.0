import { useEffect } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { models } from '../data/models'
import { setLastModelId } from '../data/lastModel'
import { useFocusHeading } from '../hooks/useFocusHeading'
import { usePageTitle } from '../hooks/usePageTitle'
import { ModelAction } from '../components/models/ModelAction'
import { ModelTypeBadge } from '../components/models/ModelTypeBadge'
import { SupportBadge } from '../components/models/SupportBadge'
import { TrainedBadge } from '../components/models/TrainedBadge'
import { ModelIcon } from '../components/ui/icons'
import { Files } from '../components/model-page/Files'
import { Panel } from '../components/model-page/Panel'
import { Performance } from '../components/model-page/Performance'
import { Similar } from '../components/model-page/Similar'
import { Specs } from '../components/model-page/Specs'
import { UsedBy } from '../components/model-page/UsedBy'
import { ModelsList } from '../components/models/ModelsList'
import { ModelNotice } from '../components/models/ModelNotice'
import { readNotice } from '../components/models/modelNoticeStorage'
import { About } from '../components/model-page/About'
import { Background } from '../components/model-page/Background'
import { StrengthsLimitations } from '../components/model-page/StrengthsLimitations'
import { NotFoundPage } from './NotFoundPage'

// One page per model: what it is, whether this version of S.C.O.P.E. supports
// it, its specs and accuracy, where its files are, and which projects use it.
// The list of every model sits on its left (from the lg breakpoint up).
export function ModelPage() {
  const { modelId } = useParams()
  const model = models.find((m) => m.id === modelId)

  usePageTitle(model ? `${model.name} · S.C.O.P.E.` : 'Model not found · S.C.O.P.E.')
  const headingRef = useFocusHeading(modelId ?? '')

  // So the Models link and /models come back to this model.
  useEffect(() => {
    if (model) setLastModelId(model.id)
  }, [model])

  if (!model) {
    // Removing a model reloads the page, which may still be on its address.
    const notice = readNotice()
    if (notice?.kind === 'removed' && notice.id === modelId) return <Navigate to="/models" replace />

    return (
      <NotFoundPage
        title="Model not found"
        message="There is no model with that name."
        backTo="/models"
        backLabel="Back to models"
      />
    )
  }

  return (
    <div className="lg:flex lg:items-start lg:gap-8">
      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 lg:mx-0 lg:flex-1">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <ol className="flex items-center gap-2">
            <li>
              {/* Beside the list the page is already in "Models"; on a phone this leads back to the list. */}
              <Link to="/models" className="hover:text-fg lg:hidden">
                Models
              </Link>
              <span className="hidden lg:inline">Models</span>
            </li>
            <li aria-hidden="true">›</li>
            <li aria-current="page" className="min-w-0 truncate text-fg">
              {model.name}
            </li>
          </ol>
        </nav>

        <ModelNotice />

        <header className="flex flex-wrap items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-field text-muted">
            <ModelIcon width={24} height={24} />
          </span>
          <div className="min-w-0 flex-1 basis-56">
            <h1 ref={headingRef} tabIndex={-1} className="break-words text-2xl font-semibold tracking-tight outline-none">
              {model.name}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
              <ModelTypeBadge type={model.type} />
              {model.kind === 'trained' && <TrainedBadge />}
              <SupportBadge support={model.support} />
              <span>
                {model.description} · {model.size.replace(' ', ' ')}
              </span>
            </div>
            {model.base && (
              <p className="mt-2 text-sm text-muted">
                Based on{' '}
                <Link to={`/models/${model.base.id}`} className="text-accent-soft underline-offset-2 hover:underline">
                  {model.base.name}
                </Link>
              </p>
            )}
          </div>
          <div className="flex w-full justify-start sm:w-48 sm:justify-end">
            <ModelAction model={model} detailed />
          </div>
        </header>

        <Panel id="model-about" title="About">
          <About model={model} />
        </Panel>

        {model.about && (
          <Panel id="model-strengths" title="Strengths & limitations">
            <StrengthsLimitations strengths={model.about.strengths} limitations={model.about.limitations} />
          </Panel>
        )}

        <Panel id="model-support" title="Software support">
          <div className="flex flex-col gap-2">
            <div>
              <SupportBadge support={model.support} />
            </div>
            <p className="text-sm text-muted">{model.support.reason}</p>
          </div>
        </Panel>

        <Panel id="model-specs" title="Specs">
          <Specs model={model} />
        </Panel>

        <Panel id="model-performance" title="Performance">
          <Performance model={model} />
        </Panel>

        {(model.origin || model.family || (model.links && model.links.length > 0)) && (
          <Panel id="model-background" title="Background">
            <Background model={model} />
          </Panel>
        )}

        <Panel id="model-files" title="Files">
          <Files key={model.id} model={model} />
        </Panel>

        <UsedBy model={model} />

        <Similar model={model} />
      </div>

      <aside
        aria-label="All models"
        className="hidden lg:order-first lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100vh-6.5rem)] lg:w-80 lg:shrink-0 lg:flex-col lg:self-start"
      >
        <ModelsList currentId={model.id} resetWhenHidden />
      </aside>
    </div>
  )
}
