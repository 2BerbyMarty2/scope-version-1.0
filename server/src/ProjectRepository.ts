import type { ImageAnnotations, ImageIdentity, ImageSource } from '@scope/shared/annotationSchema'
import type { SavedExport } from '@scope/shared/datasetSchema'
import type { SavedGraph } from '@scope/shared/graphSchema'
import type { ImportJob, ManagedDataset, ManagedDatasetFile } from '@scope/shared/managedDataSchema'
import type { BundleAction, BundleImportReply, ProjectBundle } from '@scope/shared/projectBundleSchema'
import type { Recipe } from '@scope/shared/recipe'
import type { RunRecord } from '@scope/shared/trainingSchema'
import type { Project } from '@scope/shared/types'
import {
  annotationClasses, classNames, getAnnotations, imageReviews, labelCounts,
  readDatasetAnnotations, reconnectAnnotations, saveAnnotations,
} from './db/annotationsRepo.ts'
import { exportBundle, importBundle } from './db/bundlesRepo.ts'
import { DbContext, openSqliteFile, ProjectError, SCHEMA_VERSION } from './db/connection.ts'
import {
  addFoundExports, allImportJobIds, applyYoloLabels, batchRenameDatasetFileRecords,
  commitDataset, commitMergedDataset, createImportJob, datasetFiles, datasetRecord,
  deleteDatasetFileRecords, getImportJob, incompleteImportJobs, listDatasets,
  listExports, listImportJobs, listRuns, recordExport, recordRun, remapLinkedToManaged,
  removeDataset, removeExport, removeRun, renameDataset, renameDatasetFileRecord,
  transferDatasetFileRecords, updateImportJob, usedModelIds, type CommitDatasetMeta,
} from './db/datasetsRepo.ts'
import { migrateDatabase } from './db/migrations.ts'
import {
  createProject, getGraph, importBrowserProjects, listProjects, rememberedFolder,
  rememberedFolders, rememberFolder, removeProject, saveGraph, updateProject,
} from './db/projectsRepo.ts'
import { createRecipe, listRecipes, recipeRevisions, removeRecipe, updateRecipe } from './db/recipesRepo.ts'

export { ProjectError, SCHEMA_VERSION }

// Facade over the SQLite database modules in server/src/db/.
export class ProjectRepository {
  private readonly ctx: DbContext

  // With create: false a missing or empty database is an error, never filled with a new one.
  // workspaceId is given to a database that has none yet.
  constructor(file: string, options: { create?: boolean; workspaceId?: string } = {}) {
    const create = options.create ?? true
    const { db, gone } = openSqliteFile(file, create)
    this.ctx = new DbContext(db)
    try {
      migrateDatabase(this.ctx, file, create, options.workspaceId, gone)
    } catch (error) {
      db.close()
      throw error
    }
  }

  close() {
    this.ctx.db.close()
  }

  workspaceId(): string {
    return String(this.ctx.db.prepare('SELECT id FROM workspace').get()?.id)
  }

  // Projects, folder grants & graphs
  list(): Project[] { return listProjects(this.ctx) }
  create(input: unknown) { return createProject(this.ctx, input) }
  update(id: string, changes: unknown) { return updateProject(this.ctx, id, changes) }
  remove(id: string) { return removeProject(this.ctx, id) }
  importProjects(input: unknown) { return importBrowserProjects(this.ctx, input) }
  rememberFolder(identity: Omit<ImageIdentity, 'name'>, root: string) { return rememberFolder(this.ctx, identity, root) }
  rememberedFolder(projectId: string, directoryId: string) { return rememberedFolder(this.ctx, projectId, directoryId) }
  rememberedFolders(projectId: string) { return rememberedFolders(this.ctx, projectId) }
  forgetFolder(projectId: string, directoryId: string) { return this.ctx.forgetFolder(projectId, directoryId) }
  graph(projectId: string): SavedGraph { return getGraph(this.ctx, projectId) }
  saveGraph(projectId: string, input: unknown) { return saveGraph(this.ctx, projectId, input) }

  // Annotations & classes
  imageReviews(identity: Omit<ImageIdentity, 'name'>) { return imageReviews(this.ctx, identity) }
  dataset(projectId: string, folders: Omit<ImageIdentity, 'name' | 'projectId'>[]) { return readDatasetAnnotations(this.ctx, projectId, folders) }
  classNames(projectId: string) { return classNames(this.ctx, projectId) }
  annotationClasses(projectId: string) { return annotationClasses(this.ctx, projectId) }
  labelCounts(projectId: string) { return labelCounts(this.ctx, projectId) }
  reconnect(identity: Omit<ImageIdentity, 'name'>, moved: [id: number, name: string][]) { return reconnectAnnotations(this.ctx, identity, moved) }
  annotations(identity: ImageIdentity, source: ImageSource): ImageAnnotations { return getAnnotations(this.ctx, identity, source) }
  saveAnnotations(identity: ImageIdentity, source: ImageSource, input: unknown) { return saveAnnotations(this.ctx, identity, source, input) }

  // Preprocessing recipes
  recipes(projectId: string): Recipe[] { return listRecipes(this.ctx, projectId) }
  recipeRevisions(projectId: string, id: string) { return recipeRevisions(this.ctx, projectId, id) }
  createRecipe(projectId: string, input: unknown): Recipe { return createRecipe(this.ctx, projectId, input) }
  updateRecipe(projectId: string, id: string, input: unknown): Recipe { return updateRecipe(this.ctx, projectId, id, input) }
  removeRecipe(projectId: string, id: string) { return removeRecipe(this.ctx, projectId, id) }

