import { annotationSave } from '@scope/shared/annotationSchema'
import type { AnnotationClass, BoxAnnotation } from './types'

export interface AnnotationDraft {
  revision: number
  fingerprint: string
  classes: AnnotationClass[]
  boxes: BoxAnnotation[]
}

export function readAnnotationDraft(key: string): AnnotationDraft | undefined {
  try {
    const result = annotationSave.safeParse(JSON.parse(sessionStorage.getItem(key) ?? 'null'))
    if (result.success) return result.data
  } catch {
    // Session storage can be disabled by the browser.
  }
}

export function writeAnnotationDraft(key: string, draft?: AnnotationDraft): boolean {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft))
    else sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}
