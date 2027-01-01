import { useCallback, useEffect, useState } from 'react'
import type { MoveWorkspaceReply, StorageUsageSummary } from '@scope/shared/storageSchema'
import { fetchStorageSummary, moveWorkspaceRequest } from '../../api/storage'
import { useProjectsStore } from '../../store/projects'
import { useWorkspaceStore } from '../../store/workspace'
import { btnSecondary } from '../../styles'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

// Settings -> Storage (Plan 19.3 / 17.5): active workspace location, usage by project,
// free disk space, and verified workspace relocation.
export function StoragePanel() {
  const checkWorkspace = useWorkspaceStore((s) => s.check)
  const loadProjects = useProjectsStore((s) => s.load)
  const [summary, setSummary] = useState<StorageUsageSummary>()
  const [loading, setLoading] = useState(true)
  const [moving, setMoving] = useState(false)
  const [moveResult, setMoveResult] = useState<MoveWorkspaceReply>()
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setSummary(await fetchStorageSummary())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not read storage usage.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function moveWorkspace() {
    setMoving(true)
    setError('')
    setMoveResult(undefined)
    try {
      const data = await moveWorkspaceRequest()
      if (data.cancelled) return
      setMoveResult(data)
      await checkWorkspace()
      await loadProjects()
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not move the workspace.')
    } finally {
      setMoving(false)
    }
  }

  return (
    <section aria-labelledby="storage-heading">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="storage-heading" className="text-sm font-semibold">Storage</h2>
        <button type="button" onClick={() => void load()} disabled={loading} className={`${btnSecondary} px-2.5 py-1 text-xs`}>
          Refresh
        </button>
      </div>
      <div className="divide-y divide-line rounded-lg border border-line bg-panel">
        <div className="space-y-3 px-5 py-4">
          {loading && !summary ? (
            <p className="text-sm text-muted">Measuring workspace storage…</p>
          ) : summary ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Active workspace</p>
                  <p className="mt-0.5 break-all font-mono text-xs text-muted">{summary.workspaceRoot}</p>
                  {summary.workspaceFrom === 'environment' && (
                    <p className="mt-1 text-xs text-faint">Controlled by SCOPE_PROJECT_DB.</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={moving || summary.workspaceFrom === 'environment'}
                  onClick={() => void moveWorkspace()}
                  className={btnSecondary}
                >
                  {moving ? 'Moving workspace…' : 'Move workspace…'}
                </button>
              </div>

              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded bg-field px-3 py-2">
                  <dt className="text-muted">Workspace total</dt>
                  <dd className="text-sm font-semibold tabular-nums">{formatBytes(summary.totalWorkspaceBytes)}</dd>
                </div>
                <div className="rounded bg-field px-3 py-2">
                  <dt className="text-muted">Database</dt>
                  <dd className="text-sm font-semibold tabular-nums">{formatBytes(summary.databaseBytes)}</dd>
                </div>
                <div className="rounded bg-field px-3 py-2">
                  <dt className="text-muted">Training runs</dt>
                  <dd className="text-sm font-semibold tabular-nums">{formatBytes(summary.runsBytes)}</dd>
                </div>
                <div className="rounded bg-field px-3 py-2">
                  <dt className="text-muted">Free disk space</dt>
                  <dd className="text-sm font-semibold tabular-nums">{formatBytes(summary.freeBytes)}</dd>
                </div>
              </dl>

              {moveResult?.path && (
                <div role="status" className="rounded-md border border-accent/50 bg-field p-3 text-xs text-muted">
                  <p className="font-medium text-fg">Workspace moved and verified ({moveResult.copiedFiles ?? 0} files copied).</p>
                  <p className="mt-1 break-all font-mono">New location: {moveResult.path}</p>
                  {moveResult.previousPath && (
                    <p className="mt-1 break-all">
                      The previous folder (<code className="font-mono">{moveResult.previousPath}</code>) was left intact until you choose to remove it.
                    </p>
                  )}
                </div>
              )}
            </>
          ) : null}
          {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
        </div>

        {summary && summary.projects.length > 0 && (
          <div className="px-5 py-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Usage by project</p>
            <div className="overflow-x-auto rounded border border-line bg-field">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Project</th>
                    <th className="px-3 py-2 font-medium">Datasets</th>
                    <th className="px-3 py-2 font-medium">Exports &amp; outputs</th>
                    <th className="px-3 py-2 font-medium">Runs</th>
                    <th className="px-3 py-2 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {summary.projects.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-1.5 font-medium text-fg">{p.name}</td>
                      <td className="px-3 py-1.5 tabular-nums text-muted">
                        {formatBytes(p.datasetsBytes)} ({p.datasetCount})
                      </td>
                      <td className="px-3 py-1.5 tabular-nums text-muted">
                        {formatBytes(p.exportsBytes + p.processedBytes)}
                      </td>
                      <td className="px-3 py-1.5 tabular-nums text-muted">{formatBytes(p.runsBytes)}</td>
                      <td className="px-3 py-1.5 text-right font-medium tabular-nums text-fg">{formatBytes(p.totalBytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
