import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiFetch, onWorkspaceUnavailable } from '../src/api/client'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

afterEach(() => {
  onWorkspaceUnavailable(undefined)
})

describe('apiFetch', () => {
  it('serializes JSON payloads and returns parsed JSON responses', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(input).toBe('/api/projects')
      expect(init?.method).toBe('POST')
      expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
      expect(init?.body).toBe('{"name":"Test"}')
      return jsonResponse({ id: 'p1', name: 'Test' }, 201)
    })

    const reply = await apiFetch<{ id: string; name: string }>('/api/projects', {
      method: 'POST',
      json: { name: 'Test' },
      fetcher,
    })

    expect(reply).toEqual({ id: 'p1', name: 'Test' })
  })

  it('invokes the workspace-unavailable handler on 503 { code: "workspace" }', async () => {
    const onUnavailable = vi.fn()
    onWorkspaceUnavailable(onUnavailable)
    const fetcher = vi.fn(async () =>
      jsonResponse({ error: 'Workspace missing.', code: 'workspace' }, 503),
    )

    await expect(apiFetch('/api/storage/summary', { fetcher })).rejects.toMatchObject({
      name: 'ApiError',
      status: 503,
      code: 'workspace',
      message: 'Workspace missing.',
    })
    expect(onUnavailable).toHaveBeenCalledTimes(1)
  })

  it('skips the workspace handler when skipWorkspaceCheck is set', async () => {
    const onUnavailable = vi.fn()
    onWorkspaceUnavailable(onUnavailable)
    const fetcher = vi.fn(async () =>
      jsonResponse({ error: 'Workspace missing.', code: 'workspace' }, 503),
    )

    await expect(apiFetch('/api/workspace', { fetcher, skipWorkspaceCheck: true })).rejects.toBeInstanceOf(ApiError)
    expect(onUnavailable).not.toHaveBeenCalled()
  })

  it('throws unavailableMessage when server replies with non-JSON content', async () => {
    const fetcher = vi.fn(async () => new Response('<html>502</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }))

    await expect(apiFetch('/api/projects', {
      fetcher,
      unavailableMessage: 'Local server offline.',
    })).rejects.toMatchObject({
      status: 502,
      message: 'Local server offline.',
    })
  })

  it('allows empty 204 responses when allowEmpty204 is enabled', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 204 }))
    const reply = await apiFetch<void>('/api/models/downloads/x', {
      method: 'DELETE',
      allowEmpty204: true,
      fetcher,
    })
    expect(reply).toBeUndefined()
  })

  it('forwards AbortSignal to the underlying fetch call', async () => {
    const controller = new AbortController()
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).toBe(controller.signal)
      return jsonResponse({ ok: true })
    })

    await apiFetch('/api/kaggle/search', { signal: controller.signal, fetcher })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
