import { useCallback, useEffect, useRef, useState } from 'react'

const POLL_MS = 3000

// One card's data. Reads again when `version` changes or on retry, and keeps asking while `active`
// says there is work under way. The last good answer stays on screen when a later read fails.
export function useLoad<T>(load: () => Promise<T>, version: number, active?: (data: T) => boolean) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const live = useRef(false)

  useEffect(() => {
    let current = true
    let timer: number | undefined
    async function read() {
      try {
        const value = await load()
        if (!current) return
        setData(() => value)
        setError('')
        live.current = !!active?.(value)
      } catch (failure) {
        if (!current) return
        setError(failure instanceof Error ? failure.message : 'This could not be loaded.')
      }
      if (live.current) timer = window.setTimeout(read, POLL_MS)
    }
    void read()
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [load, active, version, attempt])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  return { data, error, retry }
}
