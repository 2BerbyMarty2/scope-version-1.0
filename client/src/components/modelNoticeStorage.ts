// Importing and removing change models/, which reloads the page in dev, possibly before the
// reply arrives. What to say afterwards is therefore kept for this browser tab.
export type Notice =
  // `known` is the ids there were before, which is how the new one is recognised.
  | { kind: 'importing'; name: string; known: string[] }
  | { kind: 'imported'; id: string }
  | { kind: 'removed'; id: string; name: string }

const KEY = 'scope-model-notice'

export function readNotice(): Notice | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Notice | null
  } catch {
    return null
  }
}

export function saveNotice(notice: Notice | null) {
  try {
    if (notice) sessionStorage.setItem(KEY, JSON.stringify(notice))
    else sessionStorage.removeItem(KEY)
  } catch {
    // Storage can be blocked; only the message after a reload is lost.
  }
}
