import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import type { SavedExport } from '@scope/shared/datasetSchema'
import { projectRequest } from '../../store/projects'
import { count, SPLITS } from '../export/labels'
import { when } from '../history/format'
import { Card, textLink } from './Card'
import { useLoad } from './useLoad'

export function ExportCard({ projectId, version }: { projectId: string; version: number }) {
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

  return (
    <Card title="Latest dataset export" loading={!data} error={error} onRetry={retry}>
      {!latest ? (
        <p className="text-sm text-muted">No dataset exported yet. Use Dataset export on this page.</p>
      ) : (
        <>
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{latest.name}</p>
            <p className="text-xs text-muted">
              {when(latest.createdAt)} · {count(images, 'image')}, {count(boxes, 'box', 'boxes')}
            </p>
            <p className="text-xs text-faint">{splits.map(({ label, images: size }) => `${label} ${size}`).join(' · ')}</p>
          </div>
          {latest.present ? (
            <p className="text-sm"><Link to={`/project/${projectId}/training`} className={textLink}>Train on a dataset</Link></p>
          ) : (
            <p className="break-all text-sm text-warn">
              Folder not found at {latest.path}. Under Dataset export on this page, export again or look for moved exports.
            </p>
          )}
        </>
      )}
    </Card>
  )
}
