import { createWriteStream, existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type {
  KaggleConnectionStatus,
  KaggleDatasetDetail,
  KaggleDatasetFile,
  KaggleDatasetSummary,
  KaggleSearchQuery,
  KaggleSearchReply,
} from '@scope/shared/managedDataSchema'
import { ImageRequestError } from './ProjectImages.ts'

const KAGGLE_API = 'https://www.kaggle.com/api/v1'
const SUPPORTED_EXT = new Set(['png', 'jpg', 'jpeg', 'webp'])
const MAX_ARCHIVE_BYTES = 10 * 1024 * 1024 * 1024 // 10 GiB hard download cap

interface KaggleCredentials {
  header: string
  source: 'env' | 'file'
}

export interface KaggleAdapterOptions {
  fetchImpl?: typeof fetch
  env?: NodeJS.ProcessEnv
  homeDir?: string
  apiBase?: string
}

function readCredentials(env: NodeJS.ProcessEnv, homeDir: string): KaggleCredentials | null {
  const token = env.KAGGLE_API_TOKEN?.trim()
  if (token) return { header: `Bearer ${token}`, source: 'env' }
  const user = env.KAGGLE_USERNAME?.trim()
  const key = env.KAGGLE_KEY?.trim()
  if (user && key) {
    return { header: `Basic ${Buffer.from(`${user}:${key}`, 'utf8').toString('base64')}`, source: 'env' }
  }
  const configDir = env.KAGGLE_CONFIG_DIR?.trim() || path.join(homeDir, '.kaggle')
  const file = path.join(configDir, 'kaggle.json')
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { username?: unknown; key?: unknown }
    if (typeof parsed.username === 'string' && parsed.username.trim() && typeof parsed.key === 'string' && parsed.key.trim()) {
      return {
        header: `Basic ${Buffer.from(`${parsed.username.trim()}:${parsed.key.trim()}`, 'utf8').toString('base64')}`,
        source: 'file',
      }
    }
  } catch {
    // Damaged kaggle.json: treated as unconfigured; never log contents.
  }
  return null
}

function isSupportedImageName(name: string): boolean {
  const dot = name.lastIndexOf('.')
  if (dot === -1) return false
  return SUPPORTED_EXT.has(name.slice(dot + 1).toLowerCase())
}

function parseRef(raw: Record<string, unknown>): { owner: string; slug: string; ref: string } | null {
  const ref = typeof raw.ref === 'string' ? raw.ref.trim() : ''
  const parts = ref.split('/').filter(Boolean)
  if (parts.length === 2) return { owner: parts[0], slug: parts[1], ref: `${parts[0]}/${parts[1]}` }
  const owner = typeof raw.ownerRef === 'string' ? raw.ownerRef.trim() : ''
  const slug = typeof raw.datasetSlug === 'string' ? raw.datasetSlug.trim() : ''
  if (owner && slug) return { owner, slug, ref: `${owner}/${slug}` }
  return null
}

function mapSummary(raw: Record<string, unknown>): KaggleDatasetSummary | null {
  const parsed = parseRef(raw)
  if (!parsed) return null
  const version = Number(raw.currentVersionNumber ?? raw.versionNumber ?? 1)
  const totalBytes = Number(raw.totalBytes ?? 0)
  return {
    ref: parsed.ref,
    owner: parsed.owner,
    slug: parsed.slug,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : parsed.slug,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle.trim() : '',
    version: Number.isSafeInteger(version) && version > 0 ? version : 1,
    totalBytes: Number.isFinite(totalBytes) && totalBytes >= 0 ? Math.round(totalBytes) : 0,
    licenseName: typeof raw.licenseName === 'string' && raw.licenseName.trim() ? raw.licenseName.trim() : 'Unknown',
    url: typeof raw.url === 'string' && raw.url.startsWith('https://')
      ? raw.url
      : `https://www.kaggle.com/datasets/${parsed.owner}/${parsed.slug}`,
    lastUpdated: typeof raw.lastUpdated === 'string' ? raw.lastUpdated : null,
    usabilityRating: typeof raw.usabilityRating === 'number' && Number.isFinite(raw.usabilityRating) ? raw.usabilityRating : null,
    downloadCount: typeof raw.downloadCount === 'number' && Number.isFinite(raw.downloadCount) ? raw.downloadCount : null,
  }
}

