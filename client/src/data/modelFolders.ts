import type { ModelFolder } from '@scope/shared/systemInfo'
import { fetchModelFolders } from '../api/models'

// The folders in models/, asked for once, before the app renders (main.tsx imports data/models, which
// imports this). If the server can't answer, the catalog is still shown, with nothing downloaded and
// without your own models; reloading asks again.
async function load(): Promise<ModelFolder[]> {
  try {
    return await fetchModelFolders(10_000)
  } catch (error) {
    console.error('The list of model folders could not be read. Is the S.C.O.P.E. server running?', error)
    return []
  }
}

export const folders = await load()
