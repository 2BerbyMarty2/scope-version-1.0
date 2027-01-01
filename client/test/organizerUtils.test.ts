import { describe, expect, it } from 'vitest'
import type { ManagedDatasetFile } from '@scope/shared/managedDataSchema'
import {
  extractSubfolders,
  filterDatasetFiles,
  previewBatchRename,
  selectExtraDuplicates,
  sortDatasetFiles,
} from '../src/components/data/organizerUtils'

function makeFile(overrides: Partial<ManagedDatasetFile> & { id: string; relPath: string }): ManagedDatasetFile {
  return {
    datasetId: 'ds-1',
    projectId: 'p-1',
    kind: 'image',
    size: 1000,
    sha256: `sha-${overrides.id}`,
    reviewed: false,
    boxCount: 0,
    duplicateGroupSize: 1,
    ...overrides,
  }
}

describe('organizerUtils', () => {
  const sample: ManagedDatasetFile[] = [
    makeFile({ id: '1', relPath: 'leaf_a.png', reviewed: true, boxCount: 3, size: 5000, sha256: 'dup-1', duplicateGroupSize: 2 }),
    makeFile({ id: '2', relPath: 'sub/leaf_b.png', reviewed: false, boxCount: 0, size: 2000, sha256: 'dup-1', duplicateGroupSize: 2 }),
    makeFile({ id: '3', relPath: 'sub/leaf_c.png', reviewed: true, boxCount: 0, size: 9000 }),
    makeFile({ id: '4', relPath: 'notes.txt', kind: 'other', size: 120 }),
  ]

  it('extracts sorted unique subfolders', () => {
    expect(extractSubfolders(sample)).toEqual(['sub'])
  })

  it('filters by status, subfolder and search query', () => {
    expect(filterDatasetFiles(sample, { query: '', status: 'reviewed', subfolder: '' }).map((f) => f.id)).toEqual(['1', '3'])
    expect(filterDatasetFiles(sample, { query: '', status: 'unreviewed', subfolder: '' }).map((f) => f.id)).toEqual(['2'])
    expect(filterDatasetFiles(sample, { query: '', status: 'empty', subfolder: '' }).map((f) => f.id)).toEqual(['2', '3'])
    expect(filterDatasetFiles(sample, { query: '', status: 'duplicates', subfolder: '' }).map((f) => f.id)).toEqual(['1', '2'])
    expect(filterDatasetFiles(sample, { query: '', status: 'other', subfolder: '' }).map((f) => f.id)).toEqual(['4'])
    expect(filterDatasetFiles(sample, { query: '', status: 'all', subfolder: '__root__' }).map((f) => f.id)).toEqual(['1', '4'])
    expect(filterDatasetFiles(sample, { query: 'leaf_c', status: 'all', subfolder: 'sub' }).map((f) => f.id)).toEqual(['3'])
  })

  it('sorts by name, boxes and size', () => {
    expect(sortDatasetFiles(sample, 'boxes').map((f) => f.id)[0]).toBe('1')
    expect(sortDatasetFiles(sample, 'size').map((f) => f.id)[0]).toBe('3')
  })

  it('keeps the reviewed copy when selecting extra duplicates', () => {
    expect(selectExtraDuplicates(sample)).toEqual(['2'])
  })

  it('previews subfolder moves and sequential renames', () => {
    expect(previewBatchRename(sample.slice(0, 2), { mode: 'subfolder', subfolder: 'hard-cases' })).toEqual([
      { id: '1', before: 'leaf_a.png', after: 'hard-cases/leaf_a.png' },
      { id: '2', before: 'sub/leaf_b.png', after: 'hard-cases/leaf_b.png' },
    ])
    expect(previewBatchRename(sample.slice(0, 2), { mode: 'prefix_seq', prefix: 'crop_', startAt: 1, padWidth: 3 })).toEqual([
      { id: '1', before: 'leaf_a.png', after: 'crop_001.png' },
      { id: '2', before: 'sub/leaf_b.png', after: 'sub/crop_002.png' },
    ])
  })
})
