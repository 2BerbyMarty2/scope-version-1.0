import { describe, expect, it } from 'vitest'
import { deliveryRoot, deliveryTree } from '../src/components/export/deliveryTree'

describe('delivery preview tree', () => {
  it.each(['both', 'images', 'labels'] as const)('matches %s output files', (mode) => {
    const root = deliveryTree([{
      outImagePath: mode === 'labels' ? null : 'images/a.jpg',
      outLabelPath: mode === 'images' ? null : 'labels/a.txt',
    }], mode)
    expect(root.files.map((file) => file.name)).toEqual(
      mode === 'images' ? ['manifest.json'] : ['classes.txt', 'manifest.json'],
    )
    expect(root.folders.has('images')).toBe(mode !== 'labels')
    expect(root.folders.has('labels')).toBe(mode !== 'images')
  })

  it('groups by the exact preview path and preserves conflicts', () => {
    const item = { outImagePath: 'images/Batch 1/file.jpg', outLabelPath: null }
    const root = deliveryTree([item, { ...item, error: 'Duplicate' }], 'images')
    const batch = root.folders.get('images')!.folders.get('Batch 1')!
    expect(batch.files.map((file) => file.name)).toEqual(['file.jpg', 'file.jpg'])
    expect(batch.files[1].error).toBe('Duplicate')
    expect(batch.errorCount).toBe(1)
    expect(root.errorCount).toBe(1)
  })

  it('counts every file beyond the initial visible rows', () => {
    const items = Array.from({ length: 5000 }, (_, i) => ({
      outImagePath: `images/${i}.jpg`, outLabelPath: `labels/${i}.txt`,
    }))
    const root = deliveryTree(items, 'both')
    expect(root.fileCount).toBe(10002)
    expect(root.folders.get('labels')?.files.at(-1)?.name).toBe('4999.txt')
  })
})

it('matches folder publishing and ZIP root names', () => {
  expect(deliveryRoot(' My_Leaves ', false)).toBe('my-leaves-vN')
  expect(deliveryRoot(' My_Leaves ', true)).toBe('my-leaves-v1')
  expect(deliveryRoot('葉', true)).toBe('output-v1')
  expect(deliveryRoot('葉', false)).toBe('dataset-vN')
})
