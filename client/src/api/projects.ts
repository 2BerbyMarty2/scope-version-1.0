import type { PortableRestoreReply } from '@scope/shared/storageSchema'
import { apiFetch } from './client'

export function projectRequest<T>(path = '', method = 'GET', body?: unknown): Promise<T> {
  return apiFetch<T>('/api/projects' + path, {
    method,
    json: body,
    unavailableMessage: 'Project storage is unavailable. Run S.C.O.P.E. with its local server.',
    fallbackError: 'The project request failed.',
  })
}

export function importPortableArchive(file: File): Promise<PortableRestoreReply> {
  return apiFetch<PortableRestoreReply>('/api/projects/import-portable-archive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/zip' },
    body: file,
    unavailableMessage: 'Restoring portable archives needs S.C.O.P.E.’s local server.',
    fallbackError: 'Could not restore the portable archive.',
  })
}
