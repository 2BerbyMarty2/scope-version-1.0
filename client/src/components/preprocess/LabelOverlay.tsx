import type { AnnotationClass, BoxAnnotation } from '../annotate/types'

// Boxes drawn over a picture for looking at only. The parent must be `relative` and fit the picture.
export function LabelOverlay({ boxes, classes }: { boxes: Omit<BoxAnnotation, 'id'>[]; classes: AnnotationClass[] }) {
  return boxes.map((box, index) => {
    const color = classes.find((entry) => entry.id === box.classId)?.color ?? 'var(--color-faint)'
    return (
      <div
        key={index}
        aria-hidden="true"
        style={{
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${box.width * 100}%`,
          height: `${box.height * 100}%`,
          borderColor: color,
          backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
        }}
        className="pointer-events-none absolute rounded-[2px] border-2"
      />
    )
  })
}
