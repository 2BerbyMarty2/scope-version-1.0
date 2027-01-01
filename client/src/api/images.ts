import { apiFetch } from './client'

export function imageUrl(operation: string, params: Record<string, string>): string {
  return `/api/project-images/${operation}?${new URLSearchParams(params)}`
}

export function requestProjectImage<T>(
  operation: string,
  params: Record<string, string>,
  options?: RequestInit,
): Promise<T> {
  return apiFetch<T>(imageUrl(operation, params), {
    method: options?.method ?? 'GET',
    headers: options?.headers,
    body: options?.body ?? undefined,
    signal: options?.signal ?? undefined,
    unavailableMessage: 'The local image service is unavailable.',
    fallbackError: 'The image request failed.',
  })
}

export function releaseGrant(grant: string): void {
  if (!grant) return
  void fetch(imageUrl('grant', { grant }), { method: 'DELETE', keepalive: true }).catch(() => {})
}
