import { useEffect, useId, useRef, useState } from 'react'
import { btnSecondary } from '../../styles'
import { ChevronDownIcon, PlusIcon } from '../ui/icons'
import { CATEGORY_LABELS, OP_DEFINITIONS, type OpCategory, type OpDefinition } from '@scope/shared/preprocessSteps'

const POPOVER_WIDTH = 280
const CATEGORY_ORDER: OpCategory[] = ['color', 'enhancement', 'filters', 'threshold', 'morphology', 'geometry', 'edges']

interface AddStepMenuProps {
  onAdd: (def: OpDefinition) => void
}

// The "+ Add step" popover, grouped by category — same popover mechanics (`popover="auto"` +
// `beforetoggle` positioning) as the Graph tab's "Add model"/"Add directory" menus.
export function AddStepMenu({ onAdd }: AddStepMenuProps) {
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const menu = menuRef.current
    if (!menu) return

    function place(e: Event) {
      const button = buttonRef.current
      if (!button || (e as ToggleEvent).newState !== 'open') return
      const box = button.getBoundingClientRect()
      const screenWidth = document.documentElement.clientWidth
      const width = Math.min(POPOVER_WIDTH, screenWidth - 16)
      menu!.style.width = `${width}px`
      menu!.style.left = `${Math.max(8, Math.min(box.left, screenWidth - width - 8))}px`
      menu!.style.top = `${box.bottom + 6}px`
    }
    function toggled(e: Event) {
      setOpen((e as ToggleEvent).newState === 'open')
    }
    menu.addEventListener('beforetoggle', place)
    menu.addEventListener('toggle', toggled)
    return () => {
      menu.removeEventListener('beforetoggle', place)
      menu.removeEventListener('toggle', toggled)
    }
  }, [])

  function choose(def: OpDefinition) {
    onAdd(def)
    menuRef.current?.hidePopover()
    buttonRef.current?.focus()
  }

  return (
    <>
      <button ref={buttonRef} type="button" popoverTarget={menuId} aria-haspopup="listbox" aria-expanded={open} className={`${btnSecondary} w-full justify-center`}>
        <PlusIcon width={14} height={14} />
        Add step
        <ChevronDownIcon width={14} height={14} />
      </button>

      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        role="listbox"
        aria-label="Add a preprocessing step"
        className="fixed m-0 max-h-96 overflow-y-auto rounded-lg border border-line bg-canvas p-1 text-fg shadow-2xl"
      >
        {CATEGORY_ORDER.map((category) => {
          const defs = OP_DEFINITIONS.filter((d) => d.category === category)
          if (defs.length === 0) return null
          return (
            <div key={category} className="mb-1 last:mb-0">
              <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-faint">{CATEGORY_LABELS[category]}</p>
              {defs.map((def) => (
                <button
                  key={def.op}
                  type="button"
                  role="option"
                  onClick={() => choose(def)}
                  className="flex w-full cursor-pointer flex-col items-start rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft"
                >
                  <span className="text-sm">{def.label}</span>
                  <span className="text-xs text-faint">{def.description}</span>
                </button>
              ))}
            </div>
          )
        })}
      </div>
    </>
  )
}
