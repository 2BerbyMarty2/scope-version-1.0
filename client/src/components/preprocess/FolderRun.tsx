import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { FolderRunRequest, FolderRunResult } from '@scope/shared/batchSchema'
import { btnPrimary, btnSecondary } from '../../styles'
import type { Project } from '@scope/shared/types'
import { imageUrl } from '../annotate/ProjectImageList'
import { chooseDestination, SaveFolder, type Destination } from '../export/SaveFolder'
import { useExportJob } from '../export/useExportJob'
import { parseSteps, type PipelineStep } from '@scope/shared/preprocessSteps'

const MAX_LISTED = 100

const release = (grant: string) => void fetch(imageUrl('grant', { grant }), { method: 'DELETE', keepalive: true }).catch(() => {})

interface FolderRunProps {
  project: Project
  sourceDirectoryId: string
  // The open image folder's grant; undefined until it has been opened.
  sourceGrant: string | undefined
  steps: PipelineStep[]
}

// Shown under the preprocessing steps: runs them on every image of the folder, into a new folder.
export function FolderRun({ project, sourceDirectoryId, sourceGrant, steps }: FolderRunProps) {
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

  return (
    <section aria-labelledby="folder-run-heading" className="flex min-w-0 shrink-0 flex-col gap-2 border-t border-line pt-3">
      <div>
        <h3 id="folder-run-heading" className="text-sm font-semibold">Whole folder</h3>
        <p className="text-xs text-muted">Run these steps on every image and save copies in a new numbered folder. Originals are not changed.</p>
      </div>
      <SaveFolder project={project} destination={destination} disabled={running || choosing}
        assignLink={<Link to={`/project/${project.id}`} className="text-fg underline">Assign directories</Link>}
        onChoose={(start) => void choose(start)} />
      {choosing && <p role="status" className="text-xs text-muted">Choose the folder in the system picker…</p>}
      {(error || run.error) && <p role="alert" className="break-words text-xs text-danger-soft">{error || run.error}</p>}
      {running ? (
        <>
          <p role="status" className="text-xs text-muted">
            {job?.state === 'cancelling' ? 'Cancelling…' : 'Preprocessing images… You can leave this page; the run goes on.'}
          </p>
          {!!job?.total && <p className="text-xs text-faint">{job.done} of {job.total}</p>}
          <progress aria-label="Preprocessing progress" value={job?.total ? job.done : undefined} max={job?.total || undefined} className="block h-1.5 w-full accent-accent" />
          <div><button type="button" className={btnSecondary} disabled={!job || job.state === 'cancelling'} onClick={run.cancel}>Cancel</button></div>
        </>
      ) : (
        <>
          <button type="button" className={btnPrimary} disabled={!!blocked || choosing} aria-describedby={blocked ? 'folder-run-blocked' : undefined}
            onClick={() => void start()}>
            Run on all images
          </button>
          {blocked && <p id="folder-run-blocked" className="text-xs text-muted">{blocked}</p>}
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
    <div className="flex min-w-0 flex-col gap-2 rounded-md border border-line bg-field p-3 text-xs">
      <div role="status" className="space-y-1">
        <p className="break-all text-sm font-medium">Saved {name}</p>
        <p className="break-all font-mono text-muted">{path}</p>
        <p className="text-muted">{written} {written === 1 ? 'image' : 'images'} written.</p>
        {failed.length > 0 && <p className="text-warn">{failed.length} {failed.length === 1 ? 'image' : 'images'} could not be processed.</p>}
      </div>
      {failed.length > 0 && (
        <ul aria-label="Images that failed" tabIndex={0} className="max-h-32 overflow-y-auto text-muted">
          {failed.slice(0, MAX_LISTED).map((entry) => <li key={entry.name} className="break-all">{entry.name}: {entry.reason}</li>)}
          {failed.length > MAX_LISTED && <li>And {failed.length - MAX_LISTED} more, listed in preprocessing.json.</li>}
        </ul>
      )}
    </div>
  )
}
