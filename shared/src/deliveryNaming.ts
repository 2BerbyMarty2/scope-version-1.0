// Shared naming, token expansion and collision validation for Plan 18.3 Output delivery.
// Mirrors the exact rules enforced by Python (`dataset_export/delivery.py`) so live previews
// and server jobs always produce identical paths and errors.

const WINDOWS_RESERVED = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
])

// Characters forbidden on Windows/macOS/Linux filenames or that escape directories.
// biome-ignore lint/suspicious/noControlCharactersInRegex: explicit validation of control chars in filenames.
const FORBIDDEN_CHARS = /[<>:"/\\|?*\x00-\x1f]/
// biome-ignore lint/suspicious/noControlCharactersInRegex: explicit sanitization of control chars in folder names.
const FORBIDDEN_RUN = /[<>:"/\\|?*\x00-\x1f]+/g
const TOKEN_RE = /\{([^}]*)\}/g

export interface NamingSourceItem {
  id: string
  folder: string
  name: string
  extension: string
}

export interface NamingOptions {
  folderName: string
  layout: 'flat' | 'by-folder'
  pattern: string
  startIndex: number
  padding: number
}

export interface NamingPreviewItem {
  id: string
  sourcePath: string
  stem: string
  relativeSubdir: string
  imagePath: string
  labelPath: string
  error?: string
}

export interface NamingValidationResult {
  folderError?: string
  patternError?: string
  items: NamingPreviewItem[]
  collisions: string[]
  valid: boolean
}

export function normalizeCaseKey(value: string): string {
  return value.normalize('NFC').toLowerCase()
}

export function sanitizeFolderSegment(name: string): string {
  const cleaned = name.trim().replace(FORBIDDEN_RUN, '_').replace(/^\.+|\.+$/g, '')
  if (!cleaned || WINDOWS_RESERVED.has(cleaned.toLowerCase())) return 'folder'
  return cleaned.slice(0, 80)
}

export function validateFolderName(folderName: string): string | undefined {
  const trimmed = folderName.trim()
  if (!trimmed) return 'Give the output folder a name.'
  if (trimmed.length > 60) return 'Output folder name must be 60 characters or fewer.'
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('..')) {
    return 'Output folder name cannot contain "..".'
  }
  if (FORBIDDEN_CHARS.test(trimmed)) {
    return 'Output folder name contains characters that cannot be used in a folder name.'
  }
  if (trimmed.endsWith('.') || trimmed.endsWith(' ')) {
    return 'Output folder name cannot end with a dot or space.'
  }
  if (WINDOWS_RESERVED.has(trimmed.toLowerCase())) {
    return `"${trimmed}" is a reserved name on Windows. Choose another folder name.`
  }
  return undefined
}

export function validatePatternSyntax(pattern: string): string | undefined {
  const trimmed = pattern.trim()
  if (!trimmed) return 'Enter a filename pattern, such as {stem} or leaf_{index:04}.'
  if (trimmed.length > 120) return 'Filename pattern must be 120 characters or fewer.'
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return 'Filename pattern cannot contain slashes or "..".'
  }
  if (FORBIDDEN_CHARS.test(trimmed.replace(/\{index:\d+\}/g, ''))) {
    return 'Filename pattern contains characters that cannot be used in filenames.'
  }
  // Check balanced braces.
  let depth = 0
  for (const ch of trimmed) {
    if (ch === '{') {
      depth++
      if (depth > 1) return 'Nested braces are not allowed in the filename pattern.'
    } else if (ch === '}') {
      depth--
      if (depth < 0) return 'Unmatched "}" in the filename pattern.'
    }
  }
  if (depth !== 0) return 'Unclosed "{" in the filename pattern.'

  for (const match of trimmed.matchAll(TOKEN_RE)) {
    const token = match[1]
    if (token === 'stem' || token === 'folder' || token === 'index') continue
    const padded = /^index:0?([1-8])$/.exec(token)
    if (padded) continue
    return `Unknown token "{${token}}". Use {stem}, {folder}, {index} or {index:04}.`
  }
  return undefined
}

