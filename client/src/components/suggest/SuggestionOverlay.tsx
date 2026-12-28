import type { AnnotationClass, BoxAnnotation } from '../annotate/types'
import { acceptedOnImage, isAlreadyLabeled, resolveMapping, visibleSuggestions } from './suggestions'
import type { Suggestions } from './useSuggestions'

// Suggested boxes drawn dashed over the picture, for looking at only. The parent must be `relative`
// and fit the picture. A suggestion that is already a label only shows while it is hovered.
export function SuggestionOverlay({ suggestions, classes, boxes }: {
  suggestions: Suggestions
  classes: AnnotationClass[]
  boxes: BoxAnnotation[]
}) {
  const { prediction, threshold, accepted, dismissed, chosen, hoveredId } = suggestions
  if (!prediction) return null
  const mapping = resolveMapping(prediction.classes, classes, chosen)
  return visibleSuggestions(prediction, threshold, acceptedOnImage(accepted, boxes), dismissed).map((entry) => {
    const hovered = entry.id === hoveredId
    if (!hovered && isAlreadyLabeled(entry, mapping, boxes)) return null
    const target = classes.find((item) => item.id === mapping[entry.classIndex])
    const color = target?.color ?? 'var(--color-fg)'
    return (
      <div
        key={entry.id}
        aria-hidden="true"
        style={{
          left: `${entry.x * 100}%`,
          top: `${entry.y * 100}%`,
          width: `${entry.width * 100}%`,
          height: `${entry.height * 100}%`,
          borderColor: color,
          backgroundColor: hovered ? `color-mix(in srgb, ${color} 25%, transparent)` : undefined,
        }}
        className={`pointer-events-none absolute rounded-[2px] border-dashed shadow-[0_0_0_1px_rgba(0,0,0,0.6)] ${hovered ? 'z-10 border-[3px]' : 'border-2'}`}
      >
        <span className="absolute left-0 top-0 max-w-40 truncate rounded-br-[2px] bg-canvas/85 px-1 text-[10px] leading-4 text-fg">
          {target?.name ?? entry.className} {Math.round(entry.confidence * 100)}%
        </span>
      </div>
    )
  })
}
