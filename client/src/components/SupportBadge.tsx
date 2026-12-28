import type { ModelSupport, SupportStatus } from '@scope/shared/types'

export const SUPPORT_STYLES: Record<SupportStatus, { label: string; dot: string }> = {
  supported: { label: 'Supported', dot: 'bg-accent-soft' },
  partial: { label: 'Partly supported', dot: 'bg-warn' },
  unsupported: { label: 'Not supported', dot: 'bg-danger-soft' },
}

// Whether the current version of S.C.O.P.E. supports a model. The reason is the
// hover text, and is also read out for screen readers.
export function SupportBadge({ support }: { support: ModelSupport }) {
  const { label, dot } = SUPPORT_STYLES[support.status]
  return (
    <span
      title={support.reason}
      className="inline-flex shrink-0 items-center gap-1.5 rounded border border-line bg-field px-1.5 py-px text-xs text-muted"
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
      <span>{label}</span>
      <span className="sr-only">: {support.reason}</span>
    </span>
  )
}
