import type { ReactNode } from 'react'
import { ExternalLinkIcon } from './icons'

// A link to another website, opened in a new tab.
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex items-baseline gap-1.5 text-accent-soft underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-soft"
    >
      <span>{children}</span>
      <ExternalLinkIcon width={12} height={12} className="self-center" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )
}
