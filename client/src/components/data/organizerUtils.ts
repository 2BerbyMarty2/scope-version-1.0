import type { ManagedDatasetFile } from '@scope/shared/managedDataSchema'

export type FileStatusFilter = 'all' | 'unreviewed' | 'reviewed' | 'empty' | 'duplicates' | 'other'
export type FileSortKey = 'name' | 'boxes' | 'size'

export function fileSubfolder(relPath: string): string {
  const slash = relPath.lastIndexOf('/')
  return slash >= 0 ? relPath.slice(0, slash) : ''
}

export function fileBasename(relPath: string): string {
  const slash = relPath.lastIndexOf('/')
  return slash >= 0 ? relPath.slice(slash + 1) : relPath
}

export function extractSubfolders(files: ManagedDatasetFile[]): string[] {
  const set = new Set<string>()
  for (const f of files) {
    const sub = fileSubfolder(f.relPath)
    if (sub) set.add(sub)
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}

export function filterDatasetFiles(
  files: ManagedDatasetFile[],
  options: { query: string; status: FileStatusFilter; subfolder: string },
): ManagedDatasetFile[] {
  const q = options.query.trim().toLowerCase()
  return files.filter((file) => {
    if (options.subfolder === '__root__' && fileSubfolder(file.relPath) !== '') return false
    if (options.subfolder && options.subfolder !== '__root__' && fileSubfolder(file.relPath) !== options.subfolder) {
      return false
    }
    if (q && !file.relPath.toLowerCase().includes(q)) return false
    switch (options.status) {
      case 'unreviewed':
        return file.kind === 'image' && !file.reviewed
      case 'reviewed':
        return file.kind === 'image' && file.reviewed
      case 'empty':
        return file.kind === 'image' && file.boxCount === 0
      case 'duplicates':
        return file.duplicateGroupSize > 1
      case 'other':
        return file.kind === 'other'
      default:
        return true
    }
  })
}

export function sortDatasetFiles(files: ManagedDatasetFile[], sort: FileSortKey): ManagedDatasetFile[] {
  const copy = [...files]
  copy.sort((a, b) => {
    if (sort === 'boxes') {
      if (b.boxCount !== a.boxCount) return b.boxCount - a.boxCount
    } else if (sort === 'size') {
      if (b.size !== a.size) return b.size - a.size
    }
    return a.relPath.localeCompare(b.relPath, undefined, { numeric: true, sensitivity: 'base' })
  })
  return copy
}

export function selectExtraDuplicates(files: ManagedDatasetFile[]): string[] {
  const groups = new Map<string, ManagedDatasetFile[]>()
  for (const file of files) {
    if (file.duplicateGroupSize <= 1) continue
    const list = groups.get(file.sha256) ?? []
    list.push(file)
    groups.set(file.sha256, list)
  }
  const extras: string[] = []
  for (const list of groups.values()) {
    if (list.length <= 1) continue
    // Keep the reviewed copy with the most boxes (falling back to the first alphabetically).
    const sorted = [...list].sort((a, b) => {
      const aScore = (a.reviewed ? 1_000_000 : 0) + a.boxCount
      const bScore = (b.reviewed ? 1_000_000 : 0) + b.boxCount
      if (bScore !== aScore) return bScore - aScore
      return a.relPath.localeCompare(b.relPath)
    })
    for (let i = 1; i < sorted.length; i++) extras.push(sorted[i].id)
  }
  return extras
}

export function previewBatchRename(
  files: ManagedDatasetFile[],
  options:
    | { mode: 'subfolder'; subfolder: string }
    | { mode: 'prefix_seq'; prefix: string; startAt: number; padWidth: number },
): { id: string; before: string; after: string }[] {
  if (options.mode === 'subfolder') {
    const clean = options.subfolder.trim().replace(/^\/+|\/+$/g, '')
    return files.map((file) => {
      const base = fileBasename(file.relPath)
      return { id: file.id, before: file.relPath, after: clean ? `${clean}/${base}` : base }
    })
  }
  const prefix = options.prefix.trim()
  return files.map((file, idx) => {
    const dir = fileSubfolder(file.relPath)
    const base = fileBasename(file.relPath)
    const dot = base.lastIndexOf('.')
    const ext = dot > 0 ? base.slice(dot) : ''
    const num = String(options.startAt + idx).padStart(options.padWidth, '0')
    const nextBase = `${prefix}${num}${ext}`
    return { id: file.id, before: file.relPath, after: dir ? `${dir}/${nextBase}` : nextBase }
  })
}
