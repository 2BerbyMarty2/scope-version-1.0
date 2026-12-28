import { useState } from 'react'
import { isFullPath, normalizePath, pathKey } from '@scope/shared/directories'
import type { DirectoryAccess, ProjectDirectory } from '@scope/shared/types'

// The state behind DirectoryEditor: the directories being assigned, and the path being
// typed to add next. It lives in a hook, not in the editor, so a form can ask for the
// final list when it is saved (see `finish`).
export function useDirectoryEditor(initial: ProjectDirectory[]) {
  const [directories, setDirectories] = useState(initial)
  const [path, setPathText] = useState('')
  const [access, setAccess] = useState<DirectoryAccess>('read')
  const [error, setError] = useState<string | null>(null)

  function setPath(text: string) {
    setPathText(text)
    setError(null)
  }

  // The list with the typed path added, or null (after saying why) when it can't be.
  function withTypedPath(): ProjectDirectory[] | null {
    const normalized = normalizePath(path)
    if (!normalized) {
      setError('Enter the directory’s path.')
      return null
    }
    if (!isFullPath(normalized)) {
      setError('Use the full path, like /Users/you/photos or ~/photos.')
      return null
    }
    if (directories.some((d) => pathKey(d.path) === pathKey(normalized))) {
      setError('This directory is already assigned. Change what it is used for in the list below.')
      return null
    }
    return [...directories, { id: crypto.randomUUID(), path: normalized, access }]
  }

  function add() {
    const next = withTypedPath()
    if (!next) return
    setDirectories(next)
    setPathText('')
    setError(null)
  }

  // The list to save. A path that was typed but not added yet is added first, so it is not lost;
  // if that path isn't valid this returns null and the error is showing.
  function finish(): ProjectDirectory[] | null {
    return path.trim() ? withTypedPath() : directories
  }

  return {
    directories,
    path,
    setPath,
    access,
    setAccess,
    error,
    setError,
    add,
    finish,
    remove: (id: string) => setDirectories((list) => list.filter((d) => d.id !== id)),
    changeAccess: (id: string, next: DirectoryAccess) =>
      setDirectories((list) => list.map((d) => (d.id === id ? { ...d, access: next } : d))),
  }
}

export type DirectoryEditorState = ReturnType<typeof useDirectoryEditor>
