import { apiFetch } from './client'

export function trainingApi<T>(projectId: string, path = '', init?: RequestInit): Promise<T> {
  return apiFetch<T>(`/api/training/runs${path}?${new URLSearchParams({ project: projectId })}`, {
    method: init?.method ?? 'GET',
    headers: init?.headers,
    body: init?.body ?? undefined,
    signal: init?.signal ?? undefined,
    unavailableMessage: 'The local training service is unavailable.',
    fallbackError: 'The training request failed.',
  })
}
