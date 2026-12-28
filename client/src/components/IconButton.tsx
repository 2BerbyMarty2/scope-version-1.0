import type { ReactNode } from 'react'

interface IconButtonProps {
  // The accessible name, read by screen readers (can include context, like the project's name).
  label: string
  // The short text shown in the tooltip on hover and keyboard focus.
  tooltip: string
  onClick: () => void
  tone?: 'default' | 'danger'
  children: ReactNode
}

const tones = {
  default: 'hover:bg-white/10 hover:text-fg',
  danger: 'hover:bg-danger/15 hover:text-danger-soft',
}

// An icon-only button with a styled tooltip. The tooltip shows after a short
// hover delay (so it doesn't flicker as the mouse passes over), and straight
// away for keyboard focus. It is aria-hidden because aria-label already names
// the button.
export function IconButton({ label, tooltip, onClick, tone = 'default', children }: IconButtonProps) {
  return (
    <div className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={`peer grid size-8 cursor-pointer place-items-center rounded-md text-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft ${tones[tone]}`}
      >
        {children}
      </button>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-md border border-line bg-canvas px-2 py-1 text-xs text-fg opacity-0 shadow-lg transition-opacity duration-100 peer-hover:opacity-100 peer-hover:delay-300 peer-focus-visible:opacity-100"
      >
        {tooltip}
      </span>
    </div>
  )
}
