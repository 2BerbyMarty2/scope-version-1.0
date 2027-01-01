import { agentAccessReply, type AgentAccessReply, type AgentLevel } from '@scope/shared/agentSchema'
import type { MoveWorkspaceReply, StorageUsageSummary } from '@scope/shared/storageSchema'
import { apiFetch } from './client'

export function fetchStorageSummary(): Promise<StorageUsageSummary> {
  return apiFetch<StorageUsageSummary>('/api/storage/summary', {
    unavailableMessage: 'Storage details need S.C.O.P.E.’s local server.',
    fallbackError: 'Could not read storage usage.',
  })
}

export function moveWorkspaceRequest(): Promise<MoveWorkspaceReply> {
  return apiFetch<MoveWorkspaceReply>('/api/storage/move-workspace', {
    method: 'POST',
    unavailableMessage: 'Moving the workspace needs S.C.O.P.E.’s local server.',
    fallbackError: 'Could not move the workspace.',
  })
}

export async function backUpDatabase(): Promise<string | null> {
  const data = await apiFetch<{ path: string | null }>('/api/system/backup-db', {
    method: 'POST',
    unavailableMessage: 'Backups need S.C.O.P.E.’s local server.',
    fallbackError: 'The backup failed.',
  })
  return data.path
}

export async function fetchAgentAccess(): Promise<AgentAccessReply> {
  const data = await apiFetch<unknown>('/api/agent-access', {
    fallbackError: 'Could not read agent access.',
  })
  return agentAccessReply.parse(data)
}

export async function updateAgentAccess(level: AgentLevel): Promise<AgentAccessReply> {
  const data = await apiFetch<unknown>('/api/agent-access', {
    method: 'PUT',
    json: { level },
    fallbackError: 'Could not update agent access.',
  })
  return agentAccessReply.parse(data)
}
