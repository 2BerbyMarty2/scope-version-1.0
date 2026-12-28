import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { directoryName } from '@scope/shared/directories'
import type { ProjectDirectory } from '@scope/shared/types'
import { CheckIcon, ChevronDownIcon } from '../ui/icons'

// The menu's width in px, or less on a screen that is narrower.
const MENU_WIDTH = 320

interface DirectoryMenuProps {
  directories: ProjectDirectory[]
  value: string
  onChange: (id: string) => void
  // The accessible name of the button, e.g. what it is choosing a directory for.
  label: string
  placeholder?: string
}

// Picks one of the project's assigned directories - the same popover pattern as AccessMenu,
// and for the same reason: a native <select>'s open list ignores the page's dark theme, so
// it opens in the browser's top layer instead (a card's rounded corners or scrolling can't
// cut it off), the browser handles clicking outside, Escape and returning focus, and arrow
// keys move through the choices.
export function DirectoryMenu({ directories, value, onChange, label, placeholder = 'Choose a directory…' }: DirectoryMenuProps) {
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

  function choose(next: string) {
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

  const current = directories.find((d) => d.id === value)

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={current?.path}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            menuRef.current?.showPopover()
          }
        }}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-line bg-field px-3 py-1.5 text-sm text-fg transition-colors hover:bg-line aria-expanded:bg-line focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent-soft"
      >
        <span className={`truncate ${current ? '' : 'text-faint'}`}>{current ? directoryName(current.path) : placeholder}</span>
        <ChevronDownIcon width={14} height={14} className="shrink-0 text-faint" />
      </button>

      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        role="listbox"
        aria-label={label}
        onKeyDown={onMenuKeyDown}
        className="fixed m-0 rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl"
      >
        {directories.map((d) => {
          const selected = d.id === value
          return (
            <button
              key={d.id}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => choose(d.id)}
              className="flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
            >
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center text-accent-soft">
                {selected && <CheckIcon width={14} height={14} />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm">{directoryName(d.path)}</span>
                <span className="block truncate font-mono text-xs text-faint" title={d.path}>
                  {d.path}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}
