import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { ImageAnnotations } from '@scope/shared/annotationSchema'
import type { SavedExport } from '@scope/shared/datasetSchema'
import {
  managedDirectoryId, managedDirectoryPath,
  type ImportJob, type ManagedDataset, type ManagedDatasetFile,
} from '@scope/shared/managedDataSchema'
import type { RunRecord } from '@scope/shared/trainingSchema'
import type { Project } from '@scope/shared/types'
import { type DbContext, ProjectError } from './connection.ts'
import { getGraph, listProjects } from './projectsRepo.ts'

export interface CommitDatasetMeta {
  id: string
  name: string
  sourceKind: ManagedDataset['sourceKind']
  sourceRef: string | null
  sourceVersion: string | null
  license: string | null
  sourceUrl: string | null
  fingerprint: string
  fileCount: number
  imageCount: number
  totalBytes: number
  createdAt?: string
  parentDatasetId?: string | null
  recipeId?: string | null
  recipeName?: string | null
  recipeRevision?: number | null
}

// Managed datasets owned by a project (newest first), with live review progress and duplicate detection.
export function listDatasets(ctx: DbContext, projectId: string): ManagedDataset[] {
  const rows = ctx.db.prepare(`SELECT id, project_id, name, source_kind, source_ref, source_version, license, source_url,
    fingerprint, file_count, image_count, total_bytes, status, created_at,
    parent_dataset_id, recipe_id, recipe_name, recipe_revision
    FROM datasets WHERE project_id = ? AND status = 'ready' ORDER BY rowid DESC`).all(projectId)
  const byFingerprint = new Map<string, string[]>()
  for (const row of rows) {
    const fp = String(row.fingerprint)
    const id = String(row.id)
    byFingerprint.set(fp, [...byFingerprint.get(fp) ?? [], id])
  }
  const reviewStats = ctx.db.prepare(`SELECT COUNT(*) AS reviewed, COALESCE(SUM(boxes = '[]'), 0) AS empty,
    COALESCE(SUM(json_array_length(boxes)), 0) AS boxes FROM image_annotations
    WHERE project_id = ? AND directory_id = ? AND directory_path = ?`)
  const labelFiles = ctx.db.prepare(`SELECT COUNT(*) AS n FROM dataset_files
    WHERE dataset_id = ? AND kind = 'other' AND lower(rel_path) LIKE '%.txt'`)
  return rows.map((row) => {
    const id = String(row.id)
    const fp = String(row.fingerprint)
    const stats = reviewStats.get(projectId, managedDirectoryId(id), managedDirectoryPath(id))!
    const labels = labelFiles.get(id)!
    const fileCount = Number(row.file_count)
    const imageCount = Number(row.image_count)
    return {
      id,
      projectId: String(row.project_id),
      name: String(row.name),
      sourceKind: String(row.source_kind) as ManagedDataset['sourceKind'],
      sourceRef: row.source_ref === null ? null : String(row.source_ref),
      sourceVersion: row.source_version === null ? null : String(row.source_version),
      license: row.license === null ? null : String(row.license),
      sourceUrl: row.source_url === null ? null : String(row.source_url),
      fingerprint: fp,
      fileCount,
      imageCount,
      otherFileCount: Math.max(0, fileCount - imageCount),
      totalBytes: Number(row.total_bytes),
      status: 'ready',
      createdAt: String(row.created_at),
      reviewedCount: Number(stats.reviewed),
      emptyCount: Number(stats.empty),
      boxCount: Number(stats.boxes),
      duplicateOfIds: (byFingerprint.get(fp) ?? []).filter((other) => other !== id),
      labelFileCount: Number(labels.n),
      parentDatasetId: row.parent_dataset_id == null ? null : String(row.parent_dataset_id),
      recipeId: row.recipe_id == null ? null : String(row.recipe_id),
      recipeName: row.recipe_name == null ? null : String(row.recipe_name),
      recipeRevision: row.recipe_revision == null ? null : Number(row.recipe_revision),
    }
  })
}

