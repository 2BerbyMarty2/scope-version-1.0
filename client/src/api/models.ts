import type { ModelFolder } from '@scope/shared/systemInfo'
import { apiFetch } from './client'

export function modelRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  return apiFetch<T>('/api/models' + path, {
    method,
    json: body,
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    unavailableMessage: 'Model files are unavailable. Run S.C.O.P.E. with its local server.',
    fallbackError: 'The model request failed.',
    allowEmpty204: true,
  })
}

export async function fetchModelFolders(timeoutMs = 10_000): Promise<ModelFolder[]> {
  const data = await apiFetch<unknown>('/api/model-folders', {
    signal: AbortSignal.timeout(timeoutMs),
    skipWorkspaceCheck: true,
    fallbackError: 'The list of model folders could not be read.',
  })
  if (!Array.isArray(data)) throw new Error('The list of model folders returned an invalid reply.')
  return data as ModelFolder[]
}
