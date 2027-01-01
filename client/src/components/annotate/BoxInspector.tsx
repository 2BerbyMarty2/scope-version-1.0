import { Dropdown } from '../ui/Dropdown'
import { ChevronDownIcon } from '../ui/icons'
import type { AnnotationClass, BoxAnnotation } from './types'

interface Props {
  box: BoxAnnotation
  boxes: BoxAnnotation[]
  classes: AnnotationClass[]
  image: { url: string; width: number; height: number } | undefined
  onSelect: (id: string) => void
  onUpdate: (id: string, patch: Partial<Omit<BoxAnnotation, 'id'>>) => void
}

const fields = { x: 'X', y: 'Y', width: 'W', height: 'H' } as const

export function BoxInspector({ box, boxes, classes, image, onSelect, onUpdate }: Props) {
  const index = boxes.indexOf(box)
  const { width, height } = image ?? { width: 672, height: 504 }
  const pixels = { x: box.x * width, y: box.y * height, width: box.width * width, height: box.height * height }
  const limits = { x: width - pixels.width, y: height - pixels.height, width: width - pixels.x, height: height - pixels.y }
  const activeClass = classes.find((item) => item.id === box.classId)

  return (
    <section aria-label="Selected box" className="border-b border-line bg-canvas/50 p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <h3 className="flex-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
          Selected · #{index + 1}
        </h3>
        {boxes.length > 1 && (
          <div className="flex items-center gap-0.5 text-muted">
            <button
              type="button"
              aria-label="Previous box"
              className="grid size-5 cursor-pointer place-items-center rounded hover:bg-field hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
              onClick={() => onSelect(boxes[(index + boxes.length - 1) % boxes.length].id)}
            >
              <ChevronDownIcon width={12} height={12} className="rotate-90" />
            </button>
            <span className="px-1 text-[11px] tabular-nums text-faint">{index + 1}/{boxes.length}</span>
            <button
              type="button"
              aria-label="Next box"
              className="grid size-5 cursor-pointer place-items-center rounded hover:bg-field hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
              onClick={() => onSelect(boxes[(index + 1) % boxes.length].id)}
            >
              <ChevronDownIcon width={12} height={12} className="-rotate-90" />
            </button>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2.5">
        {image && (
          <svg
            role="img"
            aria-label="Selected box crop"
            className="aspect-square w-20 shrink-0 overflow-hidden rounded-md border border-line bg-canvas"
            viewBox={`${pixels.x} ${pixels.y} ${pixels.width} ${pixels.height}`}
          >
            <svg x={pixels.x} y={pixels.y} width={pixels.width} height={pixels.height} overflow="hidden">
              <title>Box contents</title>
              <image href={image.url} x={-pixels.x} y={-pixels.y} width={width} height={height} />
            </svg>
          </svg>
        )}

        <div className="min-w-0 flex-1 space-y-2">
          <Dropdown
            options={classes.map((item) => ({
              value: item.id,
              label: item.name,
              leading: <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: item.color }} />,
            }))}
            value={box.classId}
            onChange={(classId) => onUpdate(box.id, { classId })}
            label="Box class"
            size="sm"
            icon={activeClass ? <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: activeClass.color }} /> : undefined}
            className="w-full"
          />

          <fieldset>
            <legend className="sr-only">Position and size (px)</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => {
                const axis = key === 'x' || key === 'width' ? width : height
                const value = Number(pixels[key].toFixed(1))
                return (
                  <label key={key} className="flex items-center gap-1 rounded-md border border-line bg-field px-1.5 py-1 text-[11px] text-faint focus-within:border-accent-soft">
                    <span className="shrink-0 font-medium">{fields[key]}</span>
                    <input
                      key={`${box.id}-${value}`}
                      type="number"
                      step="any"
                      min={key === 'x' || key === 'y' ? 0 : 0.001}
                      max={limits[key]}
                      defaultValue={value}
                      aria-label={`${key} in pixels`}
                      className="min-w-0 flex-1 bg-transparent text-right text-xs tabular-nums text-fg [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none focus:outline-none"
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') event.currentTarget.value = String(value)
                        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
                      }}
                      onBlur={({ currentTarget: input }) => {
                        const next = input.valueAsNumber
                        if (input.validity.valid && Number.isFinite(next) && next !== value) onUpdate(box.id, { [key]: next / axis })
                        else input.value = String(value)
                      }}
                    />
                  </label>
                )
              })}
            </div>
          </fieldset>
        </div>
      </div>
    </section>
  )
}
