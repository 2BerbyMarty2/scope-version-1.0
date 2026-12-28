import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { DIRECTORY_ACCESS_HINTS, DIRECTORY_ACCESS_LABELS, type DirectoryAccess } from '@scope/shared/types'
import { CheckIcon, ChevronDownIcon } from '../ui/icons'

const OPTIONS = Object.keys(DIRECTORY_ACCESS_LABELS) as DirectoryAccess[]

// The menu's width in px, or less on a screen that is narrower.
const MENU_WIDTH = 320

interface AccessMenuProps {
  value: DirectoryAccess
  onChange: (value: DirectoryAccess) => void
  // The accessible name of the button, e.g. which directory it is for.
  label: string
}

// What a project does with a directory, chosen from a small menu that says what each
// choice means. The menu is a popover, which opens in the browser's top layer, so a dialog's
// scrolling or a list's rounded corners can't cut it off. The browser handles clicking
// outside and Escape (and puts focus back on the button); arrow keys move through the choices.
export function AccessMenu({ value, onChange, label }: AccessMenuProps) {
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return

    // Placed before it opens, from the button's position alone (its right edge lines up with the
    // button's, kept on screen, and it hangs from the button's top or bottom edge), so it never
    // shows in the wrong place first.
    function place(e: Event) {
      const button = buttonRef.current
      if (!button || (e as ToggleEvent).newState !== 'open') return
      const box = button.getBoundingClientRect()
      const screenWidth = document.documentElement.clientWidth
      const width = Math.min(MENU_WIDTH, screenWidth - 16)
      const roomBelow = window.innerHeight - box.bottom
      const above = roomBelow < 200 && box.top > roomBelow
      menu!.style.width = `${width}px`
      menu!.style.left = `${Math.max(8, Math.min(box.right - width, screenWidth - width - 8))}px`
      menu!.style.top = above ? 'auto' : `${box.bottom + 6}px`
      menu!.style.bottom = above ? `${window.innerHeight - box.top + 6}px` : 'auto'
    }
    function toggled(e: Event) {
      const isOpen = (e as ToggleEvent).newState === 'open'
      setOpen(isOpen)
      if (isOpen) menu!.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    }
    menu.addEventListener('beforetoggle', place)
    menu.addEventListener('toggle', toggled)
    return () => {
      menu.removeEventListener('beforetoggle', place)
      menu.removeEventListener('toggle', toggled)
    }
  }, [])

  function choose(next: DirectoryAccess) {
    onChange(next)
    menuRef.current?.hidePopover()
    buttonRef.current?.focus()
  }

  function onMenuKeyDown(e: KeyboardEvent) {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const focusAt = (i: number) => {
      e.preventDefault()
      items[(i + items.length) % items.length]?.focus()
    }
    if (e.key === 'ArrowDown') focusAt(at + 1)
    else if (e.key === 'ArrowUp') focusAt(at - 1)
    else if (e.key === 'Home') focusAt(0)
    else if (e.key === 'End') focusAt(items.length - 1)
    else if (e.key === 'Tab') menuRef.current?.hidePopover()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={DIRECTORY_ACCESS_HINTS[value]}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            menuRef.current?.showPopover()
          }
        }}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-field py-1 pl-2 pr-1.5 text-xs text-muted transition-colors hover:bg-line hover:text-fg aria-expanded:bg-line aria-expanded:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft"
      >
        {DIRECTORY_ACCESS_LABELS[value]}
        <ChevronDownIcon width={14} height={14} />
      </button>

      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        role="listbox"
        aria-label="What the project does with this directory"
        onKeyDown={onMenuKeyDown}
        className="fixed m-0 rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl"
      >
        {OPTIONS.map((option) => {
          const selected = option === value
          return (
            <button
              key={option}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => choose(option)}
              className="flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
            >
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center text-accent-soft">
                {selected && <CheckIcon width={14} height={14} />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm">{DIRECTORY_ACCESS_LABELS[option]}</span>
                <span className="block text-xs text-faint">{DIRECTORY_ACCESS_HINTS[option]}</span>
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}
