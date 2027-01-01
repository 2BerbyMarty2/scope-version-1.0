import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CheckIcon, ChevronDownIcon } from './icons'

export interface DropdownOption<T extends string = string> {
  value: T
  label: string
  /** Shorter text shown in the trigger button when the option is selected. */
  triggerLabel?: string
  /** Optional second line under the label (e.g. a file path). */
  description?: string
  /** Optional monospace styling for `description`. */
  descriptionMono?: boolean
  /** Optional right-aligned metadata (e.g. an item count). */
  meta?: ReactNode
  /** Optional indicator shown in the left icon slot when this option is not selected. */
  leading?: ReactNode
  /** Optional tooltip on the option row. */
  title?: string
  disabled?: boolean
}

export interface DropdownProps<T extends string = string> {
  options: DropdownOption<T>[]
  value: T
  onChange: (value: T) => void
  /** Accessible name for the trigger and listbox (or pair with `<label htmlFor={id}>`). */
  label?: string
  id?: string
  placeholder?: string
  disabled?: boolean
  /** Optional leading icon inside the trigger button. */
  icon?: ReactNode
  /** Optional tooltip on the trigger button. */
  title?: string
  /** Visual density: `'md'` matches standard form fields, `'sm'` fits compact toolbars. */
  size?: 'sm' | 'md'
  /** Horizontal alignment of the popover relative to the trigger button. */
  align?: 'left' | 'right'
  /** Fixed maximum width in px for the popover menu. Defaults to matching the trigger width (min 180px). */
  menuWidth?: number
  /** Extra classes on the trigger button (e.g. `'w-full'`). */
  className?: string
  /** Extra classes for the checkmark icon on the selected option. */
  checkClassName?: string
}

/**
 * Custom dark-themed select built on the HTML Popover API (`popover="auto"`).
 * Opens in the browser's top layer so parent scrolling or rounded cards never clip it,
 * while the browser handles outside-click dismissal, Escape, and focus restoration.
 */
export function Dropdown<T extends string = string>({
  options,
  value,
  onChange,
  label,
  id,
  placeholder = 'Choose…',
  disabled = false,
  icon,
  title,
  size = 'md',
  align = 'left',
  menuWidth,
  className = '',
  checkClassName = 'text-accent-soft',
}: DropdownProps<T>) {
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return

    function place(event: Event) {
      const button = buttonRef.current
      if (!button || (event as ToggleEvent).newState !== 'open') return
      const box = button.getBoundingClientRect()
      const screenWidth = document.documentElement.clientWidth
      const desired = menuWidth ?? Math.max(box.width, 180)
      const width = Math.min(desired, screenWidth - 16)
      const roomBelow = window.innerHeight - box.bottom
      const roomAbove = box.top
      const above = roomBelow < 220 && roomAbove > roomBelow
      const available = above ? roomAbove : roomBelow
      const left = align === 'right' ? box.right - width : box.left

      menu!.style.width = `${width}px`
      menu!.style.left = `${Math.max(8, Math.min(left, screenWidth - width - 8))}px`
      menu!.style.top = above ? 'auto' : `${box.bottom + 6}px`
      menu!.style.bottom = above ? `${window.innerHeight - box.top + 6}px` : 'auto'
      menu!.style.maxHeight = `${Math.max(120, Math.min(320, available - 16))}px`
    }

    function toggled(event: Event) {
      const isOpen = (event as ToggleEvent).newState === 'open'
      setOpen(isOpen)
      if (!isOpen) return
      const selectedItem = menu!.querySelector<HTMLElement>('[role="option"][aria-selected="true"]:not(:disabled)')
      const firstItem = menu!.querySelector<HTMLElement>('[role="option"]:not(:disabled)')
      ;(selectedItem ?? firstItem)?.focus()
    }

    menu.addEventListener('beforetoggle', place)
    menu.addEventListener('toggle', toggled)
    return () => {
      menu.removeEventListener('beforetoggle', place)
      menu.removeEventListener('toggle', toggled)
    }
  }, [align, menuWidth])

  function choose(next: T) {
    onChange(next)
    menuRef.current?.hidePopover()
    buttonRef.current?.focus()
  }

  function onMenuKeyDown(event: KeyboardEvent) {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]:not(:disabled)') ?? [])]
    if (items.length === 0) return
    const at = items.indexOf(document.activeElement as HTMLElement)
    const focusAt = (index: number) => {
      event.preventDefault()
      items[(index + items.length) % items.length]?.focus()
    }
    if (event.key === 'ArrowDown') focusAt(at + 1)
    else if (event.key === 'ArrowUp') focusAt(at - 1)
    else if (event.key === 'Home') focusAt(0)
    else if (event.key === 'End') focusAt(items.length - 1)
    else if (event.key === 'Tab') menuRef.current?.hidePopover()
  }

  const current = options.find((option) => option.value === value)
  const triggerText = current ? (current.triggerLabel ?? current.label) : placeholder
  const sizeClass = size === 'sm' ? 'gap-1.5 px-2 py-1.5 text-xs' : 'gap-2 px-3 py-1.5 text-sm'
  const optionTextClass = size === 'sm' ? 'text-xs' : 'text-sm'

  return (
    <>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        popoverTarget={menuId}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={title ?? current?.title}
        onKeyDown={(event) => {
          if (disabled) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            menuRef.current?.showPopover()
          }
        }}
        className={`inline-flex cursor-pointer items-center justify-between rounded-md border border-line bg-field text-fg transition-colors hover:bg-line aria-expanded:bg-line focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-50 ${sizeClass} ${className}`}
      >
        {icon && <span className="shrink-0">{icon}</span>}
        <span className={`min-w-0 flex-1 truncate text-left ${current ? '' : 'text-faint'}`}>{triggerText}</span>
        <ChevronDownIcon width={size === 'sm' ? 12 : 14} height={size === 'sm' ? 12 : 14} className="shrink-0 text-faint" />
      </button>

      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        role="listbox"
        aria-label={label}
        onKeyDown={onMenuKeyDown}
        className="fixed m-0 overflow-y-auto rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl [scrollbar-width:thin]"
      >
        {options.map((option) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="option"
              disabled={option.disabled}
              aria-selected={selected}
              title={option.title}
              onClick={() => choose(option.value)}
              className={`flex w-full cursor-pointer gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-40 ${
                option.description ? 'items-start' : 'items-center'
              } ${selected ? 'bg-white/[0.04] font-medium text-fg' : 'text-muted hover:text-fg'}`}
            >
              <span className={`grid size-4 shrink-0 place-items-center ${option.description ? 'mt-0.5' : ''}`}>
                {selected
                  ? <CheckIcon width={14} height={14} className={checkClassName} />
                  : option.leading}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate ${optionTextClass}`}>{option.label}</span>
                {option.description && (
                  <span
                    className={`block truncate text-xs text-faint ${option.descriptionMono ? 'font-mono' : ''}`}
                    title={option.description}
                  >
                    {option.description}
                  </span>
                )}
              </span>
              {option.meta !== undefined && (
                <span className="shrink-0 text-xs tabular-nums text-faint">{option.meta}</span>
              )}
            </button>
          )
        })}
      </div>
    </>
  )
}
