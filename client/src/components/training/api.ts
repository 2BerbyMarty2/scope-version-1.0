export async function trainingApi<T>(projectId: string, path = '', init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/training/runs${path}?${new URLSearchParams({ project: projectId })}`, init)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The local training service is unavailable.')
  }
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? 'The training request failed.')
  return body
}
