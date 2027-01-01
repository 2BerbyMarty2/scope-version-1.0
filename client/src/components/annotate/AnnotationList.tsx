import { TrashIcon } from '../ui/icons'
import { CanvasIcon } from './CanvasTools'
import type { AnnotationClass, BoxAnnotation } from './types'

interface AnnotationListProps {
  boxes: BoxAnnotation[]
  classes: AnnotationClass[]
  selectedId: string | null
  hoveredId: string | null
  onSelect: (id: string | null) => void
  onHover: (id: string | null) => void
  hidden: Set<string>
  onToggle: (id: string) => void
  onRemove: (id: string) => void
}

// The boxes drawn on the current image. Hovering a row highlights the matching box on the
// canvas (and vice versa); clicking one selects it there too.
export function AnnotationList({ boxes, classes, selectedId, hoveredId, onSelect, onHover, onRemove, hidden, onToggle }: AnnotationListProps) {
  return (
    <section aria-label="Boxes on this image" className="px-2 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 px-1">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">Boxes</h3>
        <span className="text-[11px] tabular-nums text-faint">{boxes.length}</span>
      </div>

      {boxes.length === 0 ? (
        <p className="px-1 py-2 text-xs text-faint">Nothing drawn on this image yet.</p>
      ) : (
        <ul className="space-y-0.5">
          {boxes.map((box, index) => {
            const cls = classes.find((c) => c.id === box.classId)
            const selected = box.id === selectedId
            const hovered = box.id === hoveredId
            const isHidden = hidden.has(box.id)
            return (
              <li key={box.id}>
                <div
                  onMouseEnter={() => onHover(box.id)}
                  onMouseLeave={() => onHover(null)}
                  className={`relative flex items-center gap-1 rounded-md transition-colors ${
                    selected
                      ? 'bg-accent/15 text-fg ring-1 ring-inset ring-accent-soft/50'
                      : hovered
                        ? 'bg-field text-fg'
                        : 'text-muted hover:bg-field hover:text-fg'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(selected ? null : box.id)}
                    aria-pressed={selected}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                  >
                    <span className="w-5 shrink-0 font-mono text-[11px] tabular-nums text-faint">#{index + 1}</span>
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: cls?.color ?? 'var(--color-faint)' }}
                    />
                    <span className={`min-w-0 flex-1 truncate ${selected ? 'font-medium text-fg' : ''} ${isHidden ? 'opacity-50' : ''}`}>
                      {cls?.name ?? 'Unknown class'}
                    </span>
                    {isHidden && <span className="shrink-0 text-[10px] text-faint">Hidden</span>}
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5 pr-1">
                    <button
                      type="button"
                      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
                      aria-label={`${isHidden ? 'Show' : 'Hide'} box ${index + 1}`}
                      title={isHidden ? 'Show box' : 'Hide box'}
                      onClick={() => onToggle(box.id)}
                    >
                      <CanvasIcon name="eye" off={isHidden} />
                    </button>
                    <button
                      type="button"
                      aria-label="Remove this box"
                      title="Remove box"
                      onClick={() => onRemove(box.id)}
                      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-danger/15 hover:text-danger-soft focus-visible:outline-2 focus-visible:outline-accent-soft"
                    >
                      <TrashIcon width={12} height={12} />
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
