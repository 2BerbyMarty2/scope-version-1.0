import { useEffect, useRef, type ReactNode } from 'react'
import { CloseIcon } from './icons'

const sizes = { md: 'max-w-md', lg: 'max-w-lg', xl: 'max-w-3xl', '2xl': 'max-w-5xl' }

interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  size?: keyof typeof sizes
  // Adds a close (X) button beside the title.
  closeButton?: boolean
  // Set while something is in flight that the dialog has to stay open for.
  locked?: boolean
}

// A modal built on the native <dialog> element: it traps focus, closes on
// Escape, and dims the page behind it. Children are only mounted while open,
// so forms inside start fresh each time. Clicking the dimmed backdrop closes it,
// except when that click was only dismissing a menu (popover) that was open.
export function Dialog({ open, onClose, title, children, size = 'md', locked = false, closeButton = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  // Whether a menu was open when the press began; the browser closes it before the click arrives.
  const menuOpenOnPress = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      // Escape can get through while focus is on a disabled button: open it again.
      onClose={() => { if (locked && open) ref.current?.showModal(); else onClose() }}
      onCancel={(e) => { if (locked) e.preventDefault() }}
      onKeyDown={(e) => { if (locked && e.key === 'Escape') e.preventDefault() }}
      onPointerDown={() => {
        menuOpenOnPress.current = document.querySelector(':popover-open') !== null
      }}
      onClick={(e) => {
        // Clicks on the dimmed backdrop land on the <dialog> itself.
        if (e.target === ref.current && !menuOpenOnPress.current && !locked) onClose()
      }}
      className={`m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] overflow-y-auto ${sizes[size]} rounded-lg border border-line bg-canvas text-fg shadow-2xl backdrop:bg-black/50`}
    >
      {open && (
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 break-words text-lg font-semibold tracking-tight">{title}</h2>
            {closeButton && (
              <button
                type="button"
                aria-label="Close"
                disabled={locked}
                onClick={onClose}
                className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
              >
                <CloseIcon />
              </button>
            )}
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}
