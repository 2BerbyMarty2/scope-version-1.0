import { apiFetch } from './client'

export function workspaceRequest(action = '', body?: unknown): Promise<unknown> {
  return apiFetch(`/api/workspace${action}`, {
    method: body === undefined ? 'GET' : 'POST',
    json: body,
    unavailableMessage: 'The workspace service is unavailable.',
    fallbackError: 'The workspace request failed.',
    skipWorkspaceCheck: true,
  })
}
