import type { ReactNode } from 'react'
import { directoryName } from '@scope/shared/directories'
import type { Project } from '@scope/shared/types'
import { btnSecondary } from '../../styles'
import { requestProjectImage } from '../annotate/ProjectImageList'

// A folder confirmed in the system picker for saving, and the grant that lets the server write there.
export interface Destination {
  path: string
  grant: string
}

// Opens the system picker at `start`. Undefined when it is cancelled.
export async function chooseDestination(start = ''): Promise<Destination | undefined> {
  const reply = await requestProjectImage<Partial<Destination>>('choose-destination', { start }, { method: 'POST' })
  return reply.grant && reply.path ? { path: reply.path, grant: reply.grant } : undefined
}

// Where to save: the project's writable directories as places to start the picker, or any other folder.
export function SaveFolder({ project, destination, disabled, assignLink, onChoose }: {
  project: Project
  destination: Destination | undefined
  disabled: boolean
  // Shown when no directory is assigned for saving.
  assignLink: ReactNode
  onChoose: (start?: string) => void
}) {
  const writable = project.directories.filter((entry) => entry.access !== 'read')
  const button = `${btnSecondary} max-w-full px-2 py-1 text-xs`
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {!writable.length && <p className="text-xs text-muted">No directory is assigned for saving. {assignLink}</p>}
      <div role="group" aria-label="Choose where to save" className="flex min-w-0 flex-wrap gap-2">
        {writable.map((entry) => (
          <button key={entry.id} type="button" disabled={disabled} title={entry.path} className={button}
            onClick={() => onChoose(entry.path)}>
            <span className="truncate">Save in {directoryName(entry.path)}…</span>
          </button>
        ))}
        <button type="button" disabled={disabled} className={button} onClick={() => onChoose()}>Choose a folder…</button>
      </div>
      {destination && <p className="break-all font-mono text-xs text-faint">Saving to {destination.path}</p>}
    </div>
  )
}
