import { useId, useState } from 'react'
import type { Model } from '@scope/shared/types'
import { formatBytes, isActive, percent, useDownloadsStore, useTransfer } from '../../store/downloads'
import { btnPrimary, btnSecondary } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { CheckIcon, DownloadIcon } from '../ui/icons'

// A model's status: downloaded, a download in progress or failed, or available to download.
// `detailed` also says in words why a model can't be downloaded.
export function ModelAction({ model, detailed = false }: { model: Model; detailed?: boolean }) {
  const transfer = useTransfer(model)
  const error = useDownloadsStore((s) => s.errors[model.id])
  const removed = useDownloadsStore((s) => s.removed[model.id])
  const stale = useDownloadsStore((s) => s.stale)
  const start = useDownloadsStore((s) => s.start)
  const cancel = useDownloadsStore((s) => s.cancel)
  const [confirming, setConfirming] = useState(false)
  const reasonId = useId()
  const source = model.download

  const problem = error && (
    <p role="alert" className="break-words text-right text-xs text-danger-soft">
      {error}
    </p>
  )

  if (transfer && isActive(transfer)) {
    const done = percent(transfer)
    const label =
      transfer.state === 'queued' ? 'Queued' : transfer.state === 'verifying' ? 'Verifying…' : 'Downloading…'
    return (
      <div className="flex w-full flex-col gap-1">
        <div className="flex justify-between gap-2 text-xs text-muted">
          <span role="status">{label}</span>
          {transfer.state === 'downloading' && <span>{done}%</span>}
        </div>
        <div
          role="progressbar"
          aria-label={`Downloading ${model.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={transfer.state === 'downloading' ? done : undefined}
          aria-valuetext={transfer.state === 'downloading' ? undefined : label}
          className="h-1.5 overflow-hidden rounded-full bg-field"
        >
          <div
            className="h-full rounded-full bg-accent-soft"
            style={{ width: `${transfer.state === 'verifying' ? 100 : transfer.state === 'queued' ? 0 : done}%` }}
          />
        </div>
        {stale && <p className="text-right text-xs text-muted">Can’t read progress. Trying again.</p>}
        <button
          type="button"
          onClick={() => void cancel(model.id)}
          aria-label={`Cancel downloading ${model.name}`}
          className="self-end rounded text-xs text-muted underline-offset-2 hover:text-fg hover:underline focus-visible:outline-2 focus-visible:outline-accent-soft"
        >
          Cancel
        </button>
        {problem}
      </div>
    )
  }

  if (removed) return <p className="text-sm text-muted">Removed</p>

  if (model.status === 'downloaded') {
    return (
      <p className="flex items-center gap-1.5 text-sm text-accent-soft" title={`Its weights are in models/${model.id}/`}>
        <CheckIcon width={16} height={16} />
        Downloaded
      </p>
    )
  }

  if (transfer?.state === 'complete') {
    return (
      <p role="status" className="text-right text-xs text-accent-soft">
        {import.meta.env.DEV
          ? 'Downloaded. Reload the page if this doesn’t update.'
          : 'Downloaded. Reload the page to see it.'}
      </p>
    )
  }

  if (!source) {
    const reason =
      model.kind === 'trained'
        ? 'This is your own model, so there is nothing to download.'
        : 'No verified download source for this model yet.'
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" disabled title={reason} aria-describedby={reasonId} className={btnSecondary}>
          <DownloadIcon width={16} height={16} />
          Download
        </button>
        <p id={reasonId} className={detailed ? 'text-right text-xs text-muted' : 'sr-only'}>
          {reason}
        </p>
      </div>
    )
  }

  const failed = transfer?.state === 'failed'
  return (
    <div className="flex min-w-0 flex-col items-end gap-1">
      {failed && (
        <p role="alert" className="break-words text-right text-xs text-danger-soft">
          Download failed{transfer.error ? `: ${transfer.error}` : '.'}
        </p>
      )}
      {transfer?.state === 'cancelled' && <p className="text-xs text-muted">Cancelled</p>}
      <button
        type="button"
        onClick={() => (failed ? void start(model.id, source.bytes) : setConfirming(true))}
        aria-label={`${failed ? 'Retry downloading' : 'Download'} ${model.name}`}
        className={btnSecondary}
      >
        <DownloadIcon width={16} height={16} />
        {failed ? 'Retry' : 'Download'}
      </button>
      {problem}

      <Dialog open={confirming} onClose={() => setConfirming(false)} title={`Download ${model.name}?`}>
        <dl className="mt-4 flex flex-col gap-3 text-left text-sm">
          <div>
            <dt className="text-xs text-faint">From</dt>
            <dd>{new URL(source.url).hostname}, the Ultralytics assets releases</dd>
            <dd className="mt-0.5 break-all text-xs text-muted">{source.url}</dd>
          </div>
          <div>
            <dt className="text-xs text-faint">Size</dt>
            <dd>{formatBytes(source.bytes)}</dd>
          </div>
          <div>
            <dt className="text-xs text-faint">License</dt>
            <dd>{model.details.license}</dd>
            {model.licenseNote && <dd className="mt-0.5 text-muted">{model.licenseNote}</dd>}
          </div>
        </dl>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setConfirming(false)} className={btnSecondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(false)
              void start(model.id, source.bytes)
            }}
            className={btnPrimary}
          >
            Download
          </button>
        </div>
      </Dialog>
    </div>
  )
}
