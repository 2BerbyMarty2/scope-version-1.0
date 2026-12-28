import { Link } from 'react-router-dom'
import type { Model } from '@scope/shared/types'
import { ModelAction } from './ModelAction'
import { ModelTypeBadge } from './ModelTypeBadge'
import { SupportBadge } from './SupportBadge'
import { TrainedBadge } from './TrainedBadge'
import { ModelIcon } from '../ui/icons'

// The whole row opens the model's page. The name is the one real link for that
// (its ::after stretches over the row); the status/action sits above it (z-10)
// so the Download button still works on its own.
export function ModelRow({ model }: { model: Model }) {
  return (
    <li className="relative flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-white/5">
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-field text-muted">
        <ModelIcon />
      </span>

      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold">
          <Link
            to={`/models/${model.id}`}
            title={model.name}
            className="block w-full truncate after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent-soft"
          >
            {model.name}
          </Link>
        </h3>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted sm:flex-nowrap">
          <ModelTypeBadge type={model.type} />
          {model.kind === 'trained' && <TrainedBadge />}
          <SupportBadge support={model.support} />
          <span className="sm:truncate">
            {model.description} · {model.size.replace(' ', ' ')}
          </span>
        </div>
      </div>

      <div className="relative z-10 flex w-28 shrink-0 justify-end sm:w-44">
        <ModelAction model={model} />
      </div>
    </li>
  )
}
