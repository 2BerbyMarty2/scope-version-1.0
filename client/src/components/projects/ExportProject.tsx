import { useState } from 'react'
import type { ProjectBundle } from '@scope/shared/projectBundleSchema'
import type { PortableExportReply } from '@scope/shared/storageSchema'
import type { Project } from '@scope/shared/types'
import { projectRequest } from '../../store/projects'
import { btnPrimary, btnSecondary } from '../../styles'
import { DownloadIcon } from '../ui/icons'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

// Saves one project either as a lightweight metadata-only JSON file or as a portable
// verified .scope-project.zip archive containing managed dataset files (Plan 19.3 / 17.5).
export function ExportProject({ project }: { project: Project }) {
  const [busyJson, setBusyJson] = useState(false)
  const [busyArchive, setBusyArchive] = useState(false)
  const [archive, setArchive] = useState<PortableExportReply>()
  const [error, setError] = useState('')

  async function downloadJson() {
    setBusyJson(true)
    setError('')
    try {
      const bundle = await projectRequest<ProjectBundle>(`/${encodeURIComponent(project.id)}/bundle`)
      const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `${project.name.replace(/[\\/:*?"<>|]+/g, '-')}.scope-project.json`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The project could not be exported.')
    } finally {
      setBusyJson(false)
    }
  }

  async function buildPortable() {
    setBusyArchive(true)
    setError('')
    setArchive(undefined)
    try {
      const reply = await projectRequest<PortableExportReply>(
        `/${encodeURIComponent(project.id)}/portable-archive`,
        'POST',
        {},
      )
      setArchive(reply)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not build portable archive.')
    } finally {
      setBusyArchive(false)
    }
  }

  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-sm font-semibold">Export project</h2>
          <p className="mt-1 text-sm text-muted">
            Save a lightweight metadata file (details, workflow, classes, boxes, recipes and graphs) or a portable archive that also bundles this project’s imported datasets with SHA-256 checksums.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnSecondary} disabled={busyJson || busyArchive} onClick={() => void downloadJson()}>
            {busyJson ? 'Exporting…' : 'Metadata file (.json)'}
          </button>
          <button type="button" className={btnSecondary} disabled={busyJson || busyArchive} onClick={() => void buildPortable()}>
            {busyArchive ? 'Packing archive…' : 'Portable archive (.zip)'}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}

      {archive && (
        <div role="status" className="flex flex-col gap-2 rounded-md border border-accent/50 bg-field p-3 text-xs text-muted">
          <p className="font-medium text-fg">
            Portable archive ready: {archive.downloadName} ({formatBytes(archive.totalBytes)})
          </p>
          <p>
            Includes {archive.datasetCount} managed {archive.datasetCount === 1 ? 'dataset' : 'datasets'} ({archive.fileCount.toLocaleString()} verified files), labels, recipes, workflow and graph. Excludes credentials and machine-specific folder grants.
          </p>
          {archive.linkedDirectoriesOmitted.length > 0 && (
            <p className="text-warn">
              External linked folders not bundled: {archive.linkedDirectoriesOmitted.join(', ')}. Use Data → Copy into project first if you want them inside the archive.
            </p>
          )}
          <div className="pt-1">
            <a
              href={`/api/projects/portable-archive/${encodeURIComponent(archive.archiveId)}/download`}
              download={archive.downloadName}
              className={btnPrimary}
            >
              <DownloadIcon width={14} height={14} />
              Download {archive.downloadName}
            </a>
          </div>
        </div>
      )}
    </div>
  )
}
