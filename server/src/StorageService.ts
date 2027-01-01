import { randomUUID } from 'node:crypto'
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statfsSync, statSync,
  writeFileSync, type Dirent,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { directoryName } from '@scope/shared/directories'
import { managedDirectoryId, managedDirectoryPath, parseManagedDatasetId } from '@scope/shared/managedDataSchema'
import {
  PORTABLE_ARCHIVE_VERSION,
  portableArchiveManifestSchema,
  type MoveWorkspaceReply,
  type PortableArchiveManifest,
  type PortableExportReply,
  type PortableRestoreReply,
  type ProjectStorageUsage,
  type StorageUsageSummary,
} from '@scope/shared/storageSchema'
import { DATABASE_NAME, withWorkspace, type Config } from './config.ts'
import { defaultRunner, type Runner } from './process.ts'
import { ImageRequestError, runImageModule } from './ProjectImages.ts'
import { ProjectError, ProjectRepository } from './ProjectRepository.ts'
import { makeWorkspaceFolder, WorkspaceError } from './Workspace.ts'
import type { WorkspaceHost } from './WorkspaceHost.ts'

const MAX_ARCHIVES = 6
const HOUR = 60 * 60_000

function folderSize(folder: string): number {
  if (!existsSync(folder)) return 0
  let total = 0
  const pending = [folder]
  while (pending.length) {
    const dir = pending.pop()!
    let entries: Dirent[]
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      const full = path.join(dir, String(entry.name))
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) pending.push(full)
      else if (entry.isFile()) {
        try { total += statSync(full).size } catch { /* skip */ }
      }
    }
  }
  return total
}

function countFiles(folder: string): number {
  if (!existsSync(folder)) return 0
  let count = 0
  const pending = [folder]
  while (pending.length) {
    const dir = pending.pop()!
    let entries: Dirent[]
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      const full = path.join(dir, String(entry.name))
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) pending.push(full)
      else if (entry.isFile()) count++
    }
  }
  return count
}

