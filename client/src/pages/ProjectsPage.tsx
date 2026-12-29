import { useMemo, useState, type ReactNode } from 'react'
import { browserProjects, useProjectsStore } from '../store/projects'
import { useSettings } from '../store/settings'
import type { Project } from '@scope/shared/types'
import { btnDanger, btnPrimary, btnSecondary, inputField } from '../styles'
import { Dialog } from '../components/ui/Dialog'
import { ProjectFormDialog } from '../components/projects/ProjectFormDialog'
import { ImportProjectFile } from '../components/projects/ImportProjectFile'
import { ProjectCard } from '../components/projects/ProjectCard'
import { PlusIcon } from '../components/ui/icons'
import { ModelsLink } from '../components/models/ModelsLink'

export function ProjectsPage() {
  const projects = useProjectsStore((s) => s.projects)
  const ready = useProjectsStore((s) => s.ready)
  const importProjects = useProjectsStore((s) => s.importProjects)
  const [legacy] = useState(browserProjects)
  const [importOpen, setImportOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [importMessage, setImportMessage] = useState('')
  const order = useSettings((s) => s.projectOrder)
  const createProject = useProjectsStore((s) => s.createProject)
  const updateProject = useProjectsStore((s) => s.updateProject)
  const deleteProject = useProjectsStore((s) => s.deleteProject)

  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Project | null>(null)

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return projects
      .filter((p) => p.name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (order === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
        return order === 'oldest' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt)
      })
  }, [projects, query, order])

  return (
    <div className="flex flex-col gap-8">
      <ModelsLink />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Projects</h1>
          <p className="mt-1 text-sm text-muted">Open a project to keep working, or start a new one.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ImportProjectFile />
          <button type="button" onClick={() => setCreating(true)} className={btnPrimary}>
            <PlusIcon />
            New project
          </button>
        </div>
      </div>

      {ready && legacy.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel p-4">
          <p className="flex-1 text-sm text-muted">Projects from an earlier version are saved in this browser.</p>
          <button type="button" className={btnSecondary} onClick={() => setImportOpen(true)}>Review browser import</button>
          {importMessage && <p role="status" className="basis-full text-sm text-muted">{importMessage}</p>}
        </div>
      )}
      <Dialog open={importOpen} onClose={() => setImportOpen(false)} title="Import browser projects">
        <p className="mt-3 text-sm text-muted">Review the names below. Existing projects with a matching name or ID are skipped. Imported edits can replace untouched sample projects.</p>
        <ul className="my-4 max-h-48 space-y-1 overflow-auto text-sm">
          {legacy.map((project, index) => (
            <li key={index}>{project.name}
              {projects.some((current) => current.id === project.id || current.name.toLowerCase() === project.name.toLowerCase()) &&
                <span className="ml-2 text-xs text-muted">Existing name or ID</span>}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => setImportOpen(false)}>Cancel</button>
          <button type="button" disabled={importing} className={btnPrimary} onClick={async () => {
            setImporting(true)
            const result = await importProjects(legacy)
            setImporting(false)
            if (result) {
              setImportMessage(`Imported ${result.imported}. Skipped ${result.skipped.length}.`)
              setImportOpen(false)
            } else {
              setImportOpen(false)
            }
          }}>Import projects</button>
        </div>
      </Dialog>

      {projects.length > 0 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search projects"
          aria-label="Search projects"
          className={`${inputField} w-full max-w-sm`}
        />
      )}

      {!ready ? <p className="text-sm text-muted">Loading projects…</p> : projects.length === 0 ? (
        <EmptyState title="No projects yet" body="Create your first project to start building a dataset.">
          <button type="button" onClick={() => setCreating(true)} className={btnPrimary}>
            <PlusIcon />
            New project
          </button>
        </EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState title="No matches" body={`No project matches “${query.trim()}”.`} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((project) => (
            <ProjectCard key={project.id} project={project} onEdit={setEditing} onDelete={setPendingDelete} />
          ))}
        </div>
      )}

      <ProjectFormDialog
        mode="create"
        open={creating}
        existingNames={projects.map((p) => p.name)}
        onClose={() => setCreating(false)}
        onSubmit={async (input) => {
          const saved = await createProject(input)
          if (saved) setCreating(false)
          return saved
        }}
      />

      <ProjectFormDialog
        mode="edit"
        open={editing !== null}
        initialName={editing?.name}
        initialMetadata={editing ?? undefined}
        initialModelIds={editing?.modelIds}
        initialDirectories={editing?.directories}
        initialWorkflow={editing?.workflow}
        existingNames={projects.filter((p) => p.id !== editing?.id).map((p) => p.name)}
        onClose={() => setEditing(null)}
        onSubmit={async (input) => {
          if (!editing) return false
          const saved = await updateProject(editing.id, input)
          if (saved) setEditing(null)
          return saved
        }}
      />

      <Dialog open={pendingDelete !== null} onClose={() => setPendingDelete(null)} title="Delete project?">
        {pendingDelete && (
          <>
            <p className="mt-3 text-sm text-muted">
              <span className="font-medium text-fg">{pendingDelete.name}</span> will be removed from your projects, along with its saved classes, boxes and recipes. Exported datasets stay on your disk. Your image files stay.
              This can’t be undone.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => setPendingDelete(null)} className={btnSecondary}>
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteProject(pendingDelete.id)
                  setPendingDelete(null)
                }}
                className={btnDanger}
              >
                Delete
              </button>
            </div>
          </>
        )}
      </Dialog>
    </div>
  )
}

function EmptyState({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line px-6 py-16 text-center">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-sm text-muted">{body}</p>
      {children}
    </div>
  )
}
