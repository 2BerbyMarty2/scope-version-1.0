import { useId, type ReactNode } from 'react'
import { btnSecondary } from '../../styles'

export const textLink =
  'rounded-sm text-accent-soft underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-soft'

interface Props {
  sectionId?: string
  title: string
  // Nothing has been read yet.
  loading: boolean
  error: string
  onRetry: () => void
  className?: string
  children: ReactNode
}

export function Card({ sectionId, title, loading, error, onRetry, className = '', children }: Props) {
  const id = useId()
  return (
    <section id={sectionId} aria-labelledby={id} className={`flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-panel p-4 ${className}`}>
      <h3 id={id} className="text-sm font-semibold">{title}</h3>
      {error && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="min-w-0 break-words text-sm text-danger-soft">{error}</p>
          <button type="button" className={`${btnSecondary} px-2 py-1 text-xs`} onClick={onRetry}
            aria-label={`Try again: ${title}`}>Try again</button>
        </div>
      )}
      {loading ? !error && <p role="status" className="text-sm text-muted">Loading…</p> : children}
    </section>
  )
}
