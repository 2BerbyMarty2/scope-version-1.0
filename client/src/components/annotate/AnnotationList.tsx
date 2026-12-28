import { CloseIcon } from '../ui/icons'
import type { AnnotationClass, BoxAnnotation } from './types'

interface AnnotationListProps {
  boxes: BoxAnnotation[]
  classes: AnnotationClass[]
  selectedId: string | null
  hoveredId: string | null
  onSelect: (id: string | null) => void
  onHover: (id: string | null) => void
  onRemove: (id: string) => void
}

// The boxes drawn on the current image. Hovering a row highlights the matching box on the
// canvas (and vice versa); clicking one selects it there too.
export function AnnotationList({ boxes, classes, selectedId, hoveredId, onSelect, onHover, onRemove }: AnnotationListProps) {
  return (
    <div>
      <h3 className="text-sm font-semibold">On this image</h3>
      {boxes.length === 0 ? (
        <p className="mt-2 text-sm text-faint">Nothing drawn on this image yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-0.5">
          {boxes.map((box) => {
            const cls = classes.find((c) => c.id === box.classId)
            const active = box.id === selectedId || box.id === hoveredId
            return (
              <li key={box.id}>
                <div
                  onMouseEnter={() => onHover(box.id)}
                  onMouseLeave={() => onHover(null)}
                  className={`flex items-center gap-1 rounded-md transition-colors ${active ? 'bg-white/5' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(box.id === selectedId ? null : box.id)}
                    aria-pressed={box.id === selectedId}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-accent-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                  >
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: cls?.color ?? 'var(--color-faint)' }}
                    />
                    <span className="min-w-0 flex-1 truncate">{cls?.name ?? 'Unknown class'}</span>
                    <span className="shrink-0 text-xs text-faint">Box</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Remove this box"
                    onClick={() => onRemove(box.id)}
                    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded text-faint transition-colors hover:bg-danger/15 hover:text-danger-soft"
                  >
                    <CloseIcon width={13} height={13} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