export function datasetRecord(ctx: DbContext, projectId: string, datasetId: string): ManagedDataset {
  const found = listDatasets(ctx, projectId).find((entry) => entry.id === datasetId)
  if (!found) throw new ProjectError(404, 'This dataset does not exist in this project.')
  return found
}

export function datasetFiles(ctx: DbContext, projectId: string, datasetId: string): ManagedDatasetFile[] {
  datasetRecord(ctx, projectId, datasetId)
  const rows = ctx.db.prepare(`SELECT id, dataset_id, project_id, rel_path, kind, size, sha256
    FROM dataset_files WHERE project_id = ? AND dataset_id = ? ORDER BY rel_path`)
    .all(projectId, datasetId)
  const annRows = ctx.db.prepare(`SELECT name, json_array_length(boxes) AS box_count
    FROM image_annotations
    WHERE project_id = ? AND directory_id = ? AND directory_path = ?`)
    .all(projectId, managedDirectoryId(datasetId), managedDirectoryPath(datasetId))
  const annByName = new Map<string, number>()
  for (const ann of annRows) {
    annByName.set(String(ann.name), Number(ann.box_count))
  }
  const shaCounts = new Map<string, number>()
  for (const row of rows) {
    const sha = String(row.sha256)
    shaCounts.set(sha, (shaCounts.get(sha) ?? 0) + 1)
  }
  return rows.map((row) => {
    const relPath = String(row.rel_path)
    const sha256 = String(row.sha256)
    const boxCount = annByName.get(relPath)
    return {
      id: String(row.id),
      datasetId: String(row.dataset_id),
      projectId: String(row.project_id),
      relPath,
      kind: String(row.kind) as 'image' | 'other',
      size: Number(row.size),
      sha256,
      reviewed: boxCount !== undefined,
      boxCount: boxCount ?? 0,
      duplicateGroupSize: shaCounts.get(sha256) ?? 1,
    }
  })
}

function recomputeDatasetStats(ctx: DbContext, projectId: string, datasetId: string) {
  const rows = ctx.db.prepare(
    'SELECT kind, size, sha256 FROM dataset_files WHERE project_id = ? AND dataset_id = ? ORDER BY sha256, rel_path',
  ).all(projectId, datasetId)
  let imageCount = 0
  let totalBytes = 0
  const hash = createHash('sha256')
  for (const row of rows) {
    if (String(row.kind) === 'image') imageCount++
    totalBytes += Number(row.size)
    hash.update(`${String(row.sha256)}:${Number(row.size)}\n`)
  }
  const fingerprint = hash.digest('hex')
  ctx.db.prepare('UPDATE datasets SET file_count = ?, image_count = ?, total_bytes = ?, fingerprint = ? WHERE id = ? AND project_id = ?')
    .run(rows.length, imageCount, totalBytes, fingerprint, datasetId, projectId)
}

