import type { Model } from '../types'
import { btnSecondary } from '../styles'
import { CheckIcon, DownloadIcon } from './icons'

// A model's status: downloaded, downloading (with progress), or available to download.
export function ModelAction({ model }: { model: Model }) {
  if (model.status === 'downloaded') {
    return (
      <p className="flex items-center gap-1.5 text-sm text-accent-soft" title={`Its weights are in models/${model.id}/`}>
        <CheckIcon width={16} height={16} />
        Downloaded
      </p>
    )
  }

  if (model.status === 'downloading') {
    return (
      <div className="w-full">
        <div className="mb-1 flex justify-between text-xs text-muted">
          <span>Downloading…</span>
          <span>{model.progress}%</span>
        </div>
        <div
          role="progressbar"
          aria-label={`Downloading ${model.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={model.progress}
          className="h-1.5 overflow-hidden rounded-full bg-field"
        >
          <div className="h-full rounded-full bg-accent-soft" style={{ width: `${model.progress}%` }} />
        </div>
      </div>
    )
  }

  // Downloads aren't built yet, so the button can't be used.
  return (
    <button type="button" disabled title="Downloading models isn’t built yet" className={btnSecondary}>
      <DownloadIcon width={16} height={16} />
      Download
    </button>
  )
}
