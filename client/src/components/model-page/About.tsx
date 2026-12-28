import type { Model } from '@scope/shared/types'

export function About({ model }: { model: Model }) {
  const overview = model.about?.overview ?? [model.details.summary]
  const bestFor = model.about?.bestFor ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 text-sm text-muted">
        {overview.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>

      {bestFor.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs text-faint">Best for</h3>
          <ul className="flex flex-wrap gap-2">
            {bestFor.map((item) => (
              <li key={item} className="rounded-md border border-line bg-field px-2 py-1 text-xs text-fg">
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
