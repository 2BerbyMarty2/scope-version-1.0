import { models } from '../../data/models'
import type { Model } from '@scope/shared/types'
import { ModelRow } from '../models/ModelRow'
import { Panel } from './Panel'

// "2.6M" -> 2.6 (in millions).
function millions(parameters: string): number {
  const n = parseFloat(parameters)
  if (/b/i.test(parameters)) return n * 1000
  if (/k/i.test(parameters)) return n / 1000
  return n
}

const COUNT = 4

// Models of the same type with the closest number of parameters.
export function Similar({ model }: { model: Model }) {
  const own = millions(model.details.parameters)
  if (!Number.isFinite(own)) return null

  const similar = models
    .flatMap((m) => {
      const size = millions(m.details.parameters)
      return m.type === model.type && m.id !== model.id && Number.isFinite(size) ? [{ model: m, gap: Math.abs(size - own) }] : []
    })
    .sort((a, b) => a.gap - b.gap)
    .slice(0, COUNT)

  if (similar.length === 0) return null

  return (
    <Panel id="model-similar" title="Similar models" flush>
      <ul className="divide-y divide-line">
        {similar.map(({ model: m }) => (
          <ModelRow key={m.id} model={m} />
        ))}
      </ul>
    </Panel>
  )
}
