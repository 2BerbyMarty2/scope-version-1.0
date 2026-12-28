import type { ReactNode } from 'react'

interface PanelProps {
  id: string
  title: string
  action?: ReactNode
  // Removes the padding, for content (like a list of rows) that brings its own.
  flush?: boolean
  children: ReactNode
}

// A titled, bordered section of the model page.
export function Panel({ id, title, action, flush = false, children }: PanelProps) {
  return (
    <section aria-labelledby={id} className="overflow-hidden rounded-lg border border-line bg-panel">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        {action}
      </div>
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  )
}
