import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { ImageIcon } from '../ui/icons'
import { clamp01, type AnnotationClass, type BoxAnnotation } from './types'
import { moveBox, resizeBox, type View } from './viewMath'
import { ZoomViewport } from './ZoomViewport'

// Below this fraction of what is on screen, a drag is treated as a stray click, not a drawn box.
const MIN_SIZE = 0.02

const HANDLES = ['nw', 'ne', 'sw', 'se'] as const
type Handle = (typeof HANDLES)[number]

const HANDLE_POSITION: Record<Handle, string> = {
  nw: 'left-0 top-0',
  ne: 'right-0 top-0',
  sw: 'left-0 bottom-0',
  se: 'right-0 bottom-0',
}
const HANDLE_CURSOR: Record<Handle, string> = {
  nw: 'cursor-nwse-resize',
  se: 'cursor-nwse-resize',
  ne: 'cursor-nesw-resize',
  sw: 'cursor-nesw-resize',
}

interface Draft {
  x: number
  y: number
  width: number
  height: number
}

interface AnnotationCanvasProps {
  image?: { url: string; name: string; width: number; height: number }
  view: View
  onViewChange: Dispatch<SetStateAction<View>>
  toolbar?: ReactNode
  boxes: BoxAnnotation[]
  classes: AnnotationClass[]
  currentClassId: string | null
  selectedId: string | null
  hoveredId: string | null
  onGestureChange: (active: boolean) => void
  onImageError?: () => void
  onAdd: (x: number, y: number, width: number, height: number) => void
  onUpdate: (id: string, patch: Partial<Pick<BoxAnnotation, 'x' | 'y' | 'width' | 'height'>>) => void
  onSelect: (id: string | null) => void
  onRemove: (id: string) => void
  onHover: (id: string | null) => void
  // Drawn over the image, above the boxes. It must let pointer events through.
  overlay?: ReactNode
}

