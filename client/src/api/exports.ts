import { z } from 'zod'
import { exportProposal, type ExportProposal } from '@scope/shared/agentSchema'
import type { ExportJob } from '@scope/shared/datasetSchema'
import { apiFetch } from './client'

export function exportRequest<T>(path: string, options?: RequestInit): Promise<T> {
  return apiFetch<T>(`/api/exports/${path}`, {
    method: options?.method ?? 'GET',
    headers: options?.headers,
    body: options?.body ?? undefined,
    signal: options?.signal ?? undefined,
    unavailableMessage: 'The local image service is unavailable.',
    fallbackError: 'The request failed.',
  })
}

export function listExportJobs<Result = unknown>(projectId: string): Promise<ExportJob<Result>[]> {
  return exportRequest<ExportJob<Result>[]>(`jobs?${new URLSearchParams({ project: projectId })}`)
}

export function cancelExportJob(jobId: string): Promise<ExportJob> {
  return exportRequest<ExportJob>(`jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' })
}

export async function listExportProposals(projectId: string): Promise<ExportProposal[]> {
  const data = await exportRequest<unknown>(`proposals?${new URLSearchParams({ project: projectId })}`)
  return z.array(exportProposal).parse(data)
}

export function dismissExportProposal(projectId: string, id: string): Promise<Record<string, never>> {
  return exportRequest(`proposals/${encodeURIComponent(id)}?${new URLSearchParams({ project: projectId })}`, {
    method: 'DELETE',
  })
}
