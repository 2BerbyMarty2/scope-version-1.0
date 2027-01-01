import {
  useEffect, useRef, useState, type Dispatch, type HTMLAttributes, type PointerEvent as ReactPointerEvent,
  type ReactNode, type Ref, type SetStateAction,
} from 'react'
import { ImageIcon } from '../ui/icons'
import { btnSecondary } from '../../styles'
import { shortcutBlocked } from './shortcuts'
import { FIT, MAX_ZOOM, panBy, wheelZoomFactor, ZOOM_STEP, zoomAt, type View } from './viewMath'

export const toolButton = `${btnSecondary} min-w-8 px-2 py-1 text-xs disabled:pointer-events-none`

interface ZoomViewportProps {
  view: View
  onViewChange: Dispatch<SetStateAction<View>>
  // The picture's pixels. The viewport takes its shape and grows to fill its parent, which
  // needs a definite height.
  size: { width: number; height: number }
  // Before the zoom buttons.
  toolbar?: ReactNode
  name?: string
  panTool?: boolean
  tools?: ReactNode
  // The zoomed layer, which is exactly the picture's box. Fractions of it are fractions of the image.
  layerRef?: Ref<HTMLDivElement>
  layerProps?: HTMLAttributes<HTMLDivElement>
  // Over the viewport, not zoomed.
  fixed?: ReactNode
  className?: string
  children: ReactNode
}

