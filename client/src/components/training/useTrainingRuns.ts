import { useCallback, useEffect, useRef, useState } from 'react'
import type { Run, RunDetail } from '@scope/shared/trainingSchema'
import { trainingApi } from './api'
import { isActive } from './runs'

const POLL_MS = 2000
// With nothing running, a run can still appear: an agent app may start or publish one.
const IDLE_MS = 10_000

// The project's runs and the one being looked at. Asks again often while a run is active, else now and
// then while the page is visible, and only after the last answer arrived. `selectedId` null follows the active run, else the newest.
export function useTrainingRuns(projectId: string, selectedId: string | null) {
  const [runs, setRuns] = useState<Run[]>()
  const [detail, setDetail] = useState<RunDetail>()
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const live = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    async function poll() {
      try {
        const list = await trainingApi<Run[]>(projectId, '', { signal: controller.signal })
        if (controller.signal.aborted) return
        setRuns(list)
        live.current = list.some(isActive)
        const shown = list.find((run) => run.id === selectedId) ?? list.find(isActive) ?? list[0]
        if (shown) {
          const next = await trainingApi<RunDetail>(projectId, `/${encodeURIComponent(shown.id)}`, { signal: controller.signal })
          if (controller.signal.aborted) return
          setDetail(next)
        }
        setError('')
      } catch (failure) {
        if (controller.signal.aborted) return
        setError(failure instanceof Error ? failure.message : 'Could not load the training runs.')
      }
      wait()
    }
    function wait() {
      timer = window.setTimeout(() => {
        if (!live.current && document.hidden) wait()
        else void poll()
      }, live.current ? POLL_MS : IDLE_MS)
    }
    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [projectId, selectedId, version])

  // Look at once when the page is shown, not at the next turn.
  useEffect(() => {
    const look = () => { if (!document.hidden) setVersion((value) => value + 1) }
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])

  // Puts a run the server just returned into the list, then reads everything again.
  const update = useCallback((run: Run) => {
    live.current = isActive(run)
    setRuns((list = []) => list.some((entry) => entry.id === run.id)
      ? list.map((entry) => (entry.id === run.id ? run : entry))
      : [run, ...list])
    setDetail((current) => (current?.id === run.id ? { ...run, log: current.log } : current))
    setVersion((value) => value + 1)
  }, [])

  const reload = useCallback(() => setVersion((value) => value + 1), [])

  const forget = useCallback((id: string) => {
    setRuns((list) => list?.filter((entry) => entry.id !== id))
    setVersion((value) => value + 1)
  }, [])

  return { runs, detail, error, update, reload, forget }
}