function classifyHttpError(status: number, configured: boolean, action: string): ImageRequestError {
  if (status === 401) {
    return new ImageRequestError(
      401,
      configured
        ? 'Kaggle rejected the configured credentials. Check your ~/.kaggle/kaggle.json or KAGGLE_USERNAME / KAGGLE_KEY.'
        : `Kaggle requires credentials to ${action}. Add ~/.kaggle/kaggle.json (from kaggle.com/settings → API) or set KAGGLE_USERNAME and KAGGLE_KEY on this computer.`,
    )
  }
  if (status === 403) {
    return new ImageRequestError(
      403,
      'Access to this Kaggle dataset was denied. You may need to accept its license or terms on kaggle.com, or check your Kaggle API credentials.',
    )
  }
  if (status === 404) {
    return new ImageRequestError(404, 'This Kaggle dataset or version was not found.')
  }
  if (status === 429) {
    return new ImageRequestError(429, 'Kaggle rate-limited this request. Wait a moment and try again.')
  }
  return new ImageRequestError(502, `Kaggle returned HTTP ${status}. Try again later.`)
}

function classifyNetworkError(error: unknown, signal?: AbortSignal): ImageRequestError {
  if (signal?.aborted) return new ImageRequestError(499, 'The Kaggle request was cancelled.')
  if (error instanceof ImageRequestError) return error
  return new ImageRequestError(503, 'Could not reach Kaggle. Check your internet connection and try again.')
}

