const button =
  'inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-soft disabled:opacity-50'

export const btnPrimary = `${button} bg-accent text-white hover:bg-accent-hover`
export const btnSecondary = `${button} border border-line bg-field text-fg hover:bg-line`
export const btnDanger = `${button} bg-danger text-white hover:brightness-110`

export const inputField =
  'rounded-md border border-line bg-field px-3 py-1.5 text-sm placeholder:text-faint focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent aria-invalid:border-danger-soft'
