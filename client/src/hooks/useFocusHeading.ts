import { useEffect, useRef } from 'react'

// Moves focus to a page's main heading when the page (or `key`) changes, so
// screen reader and keyboard users land at the top of the new page. The heading
// needs tabIndex={-1}.
export function useFocusHeading(key: string) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
  }, [key])
  return ref
}
