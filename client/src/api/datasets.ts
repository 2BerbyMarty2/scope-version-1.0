import { apiFetch } from './client'

export function kaggleRequest<T>(path: string, signal?: AbortSignal): Promise<T> {
  return apiFetch<T>(`/api/kaggle${path}`, {
    signal,
    unavailableMessage: 'The local server is unavailable.',
    fallbackError: 'The Kaggle request failed.',
  })
}
