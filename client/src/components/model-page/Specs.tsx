import type { Model } from '@scope/shared/types'

export function Specs({ model }: { model: Model }) {
  const { details } = model
  const facts: [string, string][] = [
    ['Architecture', details.architecture],
    ['Parameters', details.parameters],
    ['Input size', details.inputSize],
    ['File size', model.size],
    ['Format', details.format],
    ['Classes', details.classes],
    ...(details.metric ? ([[details.metric.label, details.metric.value]] as [string, string][]) : []),
    ['License', details.license],
    ['Source', details.source],
  ]

  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-faint">{label}</dt>
          <dd className="break-words text-sm">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