export function validateStem(stem: string): string | undefined {
  if (!stem) return 'Filename is empty.'
  if (stem === '.' || stem === '..' || stem.includes('..')) return 'Filename cannot contain "..".'
  if (FORBIDDEN_CHARS.test(stem)) return 'Filename contains invalid characters.'
  if (stem.endsWith('.') || stem.endsWith(' ') || stem.startsWith(' ')) {
    return 'Filename cannot start with a space or end with a dot or space.'
  }
  if (WINDOWS_RESERVED.has(stem.toLowerCase())) {
    return `"${stem}" is a reserved filename.`
  }
  if (new TextEncoder().encode(stem).length > 200) {
    return 'Filename is too long.'
  }
  return undefined
}

export function sortSourcesDeterministically<T extends { folder: string; name: string; id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const pathA = `${a.folder}/${a.name}`
    const pathB = `${b.folder}/${b.name}`
    const fold = normalizeCaseKey(pathA).localeCompare(normalizeCaseKey(pathB))
    if (fold !== 0) return fold
    const raw = pathA.localeCompare(pathB)
    if (raw !== 0) return raw
    return a.id.localeCompare(b.id)
  })
}

export function expandPattern(
  pattern: string,
  values: { stem: string; folder: string; index: number; padding: number },
): string {
  return pattern.trim().replace(TOKEN_RE, (_full, token: string) => {
    if (token === 'stem') return values.stem
    if (token === 'folder') return sanitizeFolderSegment(values.folder)
    if (token === 'index') return String(values.index).padStart(values.padding, '0')
    const padded = /^index:0?([1-8])$/.exec(token)
    if (padded) return String(values.index).padStart(Number(padded[1]), '0')
    return ''
  })
}

export function resolvePatternWithIndex(pattern: string, padding: number): string {
  const trimmed = pattern.trim() || '{stem}'
  if (/\{index(?::0?[1-8])?\}/.test(trimmed)) return trimmed
  const token = padding > 0 ? `{index:0${Math.min(8, Math.max(1, padding))}}` : '{index}'
  return `${trimmed}_${token}`
}

export function planDeliveryNames(sources: NamingSourceItem[], options: NamingOptions): NamingValidationResult {
  const folderError = validateFolderName(options.folderName)
  const patternError = validatePatternSyntax(options.pattern)
  const ordered = sortSourcesDeterministically(sources)

  const seenBySubdir = new Map<string, string>()
  const collisions: string[] = []
  const items: NamingPreviewItem[] = []

  for (let i = 0; i < ordered.length; i++) {
    const item = ordered[i]
    const dot = item.name.lastIndexOf('.')
    const originalStem = dot > 0 ? item.name.slice(0, dot) : item.name
    const subdir = options.layout === 'by-folder' ? sanitizeFolderSegment(item.folder) : ''
    const index = options.startIndex + i
    const stem = patternError
      ? originalStem
      : expandPattern(options.pattern, {
          stem: originalStem,
          folder: item.folder,
          index,
          padding: options.padding,
        })
    let error = patternError ? undefined : validateStem(stem)
    const relPrefix = subdir ? `${subdir}/` : ''
    const imagePath = `images/${relPrefix}${stem}${item.extension}`
    const labelPath = `labels/${relPrefix}${stem}.txt`
    const key = normalizeCaseKey(`${relPrefix}${stem}`)
    if (!error) {
      const existing = seenBySubdir.get(key)
      if (existing) {
        error = `Conflicts with ${existing} (duplicate or case-insensitive stem).`
        collisions.push(`${relPrefix}${stem}`)
      } else {
        seenBySubdir.set(key, `${item.folder}/${item.name}`)
      }
    }
    items.push({
      id: item.id,
      sourcePath: `${item.folder}/${item.name}`,
      stem,
      relativeSubdir: subdir,
      imagePath,
      labelPath,
      error,
    })
  }

  const valid = !folderError && !patternError && collisions.length === 0 && items.every((item) => !item.error)
  return { folderError, patternError, items, collisions, valid }
}
