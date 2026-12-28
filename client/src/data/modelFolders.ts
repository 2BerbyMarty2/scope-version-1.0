import type { ModelFolder } from '../../../server/src/types'

// The folders in models/, asked for once, before the app renders (main.tsx imports data/models, which
// imports this). If the server can't answer, the catalog is still shown, with nothing downloaded and
// without your own models; reloading asks again.
async function load(): Promise<ModelFolder[]> {
  try {
    const response = await fetch('/api/model-folders', { signal: AbortSignal.timeout(10_000) })
    const body: unknown = response.ok ? await response.json() : undefined
    if (Array.isArray(body)) return body as ModelFolder[]
    throw new Error(`The server answered with status ${response.status}.`)
  } catch (error) {
    console.error('The list of model folders could not be read. Is the S.C.O.P.E. server running?', error)
    return []
  }
}

export const folders = await load()
