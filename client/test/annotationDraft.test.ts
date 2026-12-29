import { afterEach, describe, expect, test, vi } from 'vitest'
import { readAnnotationDraft, writeAnnotationDraft, type AnnotationDraft } from '../src/components/annotate/annotationDraft'

const draft: AnnotationDraft = {
  revision: 3,
  fingerprint: 'a'.repeat(64),
  classes: [{ id: 'c', name: 'leaf', color: '#199e70' }],
  boxes: [{ id: 'b', classId: 'c', x: 0.1, y: 0.2, width: 0.3, height: 0.4 }],
}

function storage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('annotation drafts', () => {
  test('a written draft is read back, and writing nothing removes it', () => {
    vi.stubGlobal('sessionStorage', storage())
    expect(writeAnnotationDraft('k', draft)).toBe(true)
    expect(readAnnotationDraft('k')).toMatchObject(draft)
    expect(writeAnnotationDraft('k')).toBe(true)
    expect(readAnnotationDraft('k')).toBeUndefined()
  })

  test('a damaged or invalid draft is ignored', () => {
    const fake = storage()
    vi.stubGlobal('sessionStorage', fake)
    fake.setItem('k', '{not json')
    expect(readAnnotationDraft('k')).toBeUndefined()
    fake.setItem('k', JSON.stringify({ ...draft, boxes: [{ ...draft.boxes[0], width: 0 }] }))
    expect(readAnnotationDraft('k')).toBeUndefined()
  })

  test('disabled storage is reported, not thrown', () => {
    const blocked = () => { throw new Error('blocked') }
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    expect(readAnnotationDraft('k')).toBeUndefined()
    expect(writeAnnotationDraft('k', draft)).toBe(false)
  })
})