// Manages workspace storage reporting, safe relocation, and verified portable project archives (Plan 19.3 / 17.5).
export function storageService(
  host: WorkspaceHost,
  anyBusy: () => string | undefined,
  run: Runner = defaultRunner,
) {
  let archiveDir: string | undefined
  const archives = new Map<string, { filePath: string; downloadName: string }>()

  function ensureArchiveDir() {
    if (!archiveDir) archiveDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'scope-portable-')))
    return archiveDir
  }

  function registerArchive(filePath: string, downloadName: string): string {
    while (archives.size >= MAX_ARCHIVES) {
      const oldest = archives.keys().next().value!
      const entry = archives.get(oldest)
      archives.delete(oldest)
      if (entry) rmSync(entry.filePath, { force: true })
    }
    const id = randomUUID()
    archives.set(id, { filePath, downloadName })
    return id
  }

  function usageSummary(): StorageUsageSummary {
    const config = host.config()
    const db = new ProjectRepository(config.database, { create: false })
    try {
      const projects = db.list()
      const databaseBytes = statSync(config.database, { throwIfNoEntry: false })?.size ?? 0
      const runsRoot = path.join(config.workspaceRoot, 'runs')
      let freeBytes = 0
      try {
        const fsStats = statfsSync(config.workspaceRoot)
        freeBytes = Number(fsStats.bavail) * Number(fsStats.bsize)
      } catch { /* fallback 0 */ }

      const perProject: ProjectStorageUsage[] = projects.map((project) => {
        const pRoot = path.join(config.workspaceRoot, 'projects', project.id)
        const datasetsBytes = folderSize(path.join(pRoot, 'datasets'))
        const exportsBytes = folderSize(path.join(pRoot, 'exports'))
        const processedBytes = folderSize(path.join(pRoot, 'processed'))
        const runsBytes = db.runs(project.id).reduce((sum, r) => sum + folderSize(path.join(runsRoot, r.id)), 0)
        return {
          id: project.id,
          name: project.name,
          datasetCount: db.datasets(project.id).length,
          datasetsBytes,
          exportsBytes,
          processedBytes,
          runsBytes,
          totalBytes: datasetsBytes + exportsBytes + processedBytes + runsBytes,
        }
      })

      const runsBytes = folderSize(runsRoot)
      const totalWorkspaceBytes = folderSize(config.workspaceRoot)
      return {
        workspaceRoot: config.workspaceRoot,
        workspaceFrom: config.workspaceFrom,
        freeBytes,
        databaseBytes,
        runsBytes,
        totalWorkspaceBytes,
        projects: perProject,
      }
    } finally {
      db.close()
    }
  }

  // Safely copies the workspace to a new folder, verifies SQLite integrity + file count, and switches roots only after success.
  // Keeps the original folder untouched until the user confirms cleanup.
  async function moveWorkspace(explicitParent?: string): Promise<MoveWorkspaceReply> {
    const config = host.config()
    if (config.workspaceFrom === 'environment') {
      throw new WorkspaceError(409, 'SCOPE_PROJECT_DB controls the active workspace, so it cannot be moved from Settings.')
    }
    const busyReason = anyBusy()
    if (busyReason) throw new WorkspaceError(409, busyReason)

    let parent = explicitParent
    if (!parent) {
      const chosen = await runImageModule(config.root, run, ['file_manager.backup', 'pick-place'], { timeout: 610_000 })
      if (chosen === null) return { cancelled: true }
      if (typeof chosen !== 'string' || !path.isAbsolute(chosen)) {
        throw new ImageRequestError(502, 'The folder picker returned an invalid reply.')
      }
      parent = chosen
    }

    const targetFolder = makeWorkspaceFolder(config, parent)
    const previousPath = config.workspaceRoot
    let copiedFiles = 0

    try {
      // Quiesce routes and close open SQLite handles before copying.
      await host.replace(() => {
        const snapshotDb = path.join(targetFolder, DATABASE_NAME)
        const sourceDb = new DatabaseSync(config.database, { readOnly: true })
        try {
          sourceDb.prepare('VACUUM INTO ?').run(snapshotDb)
        } finally {
          sourceDb.close()
        }
        // Verify snapshot integrity.
        const checkDb = new DatabaseSync(snapshotDb, { readOnly: true })
        try {
          if (checkDb.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') {
            throw new Error('Copied database failed integrity_check.')
          }
        } finally {
          checkDb.close()
        }

        // Copy managed project folders, runs, and workspace manifest (never staging).
        for (const sub of ['projects', 'runs', 'workspace.json']) {
          const from = path.join(previousPath, sub)
          if (!existsSync(from)) continue
          cpSync(from, path.join(targetFolder, sub), { recursive: true, verbatimSymlinks: true })
        }

        const expectedFiles = countFiles(path.join(previousPath, 'projects')) + countFiles(path.join(previousPath, 'runs'))
        const actualFiles = countFiles(path.join(targetFolder, 'projects')) + countFiles(path.join(targetFolder, 'runs'))
        if (actualFiles < expectedFiles) {
          throw new Error('Copied workspace file count did not match the source.')
        }
        copiedFiles = actualFiles

        // Persist the new selection file only after verification succeeds.
        const nextConfig: Config = withWorkspace(config, targetFolder)
        const repo = new ProjectRepository(snapshotDb, { create: false })
        let workspaceId: string
        try {
          workspaceId = repo.workspaceId()
        } finally {
          repo.close()
        }
        const rel = path.relative(config.root, targetFolder)
        const savedPath = rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
          ? rel.split(path.sep).join('/') || '.'
          : targetFolder
        writeFileSync(
          config.selectionFile,
          JSON.stringify({ schemaVersion: 1, workspaceId, path: savedPath }, null, 2) + '\n',
          { mode: 0o600 },
        )
        return nextConfig
      })
      return { path: targetFolder, previousPath, copiedFiles }
    } catch (error) {
      rmSync(targetFolder, { recursive: true, force: true })
      if (error instanceof WorkspaceError || error instanceof ImageRequestError) throw error
      console.error('Could not move workspace', error)
      throw new WorkspaceError(500, 'Could not move the workspace. The original workspace was left untouched.')
    }
  }

  async function buildPortableArchive(projectId: string): Promise<PortableExportReply> {
    const config = host.config()
    const db = new ProjectRepository(config.database, { create: false })
    try {
      const bundle = db.exportBundle(projectId)
      const datasets = db.datasets(projectId)
      const files: PortableArchiveManifest['files'] = []
      const datasetRoots: Record<string, string> = {}

      for (const ds of datasets) {
        datasetRoots[ds.id] = path.join(config.workspaceRoot, 'projects', projectId, 'datasets', ds.id, 'files')
        for (const f of db.datasetFiles(projectId, ds.id)) {
          files.push({ datasetId: ds.id, relPath: f.relPath, kind: f.kind, size: f.size, sha256: f.sha256 })
        }
      }

      const linkedDirectoriesOmitted = bundle.project.directories.map((d) => directoryName(d.path))
      const manifest: PortableArchiveManifest = {
        archiveVersion: PORTABLE_ARCHIVE_VERSION,
        exportedAt: new Date().toISOString(),
        bundle,
        datasets: datasets.map((ds) => ({
          id: ds.id,
          name: ds.name,
          sourceKind: ds.sourceKind,
          sourceRef: ds.sourceRef,
          sourceVersion: ds.sourceVersion,
          license: ds.license,
          sourceUrl: ds.sourceUrl,
          fingerprint: ds.fingerprint,
          fileCount: ds.fileCount,
          imageCount: ds.imageCount,
          totalBytes: ds.totalBytes,
          createdAt: ds.createdAt,
          parentDatasetId: ds.parentDatasetId,
          recipeId: ds.recipeId,
          recipeName: ds.recipeName,
          recipeRevision: ds.recipeRevision,
        })),
        files,
        linkedDirectoriesOmitted,
      }

      const slug = bundle.project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'project'
      const downloadName = `${slug}.scope-project.zip`
      const outPath = path.join(ensureArchiveDir(), `${randomUUID()}.zip`)
      const reply = await runImageModule(config.root, run, ['file_manager.portable_archive', 'pack', outPath], {
        timeout: HOUR, maxBuffer: 16 * 1024 * 1024,
        input: JSON.stringify({ manifest, datasetRoots }),
      }) as { bytes: number }

      const archiveId = registerArchive(outPath, downloadName)
      return {
        archiveId,
        downloadName,
        totalBytes: reply.bytes,
        datasetCount: datasets.length,
        fileCount: files.length,
        linkedDirectoriesOmitted,
      }
    } finally {
      db.close()
    }
  }

  async function importPortableArchive(archiveZipPath: string): Promise<PortableRestoreReply> {
    const config = host.config()
    const stagingId = randomUUID()
    const stageDir = path.join(config.workspaceRoot, 'staging', `restore-${stagingId}`)
    mkdirSync(path.join(config.workspaceRoot, 'staging'), { recursive: true, mode: 0o700 })
    const movedTargets: string[] = []

    try {
      const unpacked = await runImageModule(config.root, run, [
        'file_manager.portable_archive', 'unpack', archiveZipPath, config.workspaceRoot, stageDir,
      ], { timeout: HOUR, maxBuffer: 55 * 1024 * 1024 }) as { manifest: unknown; bytes: number }

      const parsed = portableArchiveManifestSchema.safeParse(unpacked.manifest)
      if (!parsed.success) {
        throw new ProjectError(400, 'This portable archive has an invalid manifest.')
      }
      const manifest = parsed.data

      // Remap dataset IDs so restoring into any workspace never collides with existing datasets.
      const datasetIdMap = new Map<string, string>()
      for (const ds of manifest.datasets) {
        datasetIdMap.set(ds.id, randomUUID())
      }

      // Rewrite bundle's managed dataset annotation keys, defaultImageDirectoryId and graph nodes to new dataset IDs.
      const remapDirId = (id: string) => {
        const oldDsId = parseManagedDatasetId(id)
        const nextDsId = oldDsId ? datasetIdMap.get(oldDsId) : undefined
        return nextDsId ? managedDirectoryId(nextDsId) : id
      }
      const remapDirPath = (dirId: string, dirPath: string) => {
        const oldDsId = parseManagedDatasetId(dirId)
        const nextDsId = oldDsId ? datasetIdMap.get(oldDsId) : undefined
        return nextDsId ? managedDirectoryPath(nextDsId) : dirPath
      }

      const remappedBundle = {
        ...manifest.bundle,
        project: {
          ...manifest.bundle.project,
          ...(manifest.bundle.project.defaultImageDirectoryId
            ? { defaultImageDirectoryId: remapDirId(manifest.bundle.project.defaultImageDirectoryId) }
            : {}),
        },
        images: manifest.bundle.images.map((img) => ({
          ...img,
          directoryId: remapDirId(img.directoryId),
          directoryPath: remapDirPath(img.directoryId, img.directoryPath),
        })),
        graph: manifest.bundle.graph.content
          ? {
              ...manifest.bundle.graph,
              content: {
                ...manifest.bundle.graph.content,
                flows: manifest.bundle.graph.content.flows.map((flow) => ({
                  ...flow,
                  nodes: flow.nodes.map((node) => (
                    node.data.kind === 'directory'
                      ? { ...node, data: { ...node.data, refId: remapDirId(node.data.refId) } }
                      : node
                  )),
                })),
              },
            }
          : manifest.bundle.graph,
      }

      const db = new ProjectRepository(config.database, { create: false })
      try {
        // Always import as copy when id/name conflicts, or exact import when fresh.
        const preview = db.importBundle(remappedBundle, 'preview')
        const action = preview.conflicts.length ? 'copy' : 'import'
        const imported = db.importBundle(remappedBundle, action).imported!

        const projectDatasetsRoot = path.join(config.workspaceRoot, 'projects', imported.id, 'datasets')
        mkdirSync(projectDatasetsRoot, { recursive: true, mode: 0o700 })

        for (const ds of manifest.datasets) {
          const newDsId = datasetIdMap.get(ds.id)!
          const srcStage = path.join(stageDir, 'datasets', ds.id)
          const targetDir = path.join(projectDatasetsRoot, newDsId)
          renameSync(srcStage, targetDir)
          movedTargets.push(targetDir)

          const dsFiles = manifest.files
            .filter((f) => f.datasetId === ds.id)
            .map((f) => ({ relPath: f.relPath, kind: f.kind, size: f.size, sha256: f.sha256 }))
          db.commitDataset(imported.id, {
            id: newDsId,
            name: ds.name,
            sourceKind: ds.sourceKind,
            sourceRef: ds.sourceRef,
            sourceVersion: ds.sourceVersion,
            license: ds.license,
            sourceUrl: ds.sourceUrl,
            fingerprint: ds.fingerprint,
            fileCount: ds.fileCount,
            imageCount: ds.imageCount,
            totalBytes: ds.totalBytes,
            createdAt: ds.createdAt,
            parentDatasetId: ds.parentDatasetId ? datasetIdMap.get(ds.parentDatasetId) ?? null : null,
            recipeId: ds.recipeId,
            recipeName: ds.recipeName,
            recipeRevision: ds.recipeRevision,
          }, dsFiles)
        }

        return {
          projectId: imported.id,
          projectName: imported.name,
          datasetsRestored: manifest.datasets.length,
          filesRestored: manifest.files.length,
          linkedDirectoriesOmitted: manifest.linkedDirectoriesOmitted,
        }
      } catch (error) {
        for (const moved of movedTargets) rmSync(moved, { recursive: true, force: true })
        throw error
      } finally {
        db.close()
      }
    } finally {
      rmSync(stageDir, { recursive: true, force: true })
    }
  }

  function getArchive(archiveId: string) {
    return archives.get(archiveId)
  }

  function close() {
    archives.clear()
    if (archiveDir) {
      rmSync(archiveDir, { recursive: true, force: true })
      archiveDir = undefined
    }
  }

  return { usageSummary, moveWorkspace, buildPortableArchive, importPortableArchive, getArchive, close }
}

export type StorageService = ReturnType<typeof storageService>
