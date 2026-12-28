// Helpers for the directory paths typed into a project. Nothing here touches the disk
// (a browser can't), so a path is only checked for looking like a full path.

// Trims the path and drops trailing slashes, keeping a lone root ("/" or "C:\").
export function normalizePath(input: string): string {
  const path = input.trim()
  const stripped = path.replace(/[\\/]+$/, '')
  if (stripped === '') return path.slice(0, 1)
  if (/^[A-Za-z]:$/.test(stripped)) return `${stripped}${path[stripped.length]}`
  return stripped
}

// A full path starts at the root ("/"), the home folder ("~"), a drive ("C:\") or a network share ("\\").
export function isFullPath(path: string): boolean {
  return /^(~([\\/]|$)|\/|[A-Za-z]:[\\/]|\\\\)/.test(path)
}

// Two spellings of the same path (case, slash direction, trailing slash) count as one.
export function pathKey(path: string): string {
  return normalizePath(path).replace(/\\/g, '/').toLowerCase()
}

// The folder's own name, for showing above its full path.
export function directoryName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}