  // Managed datasets, import jobs, exports & training runs
  datasets(projectId: string): ManagedDataset[] { return listDatasets(this.ctx, projectId) }
  datasetRecord(projectId: string, datasetId: string): ManagedDataset { return datasetRecord(this.ctx, projectId, datasetId) }
  datasetFiles(projectId: string, datasetId: string): ManagedDatasetFile[] { return datasetFiles(this.ctx, projectId, datasetId) }
  commitDataset(
    projectId: string,
    meta: CommitDatasetMeta,
    files: { relPath: string; kind: 'image' | 'other'; size: number; sha256: string }[],
  ): ManagedDataset {
    return commitDataset(this.ctx, projectId, meta, files)
  }
  renameDataset(projectId: string, datasetId: string, name: string): ManagedDataset { return renameDataset(this.ctx, projectId, datasetId, name) }
  renameDatasetFileRecord(projectId: string, datasetId: string, fileId: string, newRelPath: string): ManagedDatasetFile {
    return renameDatasetFileRecord(this.ctx, projectId, datasetId, fileId, newRelPath)
  }
  deleteDatasetFileRecords(projectId: string, datasetId: string, fileIds: string[]) {
    return deleteDatasetFileRecords(this.ctx, projectId, datasetId, fileIds)
  }
  batchRenameDatasetFileRecords(
    projectId: string,
    datasetId: string,
    moves: { fileId: string; oldRelPath: string; newRelPath: string }[],
  ): ManagedDatasetFile[] {
    return batchRenameDatasetFileRecords(this.ctx, projectId, datasetId, moves)
  }
  transferDatasetFileRecords(
    projectId: string,
    sourceDatasetId: string,
    targetDatasetId: string,
    mode: 'move' | 'copy',
    items: { sourceFileId: string; oldRelPath: string; newRelPath: string; kind: 'image' | 'other'; size: number; sha256: string }[],
    includeAnnotations: boolean,
  ) {
    return transferDatasetFileRecords(this.ctx, projectId, sourceDatasetId, targetDatasetId, mode, items, includeAnnotations)
  }
  commitMergedDataset(
    projectId: string,
    meta: CommitDatasetMeta,
    items: { relPath: string; kind: 'image' | 'other'; size: number; sha256: string; sourceDatasetId: string; sourceRelPath: string }[],
  ): ManagedDataset {
    return commitMergedDataset(this.ctx, projectId, meta, items)
  }
  remapLinkedToManaged(
    projectId: string, oldDirectoryId: string, oldDirectoryPath: string, datasetId: string, removeLink: boolean,
  ) {
    return remapLinkedToManaged(this.ctx, projectId, oldDirectoryId, oldDirectoryPath, datasetId, removeLink)
  }
  removeDataset(projectId: string, datasetId: string) { return removeDataset(this.ctx, projectId, datasetId) }
  createImportJob(job: ImportJob): ImportJob { return createImportJob(this.ctx, job) }
  updateImportJob(id: string, patch: Partial<Pick<ImportJob, 'state' | 'phase' | 'done' | 'total' | 'error' | 'finishedAt'>>) {
    return updateImportJob(this.ctx, id, patch)
  }
  importJobs(projectId: string): ImportJob[] { return listImportJobs(this.ctx, projectId) }
  importJob(id: string): ImportJob | undefined { return getImportJob(this.ctx, id) }
  incompleteImportJobs(): ImportJob[] { return incompleteImportJobs(this.ctx) }
  allImportJobIds(): string[] { return allImportJobIds(this.ctx) }
  applyYoloLabels(
    projectId: string,
    datasetId: string,
    classesToSave: ImageAnnotations['classes'],
    entries: { relPath: string; fingerprint: string; width: number; height: number; sourceRevision: string; boxes: ImageAnnotations['boxes'] }[],
    overwriteReviewed: boolean,
  ) {
    return applyYoloLabels(this.ctx, projectId, datasetId, classesToSave, entries, overwriteReviewed)
  }
  exports(projectId: string): SavedExport[] { return listExports(this.ctx, projectId) }
  recordExport(projectId: string, fields: Omit<SavedExport, 'id' | 'createdAt' | 'present'>) { return recordExport(this.ctx, projectId, fields) }
  addFoundExports(projectId: string, directoryId: string, directoryPath: string, found: Omit<SavedExport, 'id' | 'present'>[]) {
    return addFoundExports(this.ctx, projectId, directoryId, directoryPath, found)
  }
  removeExport(projectId: string, id: string) { return removeExport(this.ctx, projectId, id) }
  usedModelIds(): string[] { return usedModelIds(this.ctx) }
  runs(projectId: string): RunRecord[] { return listRuns(this.ctx, projectId) }
  recordRun(projectId: string, record: RunRecord) { return recordRun(this.ctx, projectId, record) }
  removeRun(projectId: string, id: string) { return removeRun(this.ctx, projectId, id) }

  // Project bundles & backup
  exportBundle(projectId: string): ProjectBundle { return exportBundle(this.ctx, projectId) }
  importBundle(input: unknown, action: BundleAction): BundleImportReply { return importBundle(this.ctx, input, action) }
  backupTo(file: string) { this.ctx.db.prepare('VACUUM INTO ?').run(file) }
}
