import { useState } from 'react'
import type { ProjectBundle } from '@scope/shared/projectBundleSchema'
import type { Project } from '@scope/shared/types'
import { projectRequest } from '../../store/projects'
import { btnSecondary } from '../../styles'

// Saves one project as a JSON file, through the browser's downloads.
export function ExportProject({ project }: { project: Project }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    setBusy(true)
    setError('')
    try {
      const bundle = await projectRequest<ProjectBundle>(`/${encodeURIComponent(project.id)}/bundle`)
      const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `${project.name.replace(/[\\/:*?"<>|]+/g, '-')}.scope-project.json`
      link.click()
      // Later, so the browser has started reading it.
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The project could not be exported.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-5">
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="text-sm font-semibold">Export project</h2>
        <p className="mt-1 text-sm text-muted">Save the project’s details, classes, boxes, recipes and graphs as a file. Images and model weights are not included.</p>
        {error && <p role="alert" className="mt-2 text-sm text-danger-soft">{error}</p>}
      </div>
      <button type="button" className={btnSecondary} disabled={busy} onClick={download}>{busy ? 'Exporting…' : 'Export project'}</button>
    </div>
  )
}
