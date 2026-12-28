interface ChipFilterProps<T extends string> {
  // Names the group for screen readers.
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  counts: Record<T, number>
}

// A single-select row of toggle buttons. The counts show how many models each
// choice would list with the current search text and the other filters.
export function ChipFilter<T extends string>({ label, options, value, onChange, counts }: ChipFilterProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft ${
              active ? 'bg-white/10 text-fg' : 'text-muted hover:bg-white/5 hover:text-fg'
            }`}
          >
            {option.label}
            <span className={`text-xs ${active ? 'text-muted' : 'text-faint'}`}>{counts[option.value]}</span>
          </button>
        )
      })}
    </div>
  )
}
