import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import type { SavedExport } from '@scope/shared/datasetSchema'
import type { Project } from '@scope/shared/types'
import { effectiveOutputTools, isTabVisible } from '@scope/shared/workflowSchema'
import { projectRequest } from '../../store/projects'
import { count, SPLITS } from '../export/labels'
import { when } from '../history/format'
import { Card, textLink } from './Card'
import { useLoad } from './useLoad'

export function ExportCard({ project, version }: { project: Project; version: number }) {
  if (isTabVisible(project, 'output') && !effectiveOutputTools(project.workflow).trainingSplit && !isTabVisible(project, 'training')) {
    return (
      <section id="project-output" aria-label="Export" className="flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-panel p-4 md:col-span-2">
        <h3 className="text-sm font-semibold">Export</h3>
        <p className="text-sm text-muted">Preview files and save a copy in a folder or ZIP archive.</p>
        <Link to={`/project/${project.id}/output`} className={`${textLink} self-start text-sm`}>Go to Export</Link>
      </section>
    )
  }
  return <DatasetCard project={project} version={version} />
}

function DatasetCard({ project, version }: { project: Project; version: number }) {
  const projectId = project.id
  const load = useCallback(
    () => projectRequest<SavedExport[]>(`/${encodeURIComponent(projectId)}/exports`),
    [projectId],
  )
  const { data, error, retry } = useLoad(load, version)
  // By date: a folder added again later is listed first though it is older.
  const latest = data?.reduce<SavedExport | undefined>((best, entry) => !best || entry.createdAt > best.createdAt ? entry : best, undefined)
  const splits = latest ? SPLITS.flatMap(({ id, label }) => latest.counts[id] ? [{ label, ...latest.counts[id] }] : []) : []
  const images = splits.reduce((sum, split) => sum + split.images, 0)
  const boxes = splits.reduce((sum, split) => sum + split.boxes.reduce((a, b) => a + b, 0), 0)
  const outputVisible = isTabVisible(project, 'output')
  const trainingVisible = isTabVisible(project, 'training')

  return (
    <Card sectionId="project-output" title="Latest dataset export" loading={!data} error={error} onRetry={retry}>
      {!latest ? (
        <p className="text-sm text-muted">No training dataset exported yet.</p>
      ) : (
        <>
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{latest.name}</p>
            <p className="text-xs text-muted">
              {when(latest.createdAt)} · {count(images, 'image')}, {count(boxes, 'box', 'boxes')}
            </p>
            <p className="text-xs text-faint">{splits.map(({ label, images: size }) => `${label} ${size}`).join(' · ')}</p>
          </div>
          {!latest.present && (
            <p className="break-all text-sm text-warn">
              Folder not found at {latest.path}.
              {outputVisible && effectiveOutputTools(project.workflow).trainingSplit && ' Use Export to find the moved folder or export again.'}
            </p>
          )}
        </>
      )}
      {(outputVisible || (latest?.present && trainingVisible)) && (
        <div className="flex flex-wrap gap-3 text-sm">
          {outputVisible && <Link to={`/project/${projectId}/output`} className={textLink}>Go to Export</Link>}
          {latest?.present && trainingVisible && (
            <Link to={`/project/${projectId}/training`} className={textLink}>Train on a dataset</Link>
          )}
        </div>
      )}
    </Card>
  )
}
