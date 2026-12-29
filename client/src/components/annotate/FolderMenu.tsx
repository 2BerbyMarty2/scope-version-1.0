import { useEffect, useId, useRef } from 'react'
import { MoreIcon } from '../ui/icons'

const MENU_WIDTH = 240

const item =
  'w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-40'

// The rarely used actions on the open folder. A popover, so the panel's scrolling can't clip it;
// the browser handles clicking outside, Escape and returning focus.
export function FolderMenu({ actions, note, disabled }: {
  actions: { label: string; run: () => void }[]
  note?: string
  disabled: boolean
}) {
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    // Placed before it opens, its right edge on the button's.
    function place(event: Event) {
      const button = buttonRef.current
      if (!button || (event as ToggleEvent).newState !== 'open') return
      const box = button.getBoundingClientRect()
      menu!.style.left = `${Math.max(8, box.right - MENU_WIDTH)}px`
      menu!.style.top = `${box.bottom + 6}px`
    }
    menu.addEventListener('beforetoggle', place)
    return () => menu.removeEventListener('beforetoggle', place)
  }, [])

  return (
    <>
      <button ref={buttonRef} type="button" popoverTarget={menuId} aria-label="Folder actions" title="Folder actions"
        className="grid size-8 cursor-pointer place-items-center rounded-md border border-line bg-field text-muted transition-colors hover:bg-line hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft">
        <MoreIcon />
      </button>
      <div ref={menuRef} id={menuId} popover="auto" style={{ width: MENU_WIDTH }}
        className="fixed m-0 rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl">
        {actions.map(({ label, run }) => (
          <button key={label} type="button" disabled={disabled} className={item}
            onClick={() => { menuRef.current?.hidePopover(); run() }}>
            {label}
          </button>
        ))}
        {note && <p className="border-t border-line px-2 pt-2 pb-1 text-xs text-faint">{note}</p>}
      </div>
    </>
  )
}
