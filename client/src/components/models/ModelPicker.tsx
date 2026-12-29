import { useState } from 'react'
import { models } from '../../data/models'
import { MODEL_TYPE_LABELS, type Model } from '@scope/shared/types'
import { inputField } from '../../styles'
import { SUPPORT_STYLES } from './SupportBadge'
import { TrainedBadge } from './TrainedBadge'
import { ExternalLinkIcon, SearchIcon } from '../ui/icons'

const STATUS: Record<Model['status'], { text: string; className: string }> = {
  downloaded: { text: '✓ Downloaded', className: 'text-accent-soft' },
  downloading: { text: 'Downloading…', className: 'text-muted' },
  available: { text: '↓ Not downloaded', className: 'text-faint' },
}

const FILTERS = [
  { id: 'all', label: 'All', matches: (_: Model) => true },
  { id: 'downloaded', label: 'Downloaded', matches: (m: Model) => m.status === 'downloaded' },
  { id: 'trained', label: 'Trained by you', matches: (m: Model) => m.kind === 'trained' },
] as const

interface ModelPickerProps {
  selectedIds: string[]
  onChange: (ids: string[]) => void
  // From the md breakpoint up, grow to fill the height its parent gives it (the list scrolls
  // inside) instead of stopping at a fixed height. The parent must have a height to give.
  fill?: boolean
  // Off when the surrounding form shows the selected count itself.
  showCount?: boolean
}

// A searchable checklist of every model. Searching and filtering only hide rows; models that
// are selected but filtered out stay selected.
export function ModelPicker({ selectedIds, onChange, fill = false, showCount = true }: ModelPickerProps) {
  const [query, setQuery] = useState('')

  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all')

  const q = query.trim().toLowerCase()
  const matches = (FILTERS.find((f) => f.id === filter) ?? FILTERS[0]).matches
  const visible = models.filter(
    (m) => matches(m) && (!q || [m.name, m.description, MODEL_TYPE_LABELS[m.type]].join(' ').toLowerCase().includes(q)),
  )

  function toggle(id: string) {
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id])
  }

  return (
    <div className={`flex flex-col overflow-hidden rounded-md border border-line bg-panel ${fill ? 'md:min-h-0 md:flex-1' : ''}`}>
      <div className="relative border-b border-line p-1.5">
        <SearchIcon
          width={16}
          height={16}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-faint"
        />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter inside this box must not submit the surrounding form.
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
          placeholder="Search models"
          aria-label="Search models to assign"
          className={`${inputField} w-full pl-9`}
        />
      </div>

      <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5 border-b border-line px-2 py-1.5">
        {FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
            className="cursor-pointer rounded-full border border-line px-2.5 py-0.5 text-xs text-muted transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft aria-pressed:border-line-hover aria-pressed:bg-white/10 aria-pressed:text-fg"
          >
            {option.label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="flex-1 px-4 py-8 text-center text-sm text-muted">{q ? `No models match “${query.trim()}”.` : 'No models here yet.'}</p>
      ) : (
        // `relative` keeps the screen-reader-only text in each row inside this scrolling list; without it
        // those absolutely positioned spans belong to the dialog and stretch its scrollable height.
        <ul
          className={`relative max-h-60 divide-y divide-line overflow-y-auto ${fill ? 'md:max-h-none md:min-h-0 md:flex-1' : ''}`}
        >
          {visible.map((model) => {
            const status = STATUS[model.status]
            const support = SUPPORT_STYLES[model.support.status]
            return (
              <li key={model.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors hover:bg-white/5 has-[:checked]:bg-accent/10 has-[:focus-visible]:bg-white/5">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(model.id)}
                    onChange={() => toggle(model.id)}
                    className="size-4 shrink-0 cursor-pointer accent-accent"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5">
                      <p className="min-w-0 break-words text-sm font-medium">{model.name}</p>
                      {model.kind === 'trained' && <TrainedBadge />}
                    </div>
                    <p className="truncate text-xs text-faint" title={model.support.reason}>
                      <span aria-hidden="true" className={`mr-1.5 inline-block size-1.5 rounded-full align-middle ${support.dot}`} />
                      {support.label}
                      <span className="sr-only">: {model.support.reason}</span>
                      {' · '}{model.description}
                    </p>
                  </div>
                  <span className={`shrink-0 text-xs ${status.className}`}>{status.text}</span>
                  <a
                    href={`/models/${model.id}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open the page for ${model.name} in a new tab`}
                    title="Open model page in a new tab"
                    className="shrink-0 rounded p-1 text-faint transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
                  >
                    <ExternalLinkIcon width={14} height={14} />
                  </a>
                </label>
              </li>
            )
          })}
        </ul>
      )}

      {showCount && (
        <p className="border-t border-line px-3 py-1.5 text-xs text-muted" aria-live="polite">
          {selectedIds.length === 0 ? 'None selected' : `${selectedIds.length} selected`}
        </p>
      )}
    </div>
  )
}
