import type { WorkspaceStatus } from '@scope/shared/workspaceSchema'
import { Dialog } from '../components/ui/Dialog'
import { LogoMark } from '../components/ui/icons'
import { useFocusHeading } from '../hooks/useFocusHeading'
import { usePageTitle } from '../hooks/usePageTitle'
import { useWorkspaceStore } from '../store/workspace'
import { btnPrimary, btnSecondary } from '../styles'

type Problem = Exclude<WorkspaceStatus, { state: 'ready' }>

const TITLES = {
  missing: 'The workspace is missing',
  mismatched: 'This is a different workspace',
  unreadable: 'The database can\'t be read',
  newer: 'This workspace needs a newer version',
}

// Shown instead of the app when the server has no database it can trust. Nothing is created until the
// person chooses.
export function WorkspacePage({ status }: { status: Problem }) {
  usePageTitle(TITLES[status.state])
  const heading = useFocusHeading(status.state)
  const { busy, error, candidate, retry, choose, apply, createWorkspace, dismiss } = useWorkspaceStore()

  const locate = {
    key: 'locate', title: 'Locate workspace', action: () => void choose('locate'),
    text: 'Choose the folder you moved. Nothing in it is changed, apart from an upgrade of an older database.',
  }
  const restore = {
    key: 'restore', title: 'Restore backup', action: () => void choose('restore'),
    text: 'Choose a database backup. It holds projects and labels, not training runs or images. A database already there is renamed and kept.',
  }
  const create = {
    key: 'create', title: 'Create new workspace', action: () => void createWorkspace(status.defaultFree ? 'default' : 'choose'),
    text: status.defaultFree ? 'Starts again with the sample projects, in the usual folder.'
      : 'Starts again with the sample projects, in a new folder you choose. The old folder is not touched.',
  }
  // When only the database is gone, the backup is the likely answer.
  const actions = status.fromEnvironment ? [restore]
    : status.state === 'missing' ? [locate, restore, create] : [restore, locate, create]

  return (
    <main className="mx-auto max-w-2xl px-6 py-10">
      <p className="flex items-center gap-2.5 text-sm font-semibold"><LogoMark /> S.C.O.P.E.</p>
      <h1 ref={heading} tabIndex={-1} className="mt-6 text-2xl font-semibold tracking-tight">{TITLES[status.state]}</h1>
      <p className="mt-2 text-sm text-muted">{status.message}</p>
      <p className="mt-2 break-all rounded-md border border-line bg-panel px-3 py-2 font-mono text-xs">{status.path}</p>
      {status.fromEnvironment && <p className="mt-2 text-sm text-muted">
        SCOPE_PROJECT_DB decides where the database is. Change it and restart to use another one.
      </p>}

      <ul className="mt-6 divide-y divide-line rounded-lg border border-line bg-panel">
        {actions.map((entry, index) => (
          <li key={entry.key} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted">{entry.text}</p>
            <button type="button" disabled={busy} onClick={entry.action} className={`${index ? btnSecondary : btnPrimary} shrink-0`}>
              {entry.title}
            </button>
          </li>
        ))}
      </ul>

      <button type="button" disabled={busy} onClick={() => void retry()} className={`${btnSecondary} mt-4`}>Try again</button>
      <p className="mt-4 text-sm text-faint">Keep the workspace on this computer: synced folders and network drives can damage the database.</p>
      {error && <p role="alert" className="mt-4 text-sm text-danger-soft">{error}</p>}

      <Dialog open={candidate !== null} onClose={dismiss} locked={busy}
        title={candidate?.kind === 'restore' ? 'Restore this backup?' : 'Open this workspace?'}>
        {candidate && <>
          <p className="mt-3 break-all font-mono text-xs">{candidate.path}</p>
          <ul className="mt-3 space-y-1 text-sm text-muted">
            <li>{candidate.projects} {candidate.projects === 1 ? 'project' : 'projects'}</li>
            {candidate.same === false && <li className="text-danger-soft">This is a different workspace from the one expected.</li>}
            {candidate.upgrades && <li>Its database will be upgraded. A copy of the old one is kept.</li>}
            {candidate.target === 'new' && <li>You will choose where to make a new folder for it.</li>}
          </ul>
          {error && <p role="alert" className="mt-3 text-sm text-danger-soft">{error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={dismiss} className={btnSecondary}>Cancel</button>
            <button type="button" disabled={busy} onClick={() => void apply()} className={btnPrimary}>
              {candidate.kind === 'restore' ? 'Restore' : 'Open'}
            </button>
          </div>
        </>}
      </Dialog>
    </main>
  )
}
