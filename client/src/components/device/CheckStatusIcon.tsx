import type { CheckStatus } from '../../data/compat'
import { AlertIcon, CheckIcon, CloseIcon, HelpIcon } from '../ui/icons'

const STATUS: Record<CheckStatus, { label: string; className: string; Icon: typeof CheckIcon }> = {
  ok: { label: 'Passed', className: 'text-accent-soft', Icon: CheckIcon },
  warn: { label: 'Warning', className: 'text-warn', Icon: AlertIcon },
  no: { label: 'Problem', className: 'text-danger-soft', Icon: CloseIcon },
  unknown: { label: 'Can’t check', className: 'text-faint', Icon: HelpIcon },
}

// The result of one compatibility check: an icon and colour, with the same meaning as text for screen readers.
export function CheckStatusIcon({ status }: { status: CheckStatus }) {
  const { label, className, Icon } = STATUS[status]
  return (
    <span className={`inline-flex shrink-0 ${className}`}>
      <Icon width={16} height={16} />
      <span className="sr-only">{label}: </span>
    </span>
  )
}

export const VERDICT_STYLES = {
  ok: { dot: 'bg-accent-soft', pill: 'border-accent/40 bg-accent/15 text-accent-soft' },
  warn: { dot: 'bg-warn', pill: 'border-warn/40 bg-warn/15 text-warn' },
  no: { dot: 'bg-danger-soft', pill: 'border-danger-soft/40 bg-danger/15 text-danger-soft' },
} as const
