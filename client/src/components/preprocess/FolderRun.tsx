import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { FolderRunRequest, FolderRunResult } from '@scope/shared/batchSchema'
import { directoryName } from '@scope/shared/directories'
import { parseSteps, type PipelineStep } from '@scope/shared/preprocessSteps'
import type { Project } from '@scope/shared/types'
import { releaseGrant as release } from '../../api/images'
import { btnPrimary, btnSecondary } from '../../styles'
import { chooseDestination, type Destination } from '../export/SaveFolder'
import { useExportJob } from '../export/useExportJob'

const MAX_LISTED = 100

interface FolderRunProps {
  project: Project
  sourceDirectoryId: string
  sourcePath?: string
  imageCount?: number
  // The open image folder's grant; undefined until it has been opened.
  sourceGrant: string | undefined
  steps: PipelineStep[]
}

// Anchored bottom batch-run footer: chooses where to save copies (originals are untouched)
// and runs the active pipeline on every image in the open folder.
export function FolderRun({ project, sourceDirectoryId, sourcePath, imageCount, sourceGrant, steps }: FolderRunProps) {
  const [destination, setDestination] = useState<Destination>()
  const [choosing, setChoosing] = useState(false)
  const [error, setError] = useState('')
  const run = useExportJob<FolderRunResult>(project.id, 'preprocess')
  const { job } = run
  const running = run.running || run.starting
  const active = useRef(true)
  const held = useRef<string>(undefined)

  function hold(grant: string | undefined) {
    if (held.current) release(held.current)
    held.current = grant
  }

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      hold(undefined)
    }
  }, [])

  function forget() {
    hold(undefined)
    setDestination(undefined)
  }

  async function choose(start?: string) {
    setError('')
    setChoosing(true)
    try {
      const chosen = await chooseDestination(start)
      if (!chosen) return // cancelled: the folder chosen before stays
      if (!active.current) return release(chosen.grant)
      hold(chosen.grant)
      setDestination(chosen)
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not confirm the folder.')
    } finally {
      if (active.current) setChoosing(false)
    }
  }

  const writable = project.directories.filter((entry) => entry.access !== 'read')
  const blocked =
    !sourceGrant ? 'Open the image folder first.'
    : !steps.some((step) => step.enabled) ? 'Add a step, or turn one on.'
    : !parseSteps(steps) ? 'A step has a setting that is not allowed.'
    : !destination ? 'Choose where to save the images.'
    : ''

  async function start() {
    if (!sourceGrant || !destination) return
    setError('')
    const request: FolderRunRequest = {
      project: project.id, source: { directory: sourceDirectoryId, grant: sourceGrant },
      destination: { grant: destination.grant }, steps,
    }
    // Refused access means the confirmed folder is no longer known to the server.
    if (await run.start('folder-runs', request) === 403 && active.current) forget()
  }

  const runLabel = imageCount !== undefined
    ? `Run on ${imageCount} ${imageCount === 1 ? 'image' : 'images'}`
    : 'Run on all images'

  return (
    <section
      aria-labelledby="folder-run-heading"
      className="flex min-w-0 shrink-0 flex-col gap-2 border-t border-line bg-canvas/70 p-3"
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <h3 id="folder-run-heading" className="font-medium text-muted">
          Save batch to
        </h3>
        <button
          type="button"
          disabled={running || choosing}
          onClick={() => void choose()}
          className="cursor-pointer font-medium text-accent-soft hover:underline focus-visible:outline-2 focus-visible:outline-accent-soft disabled:cursor-default disabled:opacity-50"
        >
          {destination ? 'Change folder…' : 'Choose folder…'}
        </button>
      </div>

      {destination ? (
        <p className="truncate font-mono text-[11px] text-faint" title={destination.path}>
          {destination.path}
        </p>
      ) : writable.length > 0 ? (
        <div role="group" aria-label="Assigned save folders" className="flex flex-wrap gap-1">
          {writable.map((entry) => (
            <button
              key={entry.id}
              type="button"
              disabled={running || choosing}
              title={entry.path}
              onClick={() => void choose(entry.path)}
              className="max-w-full cursor-pointer truncate rounded border border-line bg-field px-2 py-0.5 text-[11px] text-muted transition-colors hover:text-fg disabled:opacity-50"
            >
              {directoryName(entry.path)}…
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-faint">
          Saves copies to a new folder (originals unchanged).{' '}
          <Link to={`/project/${project.id}`} className="text-muted underline hover:text-fg">Assign directories</Link>
        </p>
      )}

      {choosing && <p role="status" className="text-xs text-muted">Choose the folder in the system picker…</p>}
      {(error || run.error) && <p role="alert" className="break-words text-xs text-danger-soft">{error || run.error}</p>}

      {running ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span role="status">{job?.state === 'cancelling' ? 'Cancelling…' : 'Preprocessing images…'}</span>
            {!!job?.total && <span className="tabular-nums text-faint">{job.done} / {job.total}</span>}
          </div>
          <progress
            aria-label="Preprocessing progress"
            value={job?.total ? job.done : undefined}
            max={job?.total || undefined}
            className="block h-1.5 w-full overflow-hidden rounded-full bg-line accent-accent-soft [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent-soft"
          />
          <button type="button" className={`${btnSecondary} w-full`} disabled={!job || job.state === 'cancelling'} onClick={run.cancel}>
            Cancel
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className={`${btnPrimary} w-full`}
            disabled={!!blocked || choosing}
            title={sourcePath ? `${directoryName(sourcePath)} · originals are not changed` : undefined}
            aria-describedby={blocked ? 'folder-run-blocked' : undefined}
            onClick={() => void start()}
          >
            {runLabel}
          </button>
          {blocked && <p id="folder-run-blocked" className="text-[11px] text-faint">{blocked}</p>}
        </>
      )}

      {job?.state === 'completed' && job.result && <Result result={job.result} />}
      {job?.state === 'cancelled' && <p role="status" className="text-xs text-muted">Run cancelled. Nothing was saved.</p>}
      {job?.state === 'failed' && <p role="alert" className="break-words text-xs text-danger-soft">{job.error}</p>}
    </section>
  )
}

function Result({ result }: { result: FolderRunResult }) {
  const { name, path, written, failed } = result
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md border border-line bg-field p-2.5 text-xs">
      <div role="status" className="space-y-0.5">
        <p className="break-all font-medium text-fg">Saved {name}</p>
        <p className="truncate font-mono text-[11px] text-faint" title={path}>{path}</p>
        <p className="text-muted">{written} {written === 1 ? 'image' : 'images'} written.</p>
        {failed.length > 0 && <p className="text-warn">{failed.length} {failed.length === 1 ? 'image' : 'images'} could not be processed.</p>}
      </div>
      {failed.length > 0 && (
        <ul aria-label="Images that failed" tabIndex={0} className="max-h-24 overflow-y-auto text-[11px] text-muted">
          {failed.slice(0, MAX_LISTED).map((entry) => <li key={entry.name} className="break-all">{entry.name}: {entry.reason}</li>)}
          {failed.length > MAX_LISTED && <li>And {failed.length - MAX_LISTED} more, listed in preprocessing.json.</li>}
        </ul>
      )}
    </div>
  )
}
