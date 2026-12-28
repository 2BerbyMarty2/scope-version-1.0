import type { AnnotationClass } from './types'

// The same limit as annotationSave in shared/src/annotationSchema.ts.
export const MAX_CLASS_NAME = 100

// Why a class can't take this name, or undefined when it can.
export function renameError(classes: AnnotationClass[], id: string, name: string) {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter a class name.'
  if (trimmed.length > MAX_CLASS_NAME) return `Use at most ${MAX_CLASS_NAME} characters.`
  const folded = trimmed.toLowerCase()
  if (classes.some((entry) => entry.id !== id && entry.name.trim().toLowerCase() === folded)) {
    return 'Another class already has this name.'
  }
}
