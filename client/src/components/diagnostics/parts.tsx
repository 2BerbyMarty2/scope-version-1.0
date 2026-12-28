import type { ReactNode } from 'react'

// Small pieces the detailed report's cards are made of.

// Label and value rows, compact enough for a card.
export function Facts({ children }: { children: ReactNode }) {
  return <dl className="flex flex-col gap-1.5 text-sm">{children}</dl>
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-3 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
      <dt className="text-xs text-faint sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

export const Muted = ({ children }: { children: ReactNode }) => <span className="text-muted">{children}</span>

// How full something is. The number is always written next to the bar, so the colour is never the only signal.
// `charge`: a high figure is the good one (a battery); otherwise a high figure is the worrying one (a disk, memory).
export function Bar({ percent, label, text, charge = false }: { percent: number; label: string; text: string; charge?: boolean }) {
  const clamped = Math.min(100, Math.max(0, percent))
  const level = charge ? 100 - clamped : clamped
  const colour = level >= 90 ? 'bg-danger-soft' : level >= 75 ? 'bg-warn' : 'bg-accent-soft'
  return (
    <div className="flex items-center gap-2">
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        aria-valuetext={text}
        className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-line"
      >
        <div className={`h-full rounded-full ${colour}`} style={{ width: `${clamped}%` }} />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-muted">{text}</span>
    </div>
  )
}

export function Chips({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <li key={item} className="rounded-md border border-line bg-field px-2 py-0.5 text-xs">
          {item}
        </li>
      ))}
    </ul>
  )
}

export const gigabytes = (n: number) => (n >= 100 ? String(Math.round(n)) : n.toFixed(1))

export function milliseconds(seconds: number): string {
  const ms = seconds * 1000
  return ms < 10 ? `${ms.toFixed(2)} ms` : ms < 100 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`
}

// A version string is the module's own text ("git version 2.50.1 (Apple Git-155)"): keep it short for a chip.
export const shortVersion = (text: string, max = 44) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
