import { useId, useState } from 'react'
import { directoryName } from '@scope/shared/directories'
import type { ManagedDataset } from '@scope/shared/managedDataSchema'
import type { ProjectDirectory } from '@scope/shared/types'
import { editorTabLabel, isTabVisible } from '@scope/shared/workflowSchema'
import { ImportJobsBanner } from '../../components/data/ImportJobsBanner'
import { KaggleBrowser } from '../../components/data/KaggleBrowser'
import { LinkedDirectoriesSection } from '../../components/data/LinkedDirectoriesSection'
import { LocalImportDialog } from '../../components/data/LocalImportDialog'
import { ManagedDatasetCard } from '../../components/data/ManagedDatasetCard'
import { MergeDatasetsDialog } from '../../components/data/MergeDatasetsDialog'
import { formatBytes, isImportJobActive, useProjectDataTab } from '../../components/data/useProjectDataTab'
import { YoloLabelImportDialog } from '../../components/data/YoloLabelImportDialog'
import { Dialog } from '../../components/ui/Dialog'
import { PlusIcon } from '../../components/ui/icons'
import { useProjectsStore } from '../../store/projects'
import { btnDanger, btnPrimary, btnSecondary, inputField } from '../../styles'
import { useProject } from './useProject'

export function DataTab() {
  const project = useProject()
  const loadProjects = useProjectsStore((s) => s.load)
  const data = useProjectDataTab(project.id, () => void loadProjects())

  const [localOpen, setLocalOpen] = useState(false)
  const [kaggleOpen, setKaggleOpen] = useState(false)
  const [yoloDataset, setYoloDataset] = useState<ManagedDataset | null>(null)
  const [pendingDelete, setPendingDelete] = useState<ManagedDataset | null>(null)
  const [removing, setRemoving] = useState(false)
  const [mergeInitialId, setMergeInitialId] = useState<string | null>(null)

  const [renaming, setRenaming] = useState<ManagedDataset | null>(null)
  const [renameText, setRenameText] = useState('')
  const [renamingBusy, setRenamingBusy] = useState(false)

  const [deriving, setDeriving] = useState<ManagedDataset | null>(null)
  const [deriveRecipeId, setDeriveRecipeId] = useState('')
  const [deriveName, setDeriveName] = useState('')
  const [derivingBusy, setDerivingBusy] = useState(false)

  const [migrating, setMigrating] = useState<ProjectDirectory | null>(null)
  const [migrateName, setMigrateName] = useState('')
  const [migrateRemoveLink, setMigrateRemoveLink] = useState(false)
  const [migratingBusy, setMigratingBusy] = useState(false)

  const renameInputId = useId()
  const deriveRecipeSelectId = useId()
  const deriveNameId = useId()
  const migrateNameId = useId()

  async function confirmRemove() {
    if (!pendingDelete || removing) return
    setRemoving(true)
    if (await data.removeDataset(pendingDelete.id)) setPendingDelete(null)
    setRemoving(false)
  }

  async function confirmRename() {
    if (!renaming || renamingBusy || !renameText.trim()) return
    setRenamingBusy(true)
    if (await data.renameDataset(renaming.id, renameText.trim())) setRenaming(null)
    setRenamingBusy(false)
  }

  async function confirmDerive() {
    if (!deriving || derivingBusy || !deriveName.trim()) return
    const recipe = data.recipes.find((r) => r.id === deriveRecipeId)
    if (!recipe) return
    setDerivingBusy(true)
    if (await data.deriveDataset(deriving.id, recipe.id, recipe.revision, deriveName.trim())) setDeriving(null)
    setDerivingBusy(false)
  }

  async function confirmMigrate() {
    if (!migrating || migratingBusy || !migrateName.trim()) return
    setMigratingBusy(true)
    if (await data.migrateLinked(migrating.id, migrateName.trim(), migrateRemoveLink)) setMigrating(null)
    setMigratingBusy(false)
  }

  const editorVisible = isTabVisible(project, 'editor')
  const editorName = editorTabLabel(project.workflow)
  const visibleJobs = data.jobs.filter((job) => isImportJobActive(job) || job.state === 'failed' || job.state === 'cancelled').slice(0, 5)

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Data</h1>
          <p className="mt-1 text-sm text-muted">
            Import local folders or Kaggle datasets into this project. Imported copies are owned by this project and work offline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setLocalOpen(true)} className={btnPrimary}>
            <PlusIcon />
            Import folder
          </button>
          <button type="button" onClick={() => setKaggleOpen((open) => !open)} className={btnSecondary}>
            Browse Kaggle
          </button>
        </div>
      </div>

      {data.error && <p role="alert" className="text-sm text-danger-soft">{data.error}</p>}

      {kaggleOpen && (
        <KaggleBrowser
          project={project}
          onStarted={() => void data.refresh()}
          onClose={() => setKaggleOpen(false)}
        />
      )}

      <ImportJobsBanner
        jobs={visibleJobs}
        onCancel={(jobId) => void data.cancelJob(jobId)}
        onRetry={(jobId) => void data.retryJob(jobId)}
      />

      <section aria-labelledby="managed-datasets-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="managed-datasets-heading" className="text-base font-semibold tracking-tight">Project datasets</h2>
          <span className="text-xs text-muted">{data.datasets.length} imported</span>
        </div>

        {data.loading ? (
          <p className="text-sm text-muted">Loading datasets…</p>
        ) : data.datasets.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line px-6 py-12 text-center">
            <p className="text-sm font-medium">No imported datasets yet</p>
            <p className="max-w-md text-sm text-muted">
              Choose <strong>Import folder</strong> to copy local photos into this project, or <strong>Browse Kaggle</strong> to download a pinned dataset version.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button type="button" onClick={() => setLocalOpen(true)} className={btnPrimary}>Import folder</button>
              <button type="button" onClick={() => setKaggleOpen(true)} className={btnSecondary}>Browse Kaggle</button>
            </div>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {data.datasets.map((ds) => (
              <ManagedDatasetCard
                key={ds.id}
                projectId={project.id}
                dataset={ds}
                duplicateTarget={ds.duplicateOfIds.length ? data.datasets.find((other) => other.id === ds.duplicateOfIds[0]) : undefined}
                editorVisible={editorVisible}
                editorName={editorName}
                hasRecipes={data.recipes.length > 0}
                canMerge={data.datasets.length >= 2}
                onDerive={() => {
                  setDeriving(ds)
                  setDeriveRecipeId(data.recipes[0].id)
                  setDeriveName(`${ds.name} (${data.recipes[0].name})`.slice(0, 80))
                }}
                onImportYolo={() => setYoloDataset(ds)}
                onMerge={() => setMergeInitialId(ds.id)}
                onRename={() => { setRenaming(ds); setRenameText(ds.name) }}
                onRemove={() => setPendingDelete(ds)}
              />
            ))}
          </ul>
        )}
      </section>

      <LinkedDirectoriesSection
        directories={project.directories}
        onMigrate={(dir) => {
          setMigrating(dir)
          setMigrateName(directoryName(dir.path).slice(0, 80))
          setMigrateRemoveLink(true)
        }}
      />

      <LocalImportDialog project={project} open={localOpen} onClose={() => setLocalOpen(false)} onStarted={() => void data.refresh()} />
      <MergeDatasetsDialog
        projectId={project.id}
        datasets={data.datasets}
        initialDatasetId={mergeInitialId ?? undefined}
        open={mergeInitialId !== null}
        onClose={() => setMergeInitialId(null)}
        onMerged={() => { void data.refresh(); void loadProjects() }}
      />
      <YoloLabelImportDialog project={project} dataset={yoloDataset} open={yoloDataset !== null} onClose={() => setYoloDataset(null)} onApplied={() => void data.refresh()} />

      <Dialog open={renaming !== null} onClose={() => setRenaming(null)} title="Rename dataset">
        {renaming && (
          <form onSubmit={(e) => { e.preventDefault(); void confirmRename() }} className="mt-4 space-y-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={renameInputId} className="text-xs font-medium text-muted">Dataset name</label>
              <input id={renameInputId} type="text" maxLength={80} value={renameText} onChange={(e) => setRenameText(e.target.value)} className={inputField} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenaming(null)} className={btnSecondary}>Cancel</button>
              <button type="submit" disabled={renamingBusy || !renameText.trim()} className={btnPrimary}>
                {renamingBusy ? 'Saving…' : 'Save name'}
              </button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={deriving !== null} onClose={() => setDeriving(null)} title="Create processed dataset">
        {deriving && (
          <form onSubmit={(e) => { e.preventDefault(); void confirmDerive() }} className="mt-4 space-y-4 text-sm">
            <p className="text-muted">
              Applies a saved recipe once to every image in <strong className="text-fg">{deriving.name}</strong> and saves a new derived dataset for labeling. Originals stay untouched and Output will never apply this recipe twice.
            </p>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={deriveRecipeSelectId} className="text-xs font-medium text-muted">Saved recipe</label>
              <select
                id={deriveRecipeSelectId}
                value={deriveRecipeId}
                onChange={(e) => {
                  const id = e.target.value
                  setDeriveRecipeId(id)
                  const rec = data.recipes.find((r) => r.id === id)
                  if (rec) setDeriveName(`${deriving.name} (${rec.name})`.slice(0, 80))
                }}
                className={inputField}
              >
                {data.recipes.map((r) => <option key={r.id} value={r.id}>{r.name} (version {r.revision})</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={deriveNameId} className="text-xs font-medium text-muted">New dataset name</label>
              <input id={deriveNameId} type="text" maxLength={80} value={deriveName} onChange={(e) => setDeriveName(e.target.value)} className={inputField} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeriving(null)} className={btnSecondary}>Cancel</button>
              <button type="submit" disabled={derivingBusy || !deriveName.trim() || !deriveRecipeId} className={btnPrimary}>
                {derivingBusy ? 'Starting…' : 'Create processed set'}
              </button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={migrating !== null} onClose={() => setMigrating(null)} title="Copy linked folder into project">
        {migrating && (
          <form onSubmit={(e) => { e.preventDefault(); void confirmMigrate() }} className="mt-4 space-y-4 text-sm">
            <p className="text-muted">
              Copies <strong className="text-fg">{directoryName(migrating.path)}</strong> into this project’s managed storage, verifies every file, and migrates saved annotations, default selection and graph references automatically. External originals are never modified or deleted.
            </p>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={migrateNameId} className="text-xs font-medium text-muted">Dataset name</label>
              <input id={migrateNameId} type="text" maxLength={80} value={migrateName} onChange={(e) => setMigrateName(e.target.value)} className={inputField} />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={migrateRemoveLink} onChange={(e) => setMigrateRemoveLink(e.target.checked)} className="size-3.5 accent-accent" />
              Remove the external folder link after the copy is verified
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMigrating(null)} className={btnSecondary}>Cancel</button>
              <button type="submit" disabled={migratingBusy || !migrateName.trim()} className={btnPrimary}>
                {migratingBusy ? 'Starting copy…' : 'Copy into project'}
              </button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={pendingDelete !== null} onClose={() => setPendingDelete(null)} title="Remove imported dataset?">
        {pendingDelete && (
          <div className="mt-3 space-y-4 text-sm text-muted">
            <p>
              Move <strong className="text-fg">{pendingDelete.name}</strong> ({formatBytes(pendingDelete.totalBytes)}) to the Trash and clear its{' '}
              {pendingDelete.reviewedCount} saved image reviews from this project? External originals are never touched.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPendingDelete(null)} className={btnSecondary}>Cancel</button>
              <button type="button" disabled={removing} onClick={() => void confirmRemove()} className={btnDanger}>
                {removing ? 'Removing…' : 'Move to Trash'}
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  )
}
