import { directoryName } from '@scope/shared/directories'
import type { ProjectDirectory } from '@scope/shared/types'
import { btnSecondary } from '../../styles'
import { FolderIcon } from '../ui/icons'

// Migration-only view for legacy projects that still have external folder links.
// New external folder links cannot be added; all data lives inside the application.
export function LinkedDirectoriesSection({
  directories,
  onMigrate,
}: {
  directories: ProjectDirectory[]
  onMigrate: (dir: ProjectDirectory) => void
}) {
  if (directories.length === 0) return null

  return (
    <section aria-labelledby="linked-folders-heading" className="flex flex-col gap-3">
      <div>
        <h3 id="linked-folders-heading" className="text-sm font-medium text-muted">
          Legacy linked folders
        </h3>
        <p className="mt-0.5 text-xs text-faint">
          External folder links are no longer used. Copy these folders into the project so all data lives inside S.C.O.P.E.
        </p>
      </div>

      <ul className="divide-y divide-line rounded-lg border border-line bg-panel">
        {directories.map((dir) => (
          <li key={dir.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div className="flex min-w-0 items-center gap-2.5">
              <FolderIcon width={16} height={16} className="shrink-0 text-muted" />
              <div className="min-w-0">
                <p className="truncate font-medium">{directoryName(dir.path)}</p>
                <p className="truncate font-mono text-xs text-faint" title={dir.path}>{dir.path}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[11px] text-warn">
                Legacy link
              </span>
              {dir.access !== 'write' && (
                <button
                  type="button"
                  onClick={() => onMigrate(dir)}
                  className={`${btnSecondary} px-2.5 py-1 text-xs`}
                >
                  Copy into project
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