export function commitDataset(
  ctx: DbContext,
  projectId: string,
  meta: CommitDatasetMeta,
  files: { relPath: string; kind: 'image' | 'other'; size: number; sha256: string }[],
): ManagedDataset {
  return ctx.transaction(() => {
    if (!ctx.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) {
      throw new ProjectError(404, 'This project no longer exists.')
    }
    // Idempotent on crash recovery between rename and commit.
    if (ctx.db.prepare('SELECT 1 FROM datasets WHERE id = ?').get(meta.id)) {
      return datasetRecord(ctx, projectId, meta.id)
    }
    ctx.db.prepare(`INSERT INTO datasets
      (id, project_id, name, source_kind, source_ref, source_version, license, source_url, fingerprint, file_count, image_count, total_bytes, status, created_at, parent_dataset_id, recipe_id, recipe_name, recipe_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?)`)
      .run(
        meta.id, projectId, meta.name.trim() || 'Dataset', meta.sourceKind,
        meta.sourceRef, meta.sourceVersion, meta.license, meta.sourceUrl,
        meta.fingerprint, meta.fileCount, meta.imageCount, meta.totalBytes,
        meta.createdAt ?? new Date().toISOString(),
        meta.parentDatasetId ?? null, meta.recipeId ?? null, meta.recipeName ?? null, meta.recipeRevision ?? null,
      )
    const insertFile = ctx.db.prepare(`INSERT INTO dataset_files
      (id, dataset_id, project_id, rel_path, kind, size, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    for (const file of files) {
      insertFile.run(randomUUID(), meta.id, projectId, file.relPath, file.kind, file.size, file.sha256)
    }
    return datasetRecord(ctx, projectId, meta.id)
  })
}

export function renameDataset(ctx: DbContext, projectId: string, datasetId: string, name: string): ManagedDataset {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 80) throw new ProjectError(400, 'Give the dataset a name of up to 80 characters.')
  return ctx.transaction(() => {
    const result = ctx.db.prepare('UPDATE datasets SET name = ? WHERE id = ? AND project_id = ?')
      .run(trimmed, datasetId, projectId)
    if (result.changes === 0) throw new ProjectError(404, 'This dataset does not exist in this project.')
    return datasetRecord(ctx, projectId, datasetId)
  })
}

// Renames an indexed file row and moves any saved annotations to the new relative path in one transaction.
export function renameDatasetFileRecord(ctx: DbContext, projectId: string, datasetId: string, fileId: string, newRelPath: string): ManagedDatasetFile {
  return ctx.transaction(() => {
    datasetRecord(ctx, projectId, datasetId)
    const existing = ctx.db.prepare(
      'SELECT id, dataset_id, project_id, rel_path, kind, size, sha256 FROM dataset_files WHERE id = ? AND dataset_id = ? AND project_id = ?',
    ).get(fileId, datasetId, projectId)
    if (!existing) throw new ProjectError(404, 'This file does not exist in the dataset.')
    const oldRelPath = String(existing.rel_path)
    const conflict = ctx.db.prepare(
      'SELECT 1 FROM dataset_files WHERE dataset_id = ? AND lower(rel_path) = lower(?) AND id <> ?',
    ).get(datasetId, newRelPath, fileId)
    if (conflict) throw new ProjectError(409, 'Another file in this dataset already has that name.')
    ctx.db.prepare('UPDATE dataset_files SET rel_path = ? WHERE id = ?').run(newRelPath, fileId)
    ctx.db.prepare(`UPDATE image_annotations SET name = ?
      WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`)
      .run(newRelPath, projectId, managedDirectoryId(datasetId), managedDirectoryPath(datasetId), oldRelPath)
    const updated = datasetFiles(ctx, projectId, datasetId).find((f) => f.id === fileId)
    if (!updated) throw new ProjectError(404, 'This file does not exist in the dataset.')
    return updated
  })
}

export function deleteDatasetFileRecords(
  ctx: DbContext,
  projectId: string,
  datasetId: string,
  fileIds: string[],
): { deleted: number; dataset: ManagedDataset } {
  return ctx.transaction(() => {
    datasetRecord(ctx, projectId, datasetId)
    const dirId = managedDirectoryId(datasetId)
    const dirPath = managedDirectoryPath(datasetId)
    const findFile = ctx.db.prepare(
      'SELECT rel_path FROM dataset_files WHERE id = ? AND dataset_id = ? AND project_id = ?',
    )
    const delFile = ctx.db.prepare(
      'DELETE FROM dataset_files WHERE id = ? AND dataset_id = ? AND project_id = ?',
    )
    const delAnn = ctx.db.prepare(
      'DELETE FROM image_annotations WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?',
    )
    let deleted = 0
    for (const fileId of fileIds) {
      const row = findFile.get(fileId, datasetId, projectId)
      if (!row) continue
      const res = delFile.run(fileId, datasetId, projectId)
      if (res.changes > 0) {
        delAnn.run(projectId, dirId, dirPath, String(row.rel_path))
        deleted++
      }
    }
    recomputeDatasetStats(ctx, projectId, datasetId)
    return { deleted, dataset: datasetRecord(ctx, projectId, datasetId) }
  })
}

export function batchRenameDatasetFileRecords(
  ctx: DbContext,
  projectId: string,
  datasetId: string,
  moves: { fileId: string; oldRelPath: string; newRelPath: string }[],
): ManagedDatasetFile[] {
  return ctx.transaction(() => {
    datasetRecord(ctx, projectId, datasetId)
    const dirId = managedDirectoryId(datasetId)
    const dirPath = managedDirectoryPath(datasetId)
    const updateFile = ctx.db.prepare('UPDATE dataset_files SET rel_path = ? WHERE id = ? AND dataset_id = ? AND project_id = ?')
    const updateAnn = ctx.db.prepare(`UPDATE image_annotations SET name = ?
      WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`)
    // Two-pass rename so swapping/shifting names in the same batch never hits a unique constraint.
    const staged = moves.map((m) => ({ ...m, temp: `__rename_${randomUUID()}__/${m.fileId}` }))
    for (const item of staged) {
      updateFile.run(item.temp, item.fileId, datasetId, projectId)
      updateAnn.run(item.temp, projectId, dirId, dirPath, item.oldRelPath)
    }
    for (const item of staged) {
      updateFile.run(item.newRelPath, item.fileId, datasetId, projectId)
      updateAnn.run(item.newRelPath, projectId, dirId, dirPath, item.temp)
    }
    return datasetFiles(ctx, projectId, datasetId)
  })
}

export function transferDatasetFileRecords(
  ctx: DbContext,
  projectId: string,
  sourceDatasetId: string,
  targetDatasetId: string,
  mode: 'move' | 'copy',
  items: { sourceFileId: string; oldRelPath: string; newRelPath: string; kind: 'image' | 'other'; size: number; sha256: string }[],
  includeAnnotations: boolean,
): { sourceDataset: ManagedDataset; targetDataset: ManagedDataset } {
  return ctx.transaction(() => {
    datasetRecord(ctx, projectId, sourceDatasetId)
    datasetRecord(ctx, projectId, targetDatasetId)
    const srcDirId = managedDirectoryId(sourceDatasetId)
    const srcDirPath = managedDirectoryPath(sourceDatasetId)
    const dstDirId = managedDirectoryId(targetDatasetId)
    const dstDirPath = managedDirectoryPath(targetDatasetId)

    const insertFile = ctx.db.prepare(`INSERT INTO dataset_files
      (id, dataset_id, project_id, rel_path, kind, size, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    const getAnn = ctx.db.prepare(`SELECT fingerprint, width, height, boxes, source_revision
      FROM image_annotations WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`)
    const insertAnn = ctx.db.prepare(`INSERT OR IGNORE INTO image_annotations
      (project_id, directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const delFile = ctx.db.prepare('DELETE FROM dataset_files WHERE id = ? AND dataset_id = ? AND project_id = ?')
    const delAnn = ctx.db.prepare(
      'DELETE FROM image_annotations WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?',
    )

    for (const item of items) {
      insertFile.run(randomUUID(), targetDatasetId, projectId, item.newRelPath, item.kind, item.size, item.sha256)
      if (includeAnnotations) {
        const ann = getAnn.get(projectId, srcDirId, srcDirPath, item.oldRelPath)
        if (ann) {
          insertAnn.run(
            projectId, dstDirId, dstDirPath, item.newRelPath,
            String(ann.fingerprint), Number(ann.width), Number(ann.height),
            String(ann.boxes), ann.source_revision === null ? null : String(ann.source_revision),
          )
        }
      }
      if (mode === 'move') {
        delFile.run(item.sourceFileId, sourceDatasetId, projectId)
        delAnn.run(projectId, srcDirId, srcDirPath, item.oldRelPath)
      }
    }
    recomputeDatasetStats(ctx, projectId, targetDatasetId)
    if (mode === 'move') recomputeDatasetStats(ctx, projectId, sourceDatasetId)
    return {
      sourceDataset: datasetRecord(ctx, projectId, sourceDatasetId),
      targetDataset: datasetRecord(ctx, projectId, targetDatasetId),
    }
  })
}

export function commitMergedDataset(
  ctx: DbContext,
  projectId: string,
  meta: CommitDatasetMeta,
  items: {
    relPath: string
    kind: 'image' | 'other'
    size: number
    sha256: string
    sourceDatasetId: string
    sourceRelPath: string
  }[],
): ManagedDataset {
  return ctx.transaction(() => {
    if (!ctx.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) {
      throw new ProjectError(404, 'This project no longer exists.')
    }
    ctx.db.prepare(`INSERT INTO datasets
      (id, project_id, name, source_kind, source_ref, source_version, license, source_url, fingerprint, file_count, image_count, total_bytes, status, created_at, parent_dataset_id, recipe_id, recipe_name, recipe_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?)`)
      .run(
        meta.id, projectId, meta.name.trim() || 'Dataset', meta.sourceKind,
        meta.sourceRef, meta.sourceVersion, meta.license, meta.sourceUrl,
        meta.fingerprint, meta.fileCount, meta.imageCount, meta.totalBytes,
        meta.createdAt ?? new Date().toISOString(),
        meta.parentDatasetId ?? null, meta.recipeId ?? null, meta.recipeName ?? null, meta.recipeRevision ?? null,
      )
    const insertFile = ctx.db.prepare(`INSERT INTO dataset_files
      (id, dataset_id, project_id, rel_path, kind, size, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    const dstDirId = managedDirectoryId(meta.id)
    const dstDirPath = managedDirectoryPath(meta.id)
    const getAnn = ctx.db.prepare(`SELECT fingerprint, width, height, boxes, source_revision
      FROM image_annotations WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`)
    const insertAnn = ctx.db.prepare(`INSERT OR IGNORE INTO image_annotations
      (project_id, directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const item of items) {
      insertFile.run(randomUUID(), meta.id, projectId, item.relPath, item.kind, item.size, item.sha256)
      const ann = getAnn.get(
        projectId,
        managedDirectoryId(item.sourceDatasetId),
        managedDirectoryPath(item.sourceDatasetId),
        item.sourceRelPath,
      )
      if (ann) {
        insertAnn.run(
          projectId, dstDirId, dstDirPath, item.relPath,
          String(ann.fingerprint), Number(ann.width), Number(ann.height),
          String(ann.boxes), ann.source_revision === null ? null : String(ann.source_revision),
        )
      }
    }
    recomputeDatasetStats(ctx, projectId, meta.id)
    return datasetRecord(ctx, projectId, meta.id)
  })
}

// Remaps saved annotations, default directory and graph node references from a linked folder
// to a newly verified managed dataset copy (Plan 19.2 / 17.3).
export function remapLinkedToManaged(
  ctx: DbContext,
  projectId: string,
  oldDirectoryId: string,
  oldDirectoryPath: string,
  datasetId: string,
  removeLink: boolean,
): { remappedAnnotations: number; remappedGraphNodes: number } {
  return ctx.transaction(() => {
    const row = ctx.db.prepare('SELECT record FROM projects WHERE id = ?').get(projectId)
    if (!row) throw new ProjectError(404, 'This project no longer exists.')
    datasetRecord(ctx, projectId, datasetId)
    const project: Project = JSON.parse(String(row.record))
    const newDirId = managedDirectoryId(datasetId)
    const newDirPath = managedDirectoryPath(datasetId)

    const files = new Set(
      ctx.db.prepare('SELECT rel_path FROM dataset_files WHERE project_id = ? AND dataset_id = ?')
        .all(projectId, datasetId)
        .map((r) => String(r.rel_path)),
    )
    const oldAnnotations = ctx.db.prepare(`SELECT name, fingerprint, width, height, boxes, source_revision
      FROM image_annotations WHERE project_id = ? AND directory_id = ? AND directory_path = ?`)
      .all(projectId, oldDirectoryId, oldDirectoryPath)
    const insertAnn = ctx.db.prepare(`INSERT OR IGNORE INTO image_annotations
      (project_id, directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    let remappedAnnotations = 0
    for (const ann of oldAnnotations) {
      const name = String(ann.name)
      if (!files.has(name)) continue
      const res = insertAnn.run(
        projectId, newDirId, newDirPath, name,
        String(ann.fingerprint), Number(ann.width), Number(ann.height),
        String(ann.boxes), ann.source_revision === null ? null : String(ann.source_revision),
      )
      if (res.changes > 0) remappedAnnotations++
    }

    let remappedGraphNodes = 0
    const savedGraph = getGraph(ctx, projectId)
    if (savedGraph.content) {
      for (const flow of savedGraph.content.flows) {
        for (const node of flow.nodes) {
          if (node.data.kind === 'directory' && node.data.refId === oldDirectoryId) {
            node.data.refId = newDirId
            remappedGraphNodes++
          }
        }
      }
      if (remappedGraphNodes > 0) {
        ctx.db.prepare('INSERT OR REPLACE INTO graphs (project_id, revision, content) VALUES (?, ?, ?)')
          .run(projectId, savedGraph.revision + 1, JSON.stringify(savedGraph.content))
      }
    }

    const nextDirs = removeLink
      ? project.directories.filter((d) => d.id !== oldDirectoryId)
      : project.directories
    const nextDefault = project.defaultImageDirectoryId === oldDirectoryId ? newDirId : project.defaultImageDirectoryId
    if (removeLink || nextDefault !== project.defaultImageDirectoryId) {
      const updated: Project = { ...project, directories: nextDirs, ...(nextDefault ? { defaultImageDirectoryId: nextDefault } : {}) }
      ctx.db.prepare('UPDATE projects SET record = ? WHERE id = ?').run(JSON.stringify(updated), projectId)
      if (removeLink) ctx.forgetFolder(projectId, oldDirectoryId)
    }

    return { remappedAnnotations, remappedGraphNodes }
  })
}

export function removeDataset(ctx: DbContext, projectId: string, datasetId: string) {
  return ctx.transaction(() => {
    const result = ctx.db.prepare('DELETE FROM datasets WHERE id = ? AND project_id = ?').run(datasetId, projectId)
    if (result.changes === 0) throw new ProjectError(404, 'This dataset does not exist in this project.')
    ctx.db.prepare('DELETE FROM image_annotations WHERE project_id = ? AND directory_id = ? AND directory_path = ?')
      .run(projectId, managedDirectoryId(datasetId), managedDirectoryPath(datasetId))
  })
}

function mapImportJob(row: Record<string, unknown>): ImportJob {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    datasetId: String(row.dataset_id),
    kind: String(row.kind) as ImportJob['kind'],
    name: String(row.name),
    sourceRef: String(row.source_ref),
    sourceVersion: row.source_version === null ? null : String(row.source_version),
    state: String(row.state) as ImportJob['state'],
    phase: row.phase === null ? null : String(row.phase),
    done: Number(row.done),
    total: Number(row.total),
    error: row.error === null ? null : String(row.error),
    startedAt: String(row.started_at),
    finishedAt: row.finished_at === null ? null : String(row.finished_at),
  }
}

export function createImportJob(ctx: DbContext, job: ImportJob): ImportJob {
  ctx.db.prepare(`INSERT INTO import_jobs
    (id, project_id, dataset_id, kind, name, source_ref, source_version, state, phase, done, total, error, started_at, finished_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      job.id, job.projectId, job.datasetId, job.kind, job.name, job.sourceRef, job.sourceVersion,
      job.state, job.phase, job.done, job.total, job.error, job.startedAt, job.finishedAt,
    )
  return job
}

export function getImportJob(ctx: DbContext, id: string): ImportJob | undefined {
  const row = ctx.db.prepare('SELECT * FROM import_jobs WHERE id = ?').get(id)
  return row ? mapImportJob(row as Record<string, unknown>) : undefined
}

export function updateImportJob(
  ctx: DbContext,
  id: string,
  patch: Partial<Pick<ImportJob, 'state' | 'phase' | 'done' | 'total' | 'error' | 'finishedAt'>>,
) {
  const current = getImportJob(ctx, id)
  if (!current) return
  const next = { ...current, ...patch }
  ctx.db.prepare(`UPDATE import_jobs SET state = ?, phase = ?, done = ?, total = ?, error = ?, finished_at = ? WHERE id = ?`)
    .run(next.state, next.phase, next.done, next.total, next.error, next.finishedAt, id)
}

export function listImportJobs(ctx: DbContext, projectId: string): ImportJob[] {
  return ctx.db.prepare('SELECT * FROM import_jobs WHERE project_id = ? ORDER BY rowid DESC LIMIT 30')
    .all(projectId)
    .map((row) => mapImportJob(row as Record<string, unknown>))
}

export function incompleteImportJobs(ctx: DbContext): ImportJob[] {
  return ctx.db.prepare("SELECT * FROM import_jobs WHERE state IN ('running', 'cancelling') ORDER BY rowid")
    .all()
    .map((row) => mapImportJob(row as Record<string, unknown>))
}

export function allImportJobIds(ctx: DbContext): string[] {
  return ctx.db.prepare('SELECT id FROM import_jobs').all().map((row) => String(row.id))
}

// Applies validated YOLO detection labels into SQLite after explicit user class mapping (Plan 17.2).
export function applyYoloLabels(
  ctx: DbContext,
  projectId: string,
  datasetId: string,
  classesToSave: ImageAnnotations['classes'],
  entries: {
    relPath: string
    fingerprint: string
    width: number
    height: number
    sourceRevision: string
    boxes: ImageAnnotations['boxes']
  }[],
  overwriteReviewed: boolean,
): { appliedImages: number; skippedReviewed: number; boxesAdded: number } {
  return ctx.transaction(() => {
    datasetRecord(ctx, projectId, datasetId)
    const dirId = managedDirectoryId(datasetId)
    const dirPath = managedDirectoryPath(datasetId)
    const existing = ctx.db.prepare('SELECT revision FROM annotation_classes WHERE project_id = ?').get(projectId)
    const nextRev = Number(existing?.revision ?? 0) + 1
    ctx.db.prepare(`INSERT INTO annotation_classes VALUES (?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET revision = excluded.revision, classes = excluded.classes`)
      .run(projectId, nextRev, JSON.stringify(classesToSave))

    const lookup = ctx.db.prepare(`SELECT 1 FROM image_annotations
      WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`)
    const upsert = ctx.db.prepare(`INSERT INTO image_annotations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, directory_id, directory_path, name) DO UPDATE SET
        fingerprint = excluded.fingerprint, width = excluded.width, height = excluded.height,
        boxes = excluded.boxes, source_revision = excluded.source_revision`)

    let appliedImages = 0
    let skippedReviewed = 0
    let boxesAdded = 0
    for (const entry of entries) {
      if (!overwriteReviewed && lookup.get(projectId, dirId, dirPath, entry.relPath)) {
        skippedReviewed++
        continue
      }
      upsert.run(
        projectId, dirId, dirPath, entry.relPath,
        entry.fingerprint, entry.width, entry.height, JSON.stringify(entry.boxes), entry.sourceRevision,
      )
      appliedImages++
      boxesAdded += entry.boxes.length
    }
    return { appliedImages, skippedReviewed, boxesAdded }
  })
}

// Newest first. The files belong to the user, so each is looked up again.
export function listExports(ctx: DbContext, projectId: string): SavedExport[] {
  return ctx.db.prepare('SELECT record FROM exports WHERE project_id = ? ORDER BY rowid DESC').all(projectId).map((row) => {
    const record: Omit<SavedExport, 'present'> = JSON.parse(String(row.record))
    return { ...record, present: existsSync(join(record.path, 'manifest.json')) }
  })
}

// A version number is used again after its folder was deleted, so the new export takes the old one's place.
export function recordExport(ctx: DbContext, projectId: string, fields: Omit<SavedExport, 'id' | 'createdAt' | 'present'>) {
  const record = { ...fields, id: randomUUID(), createdAt: new Date().toISOString() }
  ctx.db.prepare('INSERT OR REPLACE INTO exports (id, project_id, path, record) VALUES (?, ?, ?, ?)')
    .run(record.id, projectId, record.path, JSON.stringify(record))
}

// Records datasets found on disk. One whose folder was moved keeps its id, which training runs refer to.
export function addFoundExports(
  ctx: DbContext,
  projectId: string,
  directoryId: string,
  directoryPath: string,
  found: Omit<SavedExport, 'id' | 'present'>[],
) {
  const project = listProjects(ctx).find((entry) => entry.id === projectId)
  if (!project?.directories.some((d) => d.id === directoryId && d.path === directoryPath)) {
    throw new ProjectError(403, 'This folder is no longer assigned to the project.')
  }
  const same = (a: Omit<SavedExport, 'id' | 'present'>, b: Omit<SavedExport, 'id' | 'present'>) =>
    Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) < 60 * 60_000 &&
    (a.format ?? 'yolo-detect') === (b.format ?? 'yolo-detect') &&
    (['seed', 'split', 'counts', 'classes', 'recipe', 'cutBoxes', 'droppedBoxes'] as const)
      .every((key) => isDeepStrictEqual(a[key], b[key]))
  return ctx.transaction(() => {
    let added = 0
    for (const entry of found) {
      const records = listExports(ctx, projectId)
      if (records.some((record) => record.path === entry.path && same(record, entry))) continue
      const apart = (record: SavedExport) => Math.abs(Date.parse(record.createdAt) - Date.parse(entry.createdAt))
      const moved = records.filter((record) => !record.present && same(record, entry)).sort((a, b) => apart(a) - apart(b))[0]
      const { present: _, ...record } = moved
        ? { ...moved, name: entry.name, path: entry.path }
        : { ...entry, id: randomUUID(), present: true }
      if (moved) ctx.db.prepare('DELETE FROM exports WHERE path = ? AND id <> ?').run(entry.path, record.id)
      ctx.db.prepare('INSERT OR REPLACE INTO exports (id, project_id, path, record) VALUES (?, ?, ?, ?)')
        .run(record.id, projectId, record.path, JSON.stringify(record))
      added++
    }
    return added
  })
}

export function removeExport(ctx: DbContext, projectId: string, id: string) {
  const result = ctx.db.prepare('DELETE FROM exports WHERE id = ? AND project_id = ?').run(id, projectId)
  if (result.changes === 0) throw new ProjectError(404, 'This export is no longer in the list.')
}

export function listRuns(ctx: DbContext, projectId: string): RunRecord[] {
  return ctx.db.prepare('SELECT record FROM runs WHERE project_id = ? ORDER BY rowid DESC').all(projectId)
    .map((row) => JSON.parse(String(row.record)))
}

export function usedModelIds(ctx: DbContext): string[] {
  return listProjects(ctx).flatMap((project) => [...project.modelIds, ...listRuns(ctx, project.id).map((run) => run.modelId)])
}

export function recordRun(ctx: DbContext, projectId: string, record: RunRecord) {
  ctx.db.prepare('INSERT INTO runs (id, project_id, record) VALUES (?, ?, ?)')
    .run(record.id, projectId, JSON.stringify(record))
}

export function removeRun(ctx: DbContext, projectId: string, id: string) {
  ctx.db.prepare('DELETE FROM runs WHERE id = ? AND project_id = ?').run(id, projectId)
}
