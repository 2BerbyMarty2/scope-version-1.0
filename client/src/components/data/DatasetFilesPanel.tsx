import { useEffect, useState } from 'react'
import type { ManagedDataset, ManagedDatasetFile } from '@scope/shared/managedDataSchema'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary, inputField } from '../../styles'
import { PencilIcon } from '../ui/icons'

const FILE_LIMIT = 60

// Expandable file list for a managed dataset supporting inline file renaming
// while preserving stable file IDs and annotation history (Plan 19.2 / 18.3).
export function DatasetFilesPanel({ projectId, dataset }: { projectId: string; dataset: ManagedDataset }) {
  const [files, setFiles] = useState<ManagedDatasetFile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void projectRequest<ManagedDatasetFile[]>(
      `/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(dataset.id)}/files`,
    ).then((list) => {
      if (active) setFiles(list)
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Could not list dataset files.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [projectId, dataset.id])

  async function saveRename(file: ManagedDatasetFile) {
    if (saving || !draftName.trim()) return
    setSaving(true)
    setError('')
    try {
      const updated = await projectRequest<ManagedDatasetFile>(
        `/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(dataset.id)}/files/${encodeURIComponent(file.id)}`,
        'PATCH',
        { newName: draftName.trim() },
      )
      setFiles((list) => list.map((f) => (f.id === file.id ? updated : f)))
      setEditingId(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not rename file.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="text-xs text-muted">Loading files…</p>

  return (
    <div className="space-y-2 rounded-md border border-line bg-field p-3">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>Files ({files.length.toLocaleString()}) · renaming keeps labels intact</span>
      </div>
      {error && <p role="alert" className="text-xs text-danger-soft">{error}</p>}
      <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded border border-line bg-panel text-xs">
        {files.slice(0, FILE_LIMIT).map((file) => {
          const isEditing = editingId === file.id
          const slash = file.relPath.lastIndexOf('/')
          const prefix = slash >= 0 ? file.relPath.slice(0, slash + 1) : ''
          const base = slash >= 0 ? file.relPath.slice(slash + 1) : file.relPath
          return (
            <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
              {isEditing ? (
                <form
                  onSubmit={(e) => { e.preventDefault(); void saveRename(file) }}
                  className="flex min-w-0 flex-1 items-center gap-1.5"
                >
                  {prefix && <span className="shrink-0 font-mono text-faint">{prefix}</span>}
                  <input
                    type="text"
                    aria-label="New filename"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className={`${inputField} min-w-0 flex-1 py-1 font-mono text-xs`}
                  />
                  <button type="submit" disabled={saving} className={`${btnPrimary} px-2 py-1 text-xs`}>Save</button>
                  <button type="button" onClick={() => setEditingId(null)} className={`${btnSecondary} px-2 py-1 text-xs`}>Cancel</button>
                </form>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate font-mono text-fg" title={file.relPath}>{file.relPath}</span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-faint">{file.kind}</span>
                    <button
                      type="button"
                      aria-label={`Rename ${file.relPath}`}
                      onClick={() => { setEditingId(file.id); setDraftName(base); setError('') }}
                      className={`${btnSecondary} px-1.5 py-0.5 text-[11px]`}
                    >
                      <PencilIcon width={12} height={12} />
                    </button>
                  </div>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {files.length > FILE_LIMIT && (
        <p className="text-[11px] text-faint">Showing first {FILE_LIMIT} of {files.length.toLocaleString()} files.</p>
      )}
    </div>
  )
}
