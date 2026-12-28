import { useRef, type KeyboardEvent } from 'react'
import { OS_IDS, OS_NAMES, type OsId } from '../../data/osProfiles'

interface OsTabsProps {
  value: OsId
  // The operating system this computer runs, if it is one of these.
  current: OsId | null
  onChange: (id: OsId) => void
}

export const osTabId = (id: OsId) => `os-tab-${id}`
export const OS_PANEL_ID = 'os-panel'

// The macOS / Windows / Linux tabs of the Device page: the browser's tab pattern (arrow keys move
// between the tabs and select them, Tab moves on to the panel). The tab for the operating system
// this computer runs is marked, and is the one that is open to begin with.
export function OsTabs({ value, current, onChange }: OsTabsProps) {
  const refs = useRef<Partial<Record<OsId, HTMLButtonElement | null>>>({})

  function onKeyDown(e: KeyboardEvent) {
    const at = OS_IDS.indexOf(value)
    const next =
      e.key === 'ArrowRight' ? OS_IDS[(at + 1) % OS_IDS.length]
      : e.key === 'ArrowLeft' ? OS_IDS[(at - 1 + OS_IDS.length) % OS_IDS.length]
      : e.key === 'Home' ? OS_IDS[0]
      : e.key === 'End' ? OS_IDS[OS_IDS.length - 1]
      : null
    if (!next) return
    e.preventDefault()
    onChange(next)
    refs.current[next]?.focus()
  }

  return (
    <div role="tablist" aria-label="Operating system" onKeyDown={onKeyDown} className="flex gap-1 border-b border-line">
      {OS_IDS.map((id) => {
        const selected = id === value
        return (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el
            }}
            type="button"
            role="tab"
            id={osTabId(id)}
            aria-selected={selected}
            aria-controls={OS_PANEL_ID}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(id)}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft ${
              selected ? 'border-accent-soft text-fg' : 'border-transparent text-muted hover:text-fg'
            }`}
          >
            {OS_NAMES[id]}
            {id === current && (
              <>
                <span aria-hidden="true" title="This computer" className="size-1.5 rounded-full bg-accent-soft" />
                <span className="sr-only">(this computer)</span>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}
