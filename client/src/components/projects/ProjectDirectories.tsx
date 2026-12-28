import { useEffect, useState } from 'react'
import { directoryName } from '@scope/shared/directories'
import { useProjectsStore } from '../../store/projects'
import { btnSecondary } from '../../styles'
import { DIRECTORY_ACCESS_HINTS, DIRECTORY_ACCESS_LABELS, type Project } from '@scope/shared/types'
import { requestProjectImage } from '../annotate/ProjectImageList'
import { AssignDirectoriesDialog } from './AssignDirectoriesDialog'
import { FolderIcon, PlusIcon } from '../ui/icons'

// The directories assigned to a project, shown on its Overview tab under the models.
export function ProjectDirectories({ project }: { project: Project }) {
  const updateProject = useProjectsStore((s) => s.updateProject)
  const [assigning, setAssigning] = useState(false)

  const { directories } = project

  // Folders that can be read without the system picker, until forgotten here or unassigned.
  const [remembered, setRemembered] = useState<string[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    requestProjectImage<{ directories: string[] }>('remembered', { project: project.id }).then(
      (reply) => { if (current) setRemembered(reply.directories) }, () => {})
    return () => { current = false }
  }, [project.id, directories])

  async function forget(directory: string) {
    setError('')
    try {
      await requestProjectImage('remembered', { project: project.id, directory }, { method: 'DELETE' })
      setRemembered((list) => list.filter((id) => id !== directory))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not forget the folder.')
    }
  }

  return (
    <section aria-labelledby="project-directories-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 id="project-directories-heading" className="text-base font-semibold tracking-tight">
            Directories
          </h2>
          <p className="text-sm text-muted">
            {directories.length === 0 ? 'No directories assigned yet' : `${directories.length} assigned`}
          </p>
        </div>
        <button type="button" onClick={() => setAssigning(true)} className={btnSecondary}>
          <PlusIcon />
          Assign directories
        </button>
      </div>

      {directories.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
          Assign directories to take data from, such as a folder of images, or to save to, such as where labels and
          exports go.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-panel">
          {directories.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-field text-muted">
                <FolderIcon />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold" title={d.path}>
                  {directoryName(d.path)}
                </h3>
                <p className="truncate font-mono text-xs text-muted" title={d.path}>
                  {d.path}
                </p>
              </div>
              {remembered.includes(d.id) && (
                <button type="button" onClick={() => void forget(d.id)} className={`${btnSecondary} shrink-0 px-2 py-1 text-xs`}
                  title="Access is remembered. Forget it to need the system picker again."
                  aria-label={`Forget access to ${directoryName(d.path)}`}>Forget access</button>
              )}
              <span
                title={DIRECTORY_ACCESS_HINTS[d.access]}
                className="shrink-0 rounded border border-line bg-field px-1.5 py-px text-xs text-muted"
              >
                {DIRECTORY_ACCESS_LABELS[d.access]}
                <span className="sr-only">: {DIRECTORY_ACCESS_HINTS[d.access]}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}

      <AssignDirectoriesDialog
        open={assigning}
        initial={directories}
        onClose={() => setAssigning(false)}
        onSave={async (next) => {
          const saved = await updateProject(project.id, { directories: next })
          if (saved) setAssigning(false)
          return saved
        }}
      />
    </section>
  )
}
