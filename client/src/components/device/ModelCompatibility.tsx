import { Link } from 'react-router-dom'
import { ASSUMPTIONS, type CompatReport } from '../../data/compat'
import type { Model } from '@scope/shared/types'
import { CheckStatusIcon, VERDICT_STYLES } from './CheckStatusIcon'
import { ModelTypeBadge } from '../models/ModelTypeBadge'
import { SupportBadge } from '../models/SupportBadge'
import { TrainedBadge } from '../models/TrainedBadge'

// How one model is expected to run on this computer: an overall verdict, then each check with
// what it found and why, and how the estimates were made.
export function ModelCompatibility({ model, report }: { model: Model; report: CompatReport }) {
  const { verdict, verdictLabel, checks, unknownCount } = report
  const a = ASSUMPTIONS

  return (
    <article aria-labelledby="compat-model-heading" className="overflow-hidden rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line p-4">
        <div className="min-w-0">
          <h3 id="compat-model-heading" className="truncate text-base font-semibold">
            <Link to={`/models/${model.id}`} className="hover:underline" title="Open the model’s page">
              {model.name}
            </Link>
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <ModelTypeBadge type={model.type} />
            {model.kind === 'trained' && <TrainedBadge />}
            <SupportBadge support={model.support} />
            <span>{model.size}</span>
          </div>
        </div>
        <div className="text-right">
          <span
            className={`inline-flex items-center rounded-md border px-2.5 py-1 text-sm font-medium ${VERDICT_STYLES[verdict].pill}`}
          >
            {verdictLabel}
          </span>
          {unknownCount > 0 && (
            <p className="mt-1 text-xs text-faint">
              {unknownCount} {unknownCount === 1 ? 'check needs' : 'checks need'} more than has been read so far
            </p>
          )}
        </div>
      </div>

      <ul className="divide-y divide-line">
        {checks.map((check) => (
          <li key={check.id} className="flex gap-3 px-4 py-3">
            <span className="mt-0.5">
              <CheckStatusIcon status={check.status} />
            </span>
            <div className="min-w-0">
              <p className="text-sm">
                <span className="font-medium">{check.title}</span>
                <span className="text-muted"> · {check.summary}</span>
              </p>
              <p className="mt-0.5 text-xs text-muted">{check.detail}</p>
            </div>
          </li>
        ))}
      </ul>

      <details className="group border-t border-line px-4 py-3 text-xs text-muted">
        <summary className="cursor-pointer text-sm text-fg marker:text-faint">How these are estimated</summary>
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
          <li>
            <span className="text-fg">Memory:</span> running a model needs about {a.memoryBaseGB} GB plus {a.memoryPerWeightGB}× the
            size of its weights, compared with the computer’s memory (exact when the detailed report or the server has read it, the browser’s rounded figure before that).
          </li>
          <li>
            <span className="text-fg">Speed:</span> the model’s operations per image (from the catalog) divided by the speed test’s
            result. When the speed test could run through the server it times a real small model (YOLO11n) with Ultralytics, so its
            result is used as it is. The browser’s own test (used when the server can’t) is a matrix multiplication, so its result is
            multiplied by {a.cpuSpeedFactor} for the processor and {a.gpuSpeedFactor} for the graphics card to allow for real inference
            software being faster than the test; those two factors are guesses. Either way, treat the time as good to within a factor of a
            few. Up to {a.fastMs} ms per image counts as fast, up to {a.slowMs / 1000} s as usable.
          </li>
          <li>
            <span className="text-fg">Training:</span> models are sorted by operations per image into small (under {a.smallGflops}{' '}
            billion), medium (under {a.mediumGflops}) and large. Fine-tuning typically needs about {a.trainingGpuGB.small} GB,{' '}
            {a.trainingGpuGB.medium} GB and {a.trainingGpuGB.large} GB of GPU memory for those, depending on batch and image size.
          </li>
          <li>
            <span className="text-fg">Detailed report and system details:</span> once the computer has been read (the Detailed
            report above, or System details when Python isn’t available), the exact memory replaces the browser’s rounded figure, the graphics card’s own memory is compared
            with the training figure ({a.trainingGpuGB.small}, {a.trainingGpuGB.medium} and {a.trainingGpuGB.large} GB) — for
            a Mac that shares memory, about {Math.round(a.unifiedGpuShare * 100)}% of it counts — and the runtime check looks at
            the Python, PyTorch and Ultralytics that are installed.
          </li>
          <li>
            <span className="text-fg">Can’t check:</span> anything that nothing has read is shown as such, never guessed.
          </li>
          {model.kind === 'trained' && (
            <li>Your trained model uses the size and operations of the model it was trained from.</li>
          )}
        </ul>
      </details>
    </article>
  )
}