// The drawing surface: click-drag on empty canvas draws a box in the current class; click an
// existing box to select it (corner handles to resize, drag its body to move); Delete/Backspace
// removes the selection, Escape or an empty-canvas click clears it. Box positions are fractions
// of the image, measured on the zoomed layer, so they are the same at any size, zoom and pan.
export function AnnotationCanvas({
  image,
  view,
  onViewChange,
  toolbar,
  boxes,
  classes,
  currentClassId,
  selectedId,
  hoveredId,
  onGestureChange,
  onImageError,
  onAdd,
  onUpdate,
  onSelect,
  onRemove,
  onHover,
  overlay,
}: AnnotationCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const stopGesture = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stopGesture.current?.(), [])

  function trackPointer(event: ReactPointerEvent, move: (e: PointerEvent) => void, finish?: (completed: boolean) => void) {
    stopGesture.current?.()
    onGestureChange(true)
    const pointerId = event.pointerId
    function onMove(next: PointerEvent) {
      if (next.pointerId === pointerId) move(next)
    }
    function removeListeners() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onFinish)
      window.removeEventListener('pointercancel', onFinish)
      stopGesture.current = undefined
      onGestureChange(false)
    }
    function onFinish(next: PointerEvent) {
      if (next.pointerId !== pointerId) return
      const completed = next.type === 'pointerup'
      if (completed) move(next)
      removeListeners()
      finish?.(completed)
    }
    stopGesture.current = removeListeners
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onFinish)
    window.addEventListener('pointercancel', onFinish)
  }

  const [draft, setDraft] = useState<Draft | null>(null)

  useEffect(() => {
    if (!selectedId) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')) return
      if (e.key === 'Escape') onSelect(null)
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        onRemove(selectedId as string)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedId, onSelect, onRemove])

  function fractionAt(clientX: number, clientY: number) {
    const rect = containerRef.current!.getBoundingClientRect()
    return { x: clamp01((clientX - rect.left) / rect.width), y: clamp01((clientY - rect.top) / rect.height) }
  }

  function startDraw(e: ReactPointerEvent) {
    if (!e.isPrimary || e.button !== 0 || e.target !== containerRef.current || !currentClassId) return
    const start = fractionAt(e.clientX, e.clientY)
    let next = { x: start.x, y: start.y, width: 0, height: 0 }
    setDraft(next)

    function onPointerMove(ev: PointerEvent) {
      const at = fractionAt(ev.clientX, ev.clientY)
      next = {
        x: Math.min(start.x, at.x),
        y: Math.min(start.y, at.y),
        width: Math.abs(at.x - start.x),
        height: Math.abs(at.y - start.y),
      }
      setDraft(next)
    }
    trackPointer(e, onPointerMove, (completed) => {
      if (completed && next.width > MIN_SIZE / view.zoom && next.height > MIN_SIZE / view.zoom) onAdd(next.x, next.y, next.width, next.height)
      else onSelect(null)
      setDraft(null)
    })
  }

  function startMove(e: ReactPointerEvent, box: BoxAnnotation) {
    e.stopPropagation()
    if (!e.isPrimary || e.button !== 0) return
    onSelect(box.id)
    const start = fractionAt(e.clientX, e.clientY)

    function onPointerMove(ev: PointerEvent) {
      const at = fractionAt(ev.clientX, ev.clientY)
      onUpdate(box.id, moveBox(box, at.x - start.x, at.y - start.y))
    }
    trackPointer(e, onPointerMove)
  }

  function startResize(e: ReactPointerEvent, box: BoxAnnotation, handle: Handle) {
    e.stopPropagation()
    if (!e.isPrimary || e.button !== 0) return
    onSelect(box.id)
    const start = fractionAt(e.clientX, e.clientY)

    function onPointerMove(ev: PointerEvent) {
      const at = fractionAt(ev.clientX, ev.clientY)
      onUpdate(box.id, resizeBox(box, handle, at.x - start.x, at.y - start.y, MIN_SIZE / view.zoom))
    }
    trackPointer(e, onPointerMove)
  }

  return (
    <ZoomViewport
      view={view}
      onViewChange={onViewChange}
      size={image ?? { width: 672, height: 504 }}
      toolbar={toolbar}
      className="touch-none"
      layerRef={containerRef}
      layerProps={{
        onPointerDown: startDraw,
        onClick: (e) => {
          if (e.target === containerRef.current) onSelect(null)
        },
        className: `flex flex-col items-center justify-center gap-2 ${currentClassId ? 'cursor-crosshair' : ''}`,
      }}
      fixed={!currentClassId && (
        <p className="pointer-events-none absolute inset-x-6 bottom-3 text-center text-xs text-faint">
          Add or select a class to start drawing boxes.
        </p>
      )}
    >
      {image ? (
        <img src={image.url} alt={image.name} onError={onImageError} draggable={false} className="pointer-events-none absolute inset-0 size-full" />
      ) : (
        <>
          <ImageIcon width={40} height={40} className="pointer-events-none text-faint" />
          <p className="pointer-events-none text-sm text-faint">Sample image</p>
        </>
      )}

      {boxes.map((box) => {
        const color = classes.find((c) => c.id === box.classId)?.color ?? 'var(--color-faint)'
        const selected = box.id === selectedId
        const active = selected || box.id === hoveredId
        return (
          <div
            key={box.id}
            onPointerDown={(e) => startMove(e, box)}
            onMouseEnter={() => onHover(box.id)}
            onMouseLeave={() => onHover(null)}
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              width: `${box.width * 100}%`,
              height: `${box.height * 100}%`,
              borderColor: color,
              backgroundColor: `color-mix(in srgb, ${color} ${active ? 25 : 12}%, transparent)`,
            }}
            className="absolute touch-none cursor-move rounded-[2px] border-2"
          >
            {selected &&
              HANDLES.map((h) => (
                <span
                  key={h}
                  onPointerDown={(e) => startResize(e, box, h)}
                  style={{ borderColor: color }}
                  className={`absolute size-2.5 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 bg-canvas ${HANDLE_POSITION[h]} ${HANDLE_CURSOR[h]}`}
                />
              ))}
          </div>
        )
      })}

      {overlay}

      {draft && (
        <div
          style={{
            left: `${draft.x * 100}%`,
            top: `${draft.y * 100}%`,
            width: `${draft.width * 100}%`,
            height: `${draft.height * 100}%`,
          }}
          className="pointer-events-none absolute rounded-[2px] border-2 border-dashed border-accent-soft bg-accent/10"
        />
      )}
    </ZoomViewport>
  )
}
