export type CanvasTool = 'select' | 'draw' | 'pan'

const paths = {
  select: 'M4 3l15 11-7 1-4 6z',
  draw: 'M6 4h12M6 20h12M4 6v12M20 6v12M2 2h4v4H2zM18 2h4v4h-4zM2 18h4v4H2zM18 18h4v4h-4z',
  pan: 'M7 12V5a1.5 1.5 0 013 0v6-8a1.5 1.5 0 013 0v8-7a1.5 1.5 0 013 0v8-5a1.5 1.5 0 013 0v8a7 7 0 01-12 5l-5-7a1.6 1.6 0 012-2l3 3z',
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  undo: 'M8 4L3 9l5 5M3 9h11a6 6 0 010 12h-3',
  redo: 'M16 4l5 5-5 5M21 9H10a6 6 0 000 12h3',
}

export function CanvasIcon({ name, off }: { name: keyof typeof paths; off?: boolean }) {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
      {off && <path d="M3 3l18 18" />}
    </svg>
  )
}

const tools = [
  ['select', 'Select and move'],
  ['draw', 'Draw box'],
  ['pan', 'Pan zoomed image'],
] as const
const button = 'grid size-8 place-items-center rounded-md border border-transparent hover:bg-field focus-visible:outline-accent-soft aria-pressed:border-accent-soft aria-pressed:bg-accent/20 aria-pressed:text-accent-soft'

export function CanvasTools({ tool, choose, visible, toggle }: {
  tool: CanvasTool
  choose: (tool: CanvasTool) => void
  visible: boolean
  toggle: () => void
}) {
  const label = visible ? 'Hide boxes' : 'Show boxes'
  return (
    <div role="group" aria-label="Drawing tools" className="flex shrink-0 gap-1 self-start rounded-lg border border-line-hover bg-canvas/95 p-1 shadow-lg sm:flex-col">
      {tools.map(([id, title]) => (
        <button key={id} type="button" aria-label={title} title={title} aria-pressed={tool === id} className={button} onClick={() => choose(id)}>
          <CanvasIcon name={id} />
        </button>
      ))}
      <div className="border-l border-line pl-1 sm:border-l-0 sm:border-t sm:pl-0 sm:pt-1">
        <button type="button" aria-label={label} title={label} className={button} onClick={toggle}>
          <CanvasIcon name="eye" off={!visible} />
        </button>
      </div>
    </div>
  )
}
