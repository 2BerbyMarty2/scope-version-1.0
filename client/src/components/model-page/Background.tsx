import { Link } from 'react-router-dom'
import { models } from '../../data/models'
import { MODEL_TYPE_LABELS, type Model } from '@scope/shared/types'
import { ExternalLink } from '../ui/ExternalLink'

// Where the model comes from: its family, who made it and when, what it was
// trained on, the paper, the license, and links to the docs, code and weights.
export function Background({ model }: { model: Model }) {
  const { origin, family, links, licenseNote } = model

  // The models you trained from this one, and (for a trained model) the version it replaces.
  const trainedFromThis = models.filter((m) => m.basedOn === model.id)
  const previous = origin?.previousVersion ? models.find((m) => m.id === origin.previousVersion) : undefined
  // The other models of the same family and type (for example the other sizes), leaving out
  // the ones already shown below as "Trained from" or "Trained from this".
  const relatives = family
    ? models.filter(
        (m) =>
          m.family === family &&
          m.type === model.type &&
          m.id !== model.id &&
          m.id !== model.basedOn &&
          m.basedOn !== model.id,
      )
    : []

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {family && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-xs text-faint">Family</dt>
            <dd className="text-sm">
              {family}
              {relatives.length > 0 && (
                <>
                  <span className="text-muted"> · other {MODEL_TYPE_LABELS[model.type].toLowerCase()} models in it:</span>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {relatives.map((m) => (
                      <li key={m.id}>
                        <Link
                          to={`/models/${m.id}`}
                          className="block rounded-md border border-line bg-field px-2 py-1 text-xs text-muted transition-colors hover:bg-line hover:text-fg"
                        >
                          {m.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </dd>
          </div>
        )}
        {model.base && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-xs text-faint">Trained from</dt>
            <dd className="text-sm">
              <Link to={`/models/${model.base.id}`} className="text-accent-soft underline-offset-2 hover:underline">
                {model.base.name}
              </Link>
              {previous && (
                <>
                  <span className="text-muted"> · replaces </span>
                  <Link to={`/models/${previous.id}`} className="text-accent-soft underline-offset-2 hover:underline">
                    {previous.name}
                  </Link>
                </>
              )}
            </dd>
          </div>
        )}
        {trainedFromThis.length > 0 && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-xs text-faint">Trained from this</dt>
            <dd>
              <ul className="mt-1 flex flex-wrap gap-2">
                {trainedFromThis.map((m) => (
                  <li key={m.id}>
                    <Link
                      to={`/models/${m.id}`}
                      className="block rounded-md border border-accent/40 bg-accent/15 px-2 py-1 text-xs text-accent-soft transition-colors hover:bg-accent/25"
                    >
                      {m.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
        {origin && (
          <>
            <Fact label="Introduced" value={String(origin.year)} />
            <Fact label="Trained on" value={origin.trainedOn} />
            {origin.trainedAt && <Fact label="Trained" value={origin.trainedAt} />}
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs text-faint">Made by</dt>
              <dd className="break-words text-sm">{origin.authors}</dd>
            </div>
            {origin.paper && (
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-xs text-faint">Paper</dt>
                <dd className="text-sm">
                  <ExternalLink href={origin.paper.url}>{origin.paper.label}</ExternalLink>
                </dd>
              </div>
            )}
          </>
        )}
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-xs text-faint">License</dt>
          <dd className="break-words text-sm">
            {model.details.license}
            {licenseNote && <span className="mt-1 block text-muted">{licenseNote}</span>}
          </dd>
        </div>
      </dl>

      {links && links.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs text-faint">Links</h3>
          <ul className="flex flex-col gap-1.5 text-sm">
            {links.map((link) => (
              <li key={link.url}>
                <ExternalLink href={link.url}>{link.label}</ExternalLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="break-words text-sm">{value}</dd>
    </div>
  )
}
