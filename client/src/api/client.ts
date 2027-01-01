export class ApiError extends Error {
  status: number
  code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

let workspaceUnavailableHandler: (() => void) | undefined

// Registered by useWorkspaceStore so any 503 { code: 'workspace' } triggers recovery without circular imports.
export function onWorkspaceUnavailable(handler: (() => void) | undefined) {
  workspaceUnavailableHandler = handler
}

export interface ApiFetchOptions {
  method?: string
  json?: unknown
  body?: BodyInit
  headers?: HeadersInit
  signal?: AbortSignal
  unavailableMessage?: string
  fallbackError?: string
  allowEmpty204?: boolean
  skipWorkspaceCheck?: boolean
  fetcher?: typeof fetch
}

export async function apiFetch<T>(url: string, options: ApiFetchOptions = {}): Promise<T> {
  const {
    method = 'GET',
    json,
    body,
    headers: rawHeaders,
    signal,
    unavailableMessage = 'The local S.C.O.P.E. server is unavailable.',
    fallbackError = 'The request failed.',
    allowEmpty204 = false,
    skipWorkspaceCheck = false,
    fetcher = fetch,
  } = options

  const headers = new Headers(rawHeaders)
  let payload = body
  if (json !== undefined) {
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    payload = JSON.stringify(json)
  }

  const response = await fetcher(url, {
    method,
    headers: [...headers.keys()].length ? headers : undefined,
    body: payload,
    signal,
  })

  const isJson = response.headers.get('content-type')?.includes('application/json') ?? false
  if (!isJson) {
    if (allowEmpty204 && response.ok && response.status === 204) return undefined as T
    throw new ApiError(response.status, unavailableMessage)
  }

  const data = await response.json() as Record<string, unknown>
  if (!skipWorkspaceCheck && response.status === 503 && data?.code === 'workspace') {
    workspaceUnavailableHandler?.()
  }
  if (!response.ok) {
    const message = typeof data?.error === 'string' && data.error ? data.error : fallbackError
    const code = typeof data?.code === 'string' ? data.code : undefined
    throw new ApiError(response.status, message, code)
  }
  return data as T
}
