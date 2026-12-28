import { useEffect } from 'react'

// Sets the browser tab title while a page is showing, and puts the old one back after.
export function usePageTitle(title: string) {
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => {
      document.title = previous
    }
  }, [title])
}
