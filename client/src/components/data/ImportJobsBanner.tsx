import type { ImportJob } from '@scope/shared/managedDataSchema'
import { btnSecondary } from '../../styles'
import { formatBytes, isImportJobActive } from './useProjectDataTab'

const PHASE_LABELS: Record<string, string> = {
  download: 'Downloading archive from Kaggle…',
  extract: 'Extracting and verifying files…',
  copy: 'Copying and verifying files…',
  process: 'Applying recipe to images…',
  commit: 'Indexing dataset…',
}

export function ImportJobsBanner({
  jobs,
  onCancel,
  onRetry,
}: {
  jobs: ImportJob[]
  onCancel: (jobId: string) => void
  onRetry: (jobId: string) => void
}) {
  if (jobs.length === 0) return null

  return (
    <section aria-label="Import jobs" className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-4">
      <h2 className="text-sm font-semibold">Import activity</h2>
      <ul className="flex flex-col gap-2">
        {jobs.map((job) => {
          const active = isImportJobActive(job)
          const progressText = job.phase === 'download' && job.total > 0
            ? `${formatBytes(job.done)} / ${formatBytes(job.total)}`
            : job.total > 0 ? `${job.done} / ${job.total} files` : ''
          return (
            <li key={job.id} className="flex flex-col gap-2 rounded-md border border-line bg-field p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {job.name}
                    <span className="ml-2 text-xs font-normal text-muted">
                      {job.kind === 'kaggle'
                        ? `Kaggle · ${job.sourceRef}${job.sourceVersion ? ` v${job.sourceVersion}` : ''}`
                        : job.kind === 'derived'
                          ? `Derived from ${job.sourceRef}`
                          : 'Local folder'}
                    </span>
                  </p>
                  <p role="status" className={`text-xs ${job.state === 'failed' ? 'text-danger-soft' : 'text-muted'}`}>
                    {active
                      ? (job.state === 'cancelling' ? 'Cancelling…' : PHASE_LABELS[job.phase ?? ''] ?? 'Importing…')
                      : job.state === 'cancelled'
                        ? 'Import cancelled. Staging files were cleaned up.'
                        : job.error ?? 'Import failed.'}
                    {active && progressText && ` (${progressText})`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {active ? (
                    <button
                      type="button"
                      disabled={job.state === 'cancelling'}
                      onClick={() => onCancel(job.id)}
                      className={`${btnSecondary} px-2.5 py-1 text-xs`}
                    >
                      Cancel
                    </button>
                  ) : job.kind !== 'derived' && (
                    <button type="button" onClick={() => onRetry(job.id)} className={`${btnSecondary} px-2.5 py-1 text-xs`}>
                      Retry
                    </button>
                  )}
                </div>
              </div>
              {active && (
                <progress
                  aria-label={`Import progress for ${job.name}`}
                  value={job.total ? job.done : undefined}
                  max={job.total || undefined}
                  className="block h-1.5 w-full accent-accent"
                />
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
