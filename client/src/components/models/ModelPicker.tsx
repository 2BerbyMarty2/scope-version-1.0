import { useState } from 'react'
import { models } from '../../data/models'
import { MODEL_TYPE_LABELS, type Model } from '@scope/shared/types'
import { inputField } from '../../styles'
import { ModelTypeBadge } from './ModelTypeBadge'
import { SupportBadge } from './SupportBadge'
import { TrainedBadge } from './TrainedBadge'
import { ExternalLinkIcon, SearchIcon } from '../ui/icons'

const STATUS: Record<Model['status'], { text: string; className: string }> = {
  downloaded: { text: 'Downloaded', className: 'text-accent-soft' },
  downloading: { text: 'Downloading…', className: 'text-muted' },
  available: { text: 'Available to download', className: 'text-faint' },
}

interface ModelPickerProps {
  selectedIds: string[]
  onChange: (ids: string[]) => void
  // From the md breakpoint up, grow to fill the height its parent gives it (the list scrolls
  // inside) instead of stopping at a fixed height. The parent must have a height to give.
  fill?: boolean
}

// A searchable checklist of every model. Searching only hides rows; models that
// are selected but filtered out stay selected.
export function ModelPicker({ selectedIds, onChange, fill = false }: ModelPickerProps) {
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const visible = q
    ? models.filter((m) => [m.name, m.description, MODEL_TYPE_LABELS[m.type]].join(' ').toLowerCase().includes(q))
    : models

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

      {visible.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted">No models match “{query.trim()}”.</p>
      ) : (
        // `relative` keeps the screen-reader-only text in each row inside this scrolling list; without it
        // those absolutely positioned spans belong to the dialog and stretch its scrollable height.
        <ul
          className={`relative max-h-60 divide-y divide-line overflow-y-auto ${fill ? 'md:max-h-none md:min-h-0 md:flex-1' : ''}`}
        >
          {visible.map((model) => {
            const status = STATUS[model.status]
            return (
              <li key={model.id}>
                {/* The name and the download status share the first line; the badges get the full
                    width below, so a long row wraps instead of running under the status. */}
                <label className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-3 py-2 transition-colors hover:bg-white/5 has-[:focus-visible]:bg-white/5">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(model.id)}
                    onChange={() => toggle(model.id)}
                    className="row-span-2 size-4 shrink-0 cursor-pointer accent-accent"
                  />
                  <p className="truncate text-sm font-medium">{model.name}</p>
                  <div className="flex items-center gap-1.5">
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
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                    <ModelTypeBadge type={model.type} />
                    {model.kind === 'trained' && <TrainedBadge />}
                    <SupportBadge support={model.support} />
                    <span className="max-w-full truncate">{model.description}</span>
                  </div>
                </label>
              </li>
            )
          })}
        </ul>
      )}

      <p className="border-t border-line px-3 py-1.5 text-xs text-muted" aria-live="polite">
        {selectedIds.length === 0 ? 'None selected' : `${selectedIds.length} selected`}
      </p>
    </div>
  )
}
