import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { checkCompatibility } from '../../data/compat'
import { models } from '../../data/models'
import { useDeviceStore, useEffective } from '../../store/device'
import type { Model } from '@scope/shared/types'

// What the Device page's checks say against training this model here. Advice only: it never stops a run.
export function DeviceAdvice({ model }: { model: Model }) {
  const detect = useDeviceStore((s) => s.detect)
  const read = useDeviceStore((s) => s.device !== null)
  const benchmark = useDeviceStore((s) => s.benchmark)
  const { device, system } = useEffective()

  useEffect(() => {
    if (!read) void detect()
  }, [read, detect])

  if (!device) return null
  const problems = checkCompatibility(model, models, device, benchmark, system).checks.filter((check) =>
    (check.id === 'memory' || check.id === 'training' || check.id === 'runtime') && (check.status === 'warn' || check.status === 'no'))
  if (!problems.length) return null

  return (
    <div role="status" className="flex flex-col gap-1 rounded-md border border-line bg-field px-3 py-2 text-sm">
      <p className="font-medium text-warn">This computer may struggle to train this model</p>
      <ul className="list-disc pl-5 text-muted">
        {problems.map((check) => <li key={check.id} className="break-words">{check.title}: {check.summary}</li>)}
      </ul>
      <p className="text-xs text-muted">
        An estimate, so you can still start. <Link to={`/device?model=${model.id}`} className="text-accent-soft underline">See the details</Link>.
      </p>
    </div>
  )
}
