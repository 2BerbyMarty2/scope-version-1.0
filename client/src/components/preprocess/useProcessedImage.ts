import { useEffect, useState } from 'react'
import { requestProjectImage } from '../annotate/ProjectImageList'
import type { BoxAnnotation } from '../annotate/types'
import type { PipelineStep } from '@scope/shared/preprocessSteps'

export interface ProcessedImage {
  url: string
  width: number
  height: number
  // The boxes where the steps moved them, without those that are no longer in the picture.
  boxes: (Omit<BoxAnnotation, 'id'> & { clipped: boolean })[]
  dropped: number
  // A 16-bit image, shown with its contrast stretched.
  stretched?: boolean
}

// Runs the enabled steps on an open project image through the local Python pipeline. Waits for a pause
// in the edits, and cancels a run whose answer is no longer wanted.
export function useProcessedImage(image: { grant: string; name: string; fingerprint: string } | undefined, steps: PipelineStep[], boxes: BoxAnnotation[]) {
  const [result, setResult] = useState<{ source: string; key: string; image?: ProcessedImage; error?: string }>()
  const source = image && JSON.stringify([image.grant, image.name, image.fingerprint])
  const body = JSON.stringify({ steps: steps.map(({ op, enabled, params }) => ({ op, enabled, params })), boxes })
  const key = source && steps.some((step) => step.enabled) ? source + body : undefined
  const doneKey = result?.key

  useEffect(() => {
    if (!key || !source || key === doneKey) return
    const [grant, name, fingerprint] = JSON.parse(source) as string[]
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      requestProjectImage<{ width: number; height: number; base64: string; stretched?: boolean; boxes: (Omit<ProcessedImage['boxes'][number], 'classId'> | null)[] }>('preview', { grant, name, fingerprint }, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal,
      }).then(({ width, height, base64, stretched, boxes: moved }) => {
        if (controller.signal.aborted) return
        // The reply is in the order the boxes were sent.
        const sent = (JSON.parse(body) as { boxes: BoxAnnotation[] }).boxes
        const kept = moved.flatMap((box, index) => box ? [{ ...box, classId: sent[index].classId }] : [])
        setResult({ source, key, image: {
          url: 'data:image/png;base64,' + base64, width, height, stretched, boxes: kept, dropped: moved.length - kept.length,
        } })
      }).catch((failure: unknown) => {
        if (controller.signal.aborted) return
        setResult({ source, key, error: failure instanceof Error ? failure.message : 'The preview could not be made.' })
      })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [key, source, body, doneKey])

  // While an edit is being processed the last picture of the same image stays up.
  const current = key && result?.source === source ? result : undefined
  return { processed: current?.image, error: current?.key === key ? current?.error : undefined, busy: !!key && key !== doneKey }
}