// A picture that can be zoomed (Ctrl/Cmd+wheel, pinch, buttons, + - 0) and panned (scroll,
// Space+drag, middle-button drag, arrow keys). The layer is resized rather than scaled, so borders,
// handles and text inside it keep their size.
export function ZoomViewport({
  view, onViewChange, size, toolbar, name, tools, panTool, layerRef, layerProps, fixed, className = '', children,
}: ZoomViewportProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [spaceHeld, setSpaceHeld] = useState(false)
  // The same, for the key handlers, which have to cancel the key while it is being handled.
  const holding = useRef(false)
  const [panning, setPanning] = useState(false)
  const hovered = useRef(false)
  const panned = useRef(false)
  const stopPan = useRef<(() => void) | undefined>(undefined)
  const zoomed = view.zoom > 1

  useEffect(() => () => stopPan.current?.(), [])

  // Listened to directly: React's wheel listeners are passive, and the page would zoom as well.
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const point = (clientX: number, clientY: number) => {
      const rect = element.getBoundingClientRect()
      return [(clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height] as const
    }
    function onWheel(event: WheelEvent) {
      const rect = element!.getBoundingClientRect()
      // Some mice report lines or pages instead of pixels.
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const [px, py] = point(event.clientX, event.clientY)
        onViewChange((current) => zoomAt(current, current.zoom * wheelZoomFactor(event.deltaY * unit), px, py))
        return
      }
      // At fit the wheel scrolls the page as usual.
      if (element!.dataset.zoomed !== 'true') return
      event.preventDefault()
      const sideways = event.shiftKey && !event.deltaX
      const dx = (sideways ? event.deltaY : event.deltaX) * unit
      const dy = (sideways ? 0 : event.deltaY) * unit
      onViewChange((current) => panBy(current, -dx / rect.width, -dy / rect.height))
    }
    // Safari reports a trackpad pinch as gesture events instead.
    let scale = 1
    function onGestureStart(event: Event) {
      event.preventDefault()
      scale = 1
    }
    function onGestureChange(event: Event) {
      event.preventDefault()
      const gesture = event as Event & { scale: number; clientX: number; clientY: number }
      const factor = gesture.scale / scale
      scale = gesture.scale
      const [px, py] = point(gesture.clientX, gesture.clientY)
      onViewChange((current) => zoomAt(current, current.zoom * factor, px, py))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    element.addEventListener('gesturestart', onGestureStart)
    element.addEventListener('gesturechange', onGestureChange)
    return () => {
      element.removeEventListener('wheel', onWheel)
      element.removeEventListener('gesturestart', onGestureStart)
      element.removeEventListener('gesturechange', onGestureChange)
    }
  }, [onViewChange])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || shortcutBlocked(event.target)) return
      const target = event.target
      if (event.key === ' ') {
        // Elsewhere, Space still presses the focused button or scrolls the page.
        const here = hovered.current || target === document.body || (target instanceof Node && ref.current?.contains(target))
        if (!here || ref.current?.dataset.zoomed !== 'true') return
        event.preventDefault()
        holding.current = true
        setSpaceHeld(true)
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        onViewChange((current) => zoomAt(current, current.zoom * ZOOM_STEP))
      } else if (event.key === '-') {
        event.preventDefault()
        onViewChange((current) => zoomAt(current, current.zoom / ZOOM_STEP))
      } else if (event.key === '0') {
        event.preventDefault()
        onViewChange(FIT)
      } else if (target === ref.current && event.key.startsWith('Arrow') && ref.current?.dataset.zoomed === 'true') {
        event.preventDefault()
        const dx = event.key === 'ArrowLeft' ? 0.1 : event.key === 'ArrowRight' ? -0.1 : 0
        const dy = event.key === 'ArrowUp' ? 0.1 : event.key === 'ArrowDown' ? -0.1 : 0
        onViewChange((current) => panBy(current, dx, dy))
      }
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.key !== ' ' || !holding.current) return
      event.preventDefault()
      release()
    }
    function release() {
      holding.current = false
      setSpaceHeld(false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', release)
    }
  }, [onViewChange])

  // In the capture phase, so that a pan never also draws or moves a box.
  function startPan(event: ReactPointerEvent) {
    panned.current = false
    if (panTool && !zoomed) {
      event.stopPropagation()
      return
    }
    if (!zoomed || !event.isPrimary || !(event.button === 1 || (event.button === 0 && (spaceHeld || panTool)))) return
    event.preventDefault()
    event.stopPropagation()
    stopPan.current?.()
    panned.current = true
    setPanning(true)
    const pointerId = event.pointerId
    let last = { x: event.clientX, y: event.clientY }
    function onMove(next: PointerEvent) {
      const rect = ref.current?.getBoundingClientRect()
      if (next.pointerId !== pointerId || !rect) return
      const dx = (next.clientX - last.x) / rect.width
      const dy = (next.clientY - last.y) / rect.height
      last = { x: next.clientX, y: next.clientY }
      onViewChange((current) => panBy(current, dx, dy))
    }
    function stop() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      stopPan.current = undefined
      setPanning(false)
    }
    function onEnd(next: PointerEvent) {
      if (next.pointerId === pointerId) stop()
    }
    stopPan.current = stop
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  const ratio = size.width / size.height
  const percent = `${Math.round(view.zoom * 100)}%`

  return (
    <div className="flex size-full min-w-0 flex-col items-center gap-2">
      <div className="flex w-full flex-wrap items-center justify-end gap-x-2 gap-y-1 border-b border-line bg-panel px-3 py-2">
        <div className="mr-auto flex min-w-0 basis-full items-center gap-2 text-sm sm:flex-1">
          <ImageIcon width={16} height={16} className="shrink-0 text-muted" />
          <span className="truncate font-medium" title={name}>{name ?? 'Practice sample'}</span>
          <span className="shrink-0 border-l border-line pl-2 text-xs tabular-nums text-muted">{size.width} × {size.height}</span>
        </div>
        {toolbar}
        <div role="group" aria-label="Zoom" className="flex items-center gap-1">
          <button type="button" className={toolButton} aria-label="Zoom out" title="Zoom out (-)" disabled={!zoomed}
            onClick={() => onViewChange((current) => zoomAt(current, current.zoom / ZOOM_STEP))}>−</button>
          <span aria-live="polite" className="w-11 text-center text-xs tabular-nums text-muted">{percent}</span>
          <button type="button" className={toolButton} aria-label="Zoom in" title="Zoom in (+)" disabled={view.zoom >= MAX_ZOOM}
            onClick={() => onViewChange((current) => zoomAt(current, current.zoom * ZOOM_STEP))}>+</button>
          <button type="button" className={toolButton} title="Fit the image (0)" disabled={!zoomed}
            onClick={() => onViewChange(FIT)}>Fit</button>
        </div>
      </div>
      {/* Reserve balanced side gutters on sm+ so floating the left tool rail never shifts the image when switching tabs, while keeping tools outside the image pixels. */}
      <div className="relative mb-2 flex min-h-0 w-[calc(100%-1rem)] flex-1 flex-col gap-2 sm:flex-row sm:px-12">
        {tools && <div className="shrink-0 sm:absolute sm:left-0 sm:top-0 sm:z-10">{tools}</div>}
        <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center [container-type:size]">
          <div
            ref={ref}
            role="group"
            aria-label="Image view. Plus and minus zoom, 0 fits, arrow keys move a zoomed image."
            tabIndex={0}
            data-zoomed={zoomed}
            onPointerEnter={() => { hovered.current = true }}
            onPointerLeave={() => { hovered.current = false }}
            onPointerDownCapture={startPan}
            onClickCapture={(event) => {
              if (!panned.current) return
              panned.current = false
              event.stopPropagation()
            }}
            // Stops the browser's own middle-button scrolling.
            onMouseDown={(event) => { if (event.button === 1) event.preventDefault() }}
            style={{
              aspectRatio: `${size.width} / ${size.height}`,
              width: `min(100cqw, calc(100cqh * ${ratio}))`,
            }}
            className={`relative shrink-0 select-none overflow-hidden rounded-md bg-field focus-visible:outline-2 focus-visible:outline-accent-soft ${
              panning ? 'cursor-grabbing [&_*]:!cursor-grabbing' : (spaceHeld || panTool) && zoomed ? 'cursor-grab [&_*]:!cursor-grab' : ''
            } ${className}`}
          >
            <div
              {...layerProps}
              ref={layerRef}
              className={`absolute ${layerProps?.className ?? ''}`}
              style={{ left: `${view.x * 100}%`, top: `${view.y * 100}%`, width: `${view.zoom * 100}%`, height: `${view.zoom * 100}%` }}
            >
              {children}
            </div>
            {fixed}
          </div>
        </div>
      </div>
    </div>
  )
}