// Official Kaggle REST API adapter (Plan 17.4). Credentials are read on the server only and
// never sent to browsers, logged, or stored in project databases, bundles or backups.
export function kaggleAdapter(options: KaggleAdapterOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const env = options.env ?? process.env
  const homeDir = options.homeDir ?? homedir()
  const apiBase = (options.apiBase ?? KAGGLE_API).replace(/\/+$/, '')

  function credentials() {
    return readCredentials(env, homeDir)
  }

  function connectionStatus(): KaggleConnectionStatus {
    const creds = credentials()
    if (creds) {
      return {
        configured: true,
        source: creds.source,
        hint: creds.source === 'env'
          ? 'Using server-side Kaggle credentials from environment variables.'
          : 'Using server-side Kaggle credentials from ~/.kaggle/kaggle.json.',
      }
    }
    return {
      configured: false,
      source: 'none',
      hint: 'Public search may work without credentials; downloads and restricted datasets need ~/.kaggle/kaggle.json or KAGGLE_USERNAME / KAGGLE_KEY on this computer.',
    }
  }

  function headers(creds: KaggleCredentials | null): Record<string, string> {
    return {
      Accept: 'application/json',
      'User-Agent': 'SCOPE-Local-Client/2.0',
      ...(creds ? { Authorization: creds.header } : {}),
    }
  }

  async function requestJson(url: string, action: string, signal?: AbortSignal): Promise<unknown> {
    const creds = credentials()
    let response: Response
    try {
      response = await fetchImpl(url, { headers: headers(creds), signal })
    } catch (error) {
      throw classifyNetworkError(error, signal)
    }
    if (!response.ok) throw classifyHttpError(response.status, !!creds, action)
    try {
      return await response.json()
    } catch {
      throw new ImageRequestError(502, 'Kaggle returned an unexpected reply.')
    }
  }

  async function search(query: KaggleSearchQuery, signal?: AbortSignal): Promise<KaggleSearchReply> {
    const params = new URLSearchParams()
    if (query.search.trim()) params.set('search', query.search.trim())
    params.set('page', String(query.page))
    params.set('sortBy', query.sortBy)
    if (query.license !== 'all') params.set('license', query.license)
    if (query.maxSizeMb > 0) params.set('maxSize', String(query.maxSizeMb * 1024 * 1024))
    params.set('filetype', 'all')

    const raw = await requestJson(`${apiBase}/datasets/list?${params}`, 'search datasets', signal)
    const list = Array.isArray(raw) ? raw : []
    const datasets = list
      .map((entry) => (entry && typeof entry === 'object' ? mapSummary(entry as Record<string, unknown>) : null))
      .filter((entry): entry is KaggleDatasetSummary => entry !== null)
    return { datasets, page: query.page, hasMore: datasets.length >= 20 }
  }

  async function inspect(owner: string, slug: string, freeBytes: number, signal?: AbortSignal): Promise<KaggleDatasetDetail> {
    const encOwner = encodeURIComponent(owner)
    const encSlug = encodeURIComponent(slug)
    const [metaRaw, filesRaw] = await Promise.all([
      requestJson(`${apiBase}/datasets/view/${encOwner}/${encSlug}`, 'inspect this dataset', signal),
      requestJson(`${apiBase}/datasets/list/${encOwner}/${encSlug}`, 'list dataset files', signal).catch(() => ({ datasetFiles: [] })),
    ])
    const metaObj = (metaRaw && typeof metaRaw === 'object' ? metaRaw : {}) as Record<string, unknown>
    const summary = mapSummary({ ref: `${owner}/${slug}`, ...metaObj })
    if (!summary) throw new ImageRequestError(502, 'Could not read Kaggle dataset details.')

    const filesListRaw = Array.isArray(filesRaw)
      ? filesRaw
      : Array.isArray((filesRaw as Record<string, unknown>)?.datasetFiles)
        ? (filesRaw as Record<string, unknown>).datasetFiles as unknown[]
        : []
    const files: KaggleDatasetFile[] = filesListRaw
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).name === 'string'))
      .map((entry) => {
        const name = String(entry.name)
        const bytes = Number(entry.totalBytes ?? 0)
        return {
          name,
          totalBytes: Number.isFinite(bytes) && bytes >= 0 ? Math.round(bytes) : 0,
          supportedImage: isSupportedImageName(name),
        }
      })

    const supportedImageCount = files.filter((file) => file.supportedImage).length
    // If file listing is truncated or empty while dataset has size, still flag supportedImageCount accurately.
    const reportedBytes = summary.totalBytes || files.reduce((sum, f) => sum + f.totalBytes, 0)
    const estimatedArchiveBytes = reportedBytes
    // Temporary archive + extracted copy + small safety overhead.
    const estimatedRequiredBytes = reportedBytes * 2 + 16 * 1024 * 1024

    return {
      ...summary,
      totalBytes: reportedBytes,
      description: typeof metaObj.description === 'string' ? metaObj.description : summary.subtitle,
      files: files.slice(0, 200),
      fileCount: files.length,
      supportedImageCount,
      hasSupportedImages: supportedImageCount > 0,
      estimatedArchiveBytes,
      estimatedRequiredBytes,
      freeBytes,
    }
  }

  async function downloadArchive(
    owner: string,
    slug: string,
    version: number,
    targetFile: string,
    onProgress: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<{ bytes: number }> {
    const creds = credentials()
    const url = `${apiBase}/datasets/download/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}?datasetVersionNumber=${encodeURIComponent(String(version))}`
    let response: Response
    try {
      response = await fetchImpl(url, { headers: headers(creds), signal, redirect: 'follow' })
    } catch (error) {
      throw classifyNetworkError(error, signal)
    }
    if (!response.ok) throw classifyHttpError(response.status, !!creds, 'download datasets')
    if (!response.body) throw new ImageRequestError(502, 'Kaggle returned an empty download stream.')

    const contentLength = Number(response.headers.get('content-length') ?? 0)
    const total = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0
    if (total > MAX_ARCHIVE_BYTES) {
      throw new ImageRequestError(413, 'This Kaggle archive exceeds the 10 GiB safety download limit.')
    }

    const writer = createWriteStream(targetFile, { flags: 'wx', mode: 0o600 })
    const reader = response.body.getReader()
    let received = 0
    let completed = false
    try {
      while (true) {
        if (signal?.aborted) throw new ImageRequestError(499, 'The download was cancelled.')
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        received += value.byteLength
        if (received > MAX_ARCHIVE_BYTES) {
          throw new ImageRequestError(413, 'This Kaggle archive exceeded the 10 GiB safety download limit.')
        }
        if (!writer.write(value)) {
          await new Promise<void>((resolve, reject) => {
            writer.once('drain', resolve)
            writer.once('error', reject)
          })
        }
        onProgress(received, total)
      }
      await new Promise<void>((resolve, reject) => {
        writer.once('error', reject)
        writer.end(() => resolve())
      })
      completed = true
      return { bytes: received }
    } catch (error) {
      writer.destroy()
      throw classifyNetworkError(error, signal)
    } finally {
      reader.releaseLock()
      if (!completed) rmSync(targetFile, { force: true })
    }
  }

  async function testConnection(signal?: AbortSignal): Promise<KaggleConnectionStatus> {
    const base = connectionStatus()
    try {
      await requestJson(`${apiBase}/datasets/list?page=1&sortBy=hottest&search=iris`, 'verify Kaggle connection', signal)
      return {
        ...base,
        reachable: true,
        verified: true,
        message: base.configured
          ? 'Connected to Kaggle with your server-side credentials.'
          : 'Kaggle is reachable for public search. Add credentials on this computer to download datasets.',
      }
    } catch (error) {
      const err = error instanceof ImageRequestError ? error : classifyNetworkError(error, signal)
      return {
        ...base,
        reachable: err.status !== 503,
        verified: false,
        message: err.message,
      }
    }
  }

  return { connectionStatus, testConnection, search, inspect, downloadArchive }
}

export type KaggleAdapter = ReturnType<typeof kaggleAdapter>
