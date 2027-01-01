import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { directoryName } from '@scope/shared/directories'
import type { FolderSummary, ProjectSummary } from '@scope/shared/summarySchema'
import type { Project } from '@scope/shared/types'
import { editorTabLabel, isTabVisible } from '@scope/shared/workflowSchema'
import { parseManagedDatasetId } from '@scope/shared/managedDataSchema'
import { useManagedDatasets } from '../../hooks/useManagedDatasets'
import { requestProjectImage } from '../annotate/ProjectImageList'
import { count } from '../export/labels'
import { Card, textLink } from './Card'
import { useLoad } from './useLoad'

// A total is only known when every folder was counted. Null is never shown as zero.
function total(folders: FolderSummary[], value: (folder: FolderSummary) => number | null) {
  if (!folders.length) return null
  let sum = 0
  for (const folder of folders) {
    const next = value(folder)
    if (next === null) return null
    sum += next
  }
  return sum
}

const unreviewed = ({ images, reviewed, needsCheck }: FolderSummary) =>
  images === null || reviewed === null || needsCheck === null ? null : Math.max(0, images - reviewed - needsCheck)

export function CountsCard({ project, version }: { project: Project; version: number }) {
  // The folders counted depend on which directories are assigned.
  const directories = JSON.stringify(project.directories)
  const load = useCallback(
    () => requestProjectImage<ProjectSummary>('summary', { project: project.id }),
    [project.id, directories],
  )
  const managedDatasets = useManagedDatasets(project.id, version)
  const { data, error, retry } = useLoad(load, version)
  const editor = `/project/${project.id}/annotation`
  const editorVisible = isTabVisible(project, 'editor')
  const editorName = editorTabLabel(project.workflow)

  const tiles = data && [
    { term: 'Images', value: total(data.folders, (folder) => folder.images) },
    { term: 'Reviewed', value: total(data.folders, (folder) => folder.reviewed) },
    { term: 'Unreviewed', value: total(data.folders, unreviewed) },
    { term: 'Needs check', value: total(data.folders, (folder) => folder.needsCheck) },
    { term: 'Boxes', value: data.boxes },
    { term: 'Classes', value: data.classes },
  ]

  return (
    <Card title="Images and labels" loading={!data} error={error} onRetry={retry} className="md:col-span-2">
      {data && tiles && (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map(({ term, value }) => (
              <div key={term} className="min-w-0 rounded-md bg-field px-3 py-2">
                <dt className="text-xs text-muted">{term}</dt>
                <dd className={value === null ? 'text-sm text-faint' : 'text-lg font-semibold tabular-nums'}>
                  {value === null ? 'Not available' : value.toLocaleString()}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted">
            Saved labels: {count(data.labeledImages, 'image')} with boxes, {data.emptyImages.toLocaleString()} confirmed empty.
          </p>
          {!data.folders.length ? (
            <p className="text-sm text-muted">
              Images can’t be counted yet. Assign a directory to read from, under Directories on this page.
            </p>
          ) : (
            <ul aria-label="Image folders" className="divide-y divide-line rounded-md border border-line">
              {data.folders.map((folder) => {
                const managedId = parseManagedDatasetId(folder.directoryId)
                const managed = managedId ? managedDatasets.find((ds) => ds.id === managedId) : undefined
                const directory = project.directories.find((entry) => entry.id === folder.directoryId)
                const name = managed ? managed.name : directory ? directoryName(directory.path) : 'Dataset'
                const left = unreviewed(folder)
                const link = managedId
                  ? `${editor}?dataset=${encodeURIComponent(managedId)}`
                  : `${editor}?directory=${encodeURIComponent(folder.directoryId)}`
                return (
                  <li key={folder.directoryId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
                    <div className="min-w-0 flex-1 basis-52">
                      <p className="truncate text-sm font-medium" title={directory?.path}>{name}</p>
                      <p className="break-words text-xs text-muted">
                        {left === null
                          ? `Not available. Confirm this folder in ${editorVisible ? editorName : 'Export'} to count its images. If you already have, check that it is still there.`
                          : `${count(folder.images!, 'image')} · ${folder.reviewed} reviewed · ${left} unreviewed · ${folder.needsCheck} ${folder.needsCheck === 1 ? 'needs' : 'need'} a check`}
                      </p>
                    </div>
                    {!editorVisible ? (
                      <span className="text-xs text-muted">{folder.images ? `${folder.images} images` : ''}</span>
                    ) : left === null ? (
                      <Link to={link} className={`${textLink} text-sm`} aria-label={`Confirm ${name} in ${editorName}`}>Confirm folder</Link>
                    ) : left + folder.needsCheck! > 0 ? (
                      <Link to={link} className={`${textLink} text-sm`} aria-label={`Open ${name} in ${editorName}`}>Open in {editorName}</Link>
                    ) : (
                      <span className="text-sm text-muted">{folder.images ? 'All reviewed' : 'No images'}</span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}
