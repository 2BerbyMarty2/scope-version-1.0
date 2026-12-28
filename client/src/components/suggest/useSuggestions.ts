import { useCallback, useEffect, useRef, useState } from 'react'
import { predictionSchema, type Prediction } from '@scope/shared/predictionSchema'
import { requestProjectImage } from '../annotate/ProjectImageList'
import { DEFAULT_THRESHOLD } from './suggestions'

export interface SuggestionSource {
  grant: string
  name: string
  fingerprint: string
}

// Everything that belongs to one image. It is thrown away when the image changes.
interface ImageState {
  source?: string
  busy: boolean
  error?: string
  prediction?: Prediction
  // Suggestion id to the id of the box it became.
  accepted: ReadonlyMap<number, string>
  dismissed: ReadonlySet<number>
  hoveredId: number | null
}

const EMPTY: ImageState = { busy: false, accepted: new Map(), dismissed: new Set(), hoveredId: null }

// Runs a local model on the open image and holds what it suggested. Nothing here touches the labels.
// The threshold, the chosen model and the class choices are kept from one image to the next.
export function useSuggestions(source: SuggestionSource | undefined) {
  const key = source && JSON.stringify([source.grant, source.name, source.fingerprint])
  const [state, setState] = useState<ImageState>(EMPTY)
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD)
  const [modelId, setModelId] = useState('')
  const [choices, setChoices] = useState<Record<string, Record<number, string>>>({})
  const request = useRef<AbortController | undefined>(undefined)

  useEffect(() => () => {
    request.current?.abort()
    setState(EMPTY)
  }, [key])

  // An answer for another image is never shown, not even for the one render before the reset.
  const current = key && state.source === key ? state : EMPTY

  const run = useCallback((model: string) => {
    if (!key || !model) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const [grant, name, fingerprint] = JSON.parse(key) as string[]
    setState({ ...EMPTY, source: key, busy: true })
    requestProjectImage<unknown>('predict', { grant, name, fingerprint }, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId: model }), signal: controller.signal,
    }).then((reply) => {
      if (controller.signal.aborted) return
      const parsed = predictionSchema.safeParse(reply)
      setState(parsed.success
        ? { ...EMPTY, source: key, prediction: parsed.data }
        : { ...EMPTY, source: key, error: 'The model’s answer could not be read.' })
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return
      setState({ ...EMPTY, source: key, error: failure instanceof Error ? failure.message : 'The model could not be run.' })
    })
  }, [key])

  // Stops waiting for a run.
  const cancel = useCallback(() => {
    request.current?.abort()
    setState((previous) => (previous.busy ? EMPTY : previous))
  }, [])

  // Removes the suggestions.
  const clear = useCallback(() => {
    request.current?.abort()
    setState(EMPTY)
  }, [])

  const markAccepted = useCallback((entries: [number, string][]) => {
    setState((previous) => ({ ...previous, accepted: new Map([...previous.accepted, ...entries]), hoveredId: null }))
  }, [])

  const dismiss = useCallback((id: number) => {
    setState((previous) => ({ ...previous, dismissed: new Set([...previous.dismissed, id]), hoveredId: null }))
  }, [])

  const setHoveredId = useCallback((hoveredId: number | null) => {
    setState((previous) => (previous.hoveredId === hoveredId ? previous : { ...previous, hoveredId }))
  }, [])

  // Class choices belong to one model's list of classes.
  const revision = current.prediction && `${current.prediction.modelId}@${current.prediction.revision}`
  const setMapping = useCallback((classIndex: number, classId: string) => {
    if (!revision) return
    setChoices((previous) => ({ ...previous, [revision]: { ...previous[revision], [classIndex]: classId } }))
  }, [revision])

  return {
    available: !!key,
    busy: current.busy,
    error: current.error,
    prediction: current.prediction,
    accepted: current.accepted,
    dismissed: current.dismissed,
    hoveredId: current.hoveredId,
    chosen: (revision && choices[revision]) || undefined,
    threshold,
    modelId,
    run, cancel, clear, markAccepted, dismiss, setHoveredId, setThreshold, setModelId, setMapping,
  }
}

export type Suggestions = ReturnType<typeof useSuggestions>
