import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { ImageIcon } from '../ui/icons'
import { clamp01, type AnnotationClass, type BoxAnnotation } from './types'
import { moveBox, resizeBox, type View } from './viewMath'
import { CanvasTools, type CanvasTool } from './CanvasTools'
import { shortcutBlocked } from './shortcuts'
import { ZoomViewport } from './ZoomViewport'

// Below this fraction of what is on screen, a drag is treated as a stray click, not a drawn box.
const MIN_SIZE = 0.02

const HANDLES = ['nw', 'ne', 'sw', 'se', 'n', 'e', 's', 'w'] as const
type Handle = (typeof HANDLES)[number]

// Absolute offsets start inside the 2px border. Center each handle on the
// stroke, translating outward from the two edges it is anchored to.
const HANDLE_POSITION: Record<Handle, string> = {
  n: 'left-1/2 -top-px -translate-x-1/2 -translate-y-1/2',
  s: 'left-1/2 -bottom-px -translate-x-1/2 translate-y-1/2',
  e: '-right-px top-1/2 translate-x-1/2 -translate-y-1/2',
  w: '-left-px top-1/2 -translate-x-1/2 -translate-y-1/2',
  nw: '-left-px -top-px -translate-x-1/2 -translate-y-1/2',
  ne: '-right-px -top-px translate-x-1/2 -translate-y-1/2',
  sw: '-left-px -bottom-px -translate-x-1/2 translate-y-1/2',
  se: '-right-px -bottom-px translate-x-1/2 translate-y-1/2',
}
const HANDLE_CURSOR: Record<Handle, string> = {
  n: 'cursor-ns-resize',
  s: 'cursor-ns-resize',
  e: 'cursor-ew-resize',
  w: 'cursor-ew-resize',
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
  tool: CanvasTool
  chooseTool: (tool: CanvasTool) => void
  hidden: Set<string>
  visible: boolean
  toggleVisible: () => void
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
  locked?: boolean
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
  toolbar, tool, chooseTool, hidden, visible, toggleVisible,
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
  locked = false,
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

  const [draft, setDraft] = useState<(Draft & { endX: number; endY: number }) | null>(null)
  const [resizing, setResizing] = useState<string>()
  const drawing = !locked && tool === 'draw' && !!currentClassId && visible
  const activeClass = classes.find((item) => item.id === currentClassId)
  const size = image ?? { width: 672, height: 504 }
  const dimensions = (rect: Draft) => `${Math.round(rect.width * size.width)} × ${Math.round(rect.height * size.height)} px`

  useEffect(() => {
    if (locked || !selectedId || !visible || hidden.has(selectedId)) return
    function onKeyDown(e: KeyboardEvent) {
      if (shortcutBlocked(e.target)) return
      if (e.key === 'Escape') onSelect(null)
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        onRemove(selectedId as string)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [locked, selectedId, onSelect, onRemove, visible, hidden])

  function fractionAt(clientX: number, clientY: number) {
    const rect = containerRef.current!.getBoundingClientRect()
    return { x: clamp01((clientX - rect.left) / rect.width), y: clamp01((clientY - rect.top) / rect.height) }
  }

  function startDraw(e: ReactPointerEvent) {
    if (!e.isPrimary || e.button !== 0 || e.target !== containerRef.current || !drawing) return
    const start = fractionAt(e.clientX, e.clientY)
    let next = { x: start.x, y: start.y, width: 0, height: 0, endX: start.x, endY: start.y }
    setDraft(next)

    function onPointerMove(ev: PointerEvent) {
      const at = fractionAt(ev.clientX, ev.clientY)
      next = {
        endX: at.x, endY: at.y,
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
    if (locked || !e.isPrimary || e.button !== 0) return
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
    if (locked || !e.isPrimary || e.button !== 0) return
    onSelect(box.id)
    const start = fractionAt(e.clientX, e.clientY)

    function onPointerMove(ev: PointerEvent) {
      const at = fractionAt(ev.clientX, ev.clientY)
      onUpdate(box.id, resizeBox(box, handle, at.x - start.x, at.y - start.y, MIN_SIZE / view.zoom))
    }
    setResizing(box.id)
    trackPointer(e, onPointerMove, () => setResizing(undefined))
  }

  return (
    <ZoomViewport
      view={view}
      onViewChange={onViewChange}
      size={size}
      name={image?.name}
      panTool={tool === 'pan'}
      tools={<CanvasTools tool={tool} choose={chooseTool} visible={visible} toggle={toggleVisible} />}
      toolbar={toolbar}
      className="touch-none"
      layerRef={containerRef}
      layerProps={{
        onPointerDown: startDraw,
        onClick: (e) => {
          if (!drawing && tool === 'select' && e.target === containerRef.current) onSelect(null)
        },
        className: `flex flex-col items-center justify-center gap-2 ${drawing ? 'cursor-crosshair' : ''}`,
      }}
      fixed={tool === 'draw' && !currentClassId && (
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

      {visible && boxes.map((box) => {
        if (hidden.has(box.id)) return null
        const cls = classes.find((c) => c.id === box.classId)
        const color = cls?.color ?? 'var(--color-faint)'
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
              backgroundColor: `color-mix(in srgb, ${color} ${active ? 12 : 5}%, transparent)`,
            }}
            className={`absolute touch-none cursor-move border-2 ${selected ? 'z-10' : ''}`}
          >
            <span className={`pointer-events-none absolute ${(box.x + box.width / 2) * view.zoom + view.x > 0.75 ? '-right-0.5' : '-left-0.5'} max-w-44 truncate rounded-t px-1.5 py-0.5 text-xs font-semibold text-white [text-shadow:0_1px_2px_black] ${box.y * view.zoom + view.y < 0.06 ? 'top-0' : 'bottom-full'}`}
              style={{ backgroundColor: color }}>{cls?.name}</span>
            {resizing === box.id && <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-canvas/95 px-2 py-1 text-xs whitespace-nowrap tabular-nums">{dimensions(box)}</span>}
            {selected &&
              HANDLES.map((h) => (
                <span
                  key={h} data-handle={h}
                  onPointerDown={(e) => startResize(e, box, h)}
                  style={{ borderColor: color }}
                  className={`absolute size-2.5 touch-none rounded-[2px] border-2 bg-white ${HANDLE_POSITION[h]} ${HANDLE_CURSOR[h]}`}
                />
              ))}
          </div>
        )
      })}

      {visible && overlay}

      {draft && (
        <div className="pointer-events-none absolute inset-0 z-20">
          <div className="absolute inset-y-0 w-px bg-white/70" style={{ left: `${draft.endX * 100}%` }} />
          <div className="absolute inset-x-0 h-px bg-white/70" style={{ top: `${draft.endY * 100}%` }} />
          <div className="absolute border-2" style={{
            left: `${draft.x * 100}%`, top: `${draft.y * 100}%`,
            width: `${draft.width * 100}%`, height: `${draft.height * 100}%`,
            borderColor: activeClass?.color,
          }}>
            <span className={`absolute ${draft.y * view.zoom + view.y < 0.06 ? 'top-0' : 'bottom-full'} -left-0.5 max-w-44 truncate rounded-t px-1.5 py-0.5 text-xs font-semibold text-white [text-shadow:0_1px_2px_black]`}
              style={{ backgroundColor: activeClass?.color }}>{activeClass?.name}</span>
          </div>
          <span className={`absolute rounded bg-canvas/95 px-2 py-1 text-xs whitespace-nowrap tabular-nums ${draft.endX * view.zoom + view.x > 0.65 ? '-translate-x-full -ml-2' : 'ml-2'} ${draft.endY * view.zoom + view.y > 0.85 ? '-translate-y-full -mt-2' : 'mt-2'}`}
            style={{ left: `${draft.endX * 100}%`, top: `${draft.endY * 100}%` }}>{dimensions(draft)}</span>
        </div>
      )}
    </ZoomViewport>
  )
}
