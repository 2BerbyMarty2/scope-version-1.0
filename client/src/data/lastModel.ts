import { models } from './models'

const KEY = 'scope-last-model'

// The model page you were last on, kept for this browser tab. The Models link
// and /models take you back to it.
export function getLastModelId(): string | null {
  try {
    const id = sessionStorage.getItem(KEY)
    return id && models.some((m) => m.id === id) ? id : null
  } catch {
    return null
  }
}

export function setLastModelId(id: string) {
  try {
    sessionStorage.setItem(KEY, id)
  } catch {
    // Storage can be blocked; remembering the last model is only a convenience.
  }
}
