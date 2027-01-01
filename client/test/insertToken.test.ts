import { describe, expect, it } from 'vitest'
import { insertToken } from '../src/components/export/insertToken'

describe('filename token insertion', () => {
  it('preserves both sides of the caret', () => {
    expect(insertToken('📷_abc', '{index:04}', 3, 3)).toEqual({ pattern: '📷_{index:04}abc', caret: 13 })
  })
  it('replaces the selection and positions the caret after the token', () => {
    expect(insertToken('a_{stem}_b', '{folder}', 2, 8)).toEqual({ pattern: 'a_{folder}_b', caret: 10 })
  })
  it('rejects overflow without clipping the token or the suffix', () => {
    expect(insertToken('a'.repeat(115), '{stem}', 0, 0)).toBeUndefined()
    expect(insertToken('a'.repeat(115), '{stem}', 0, 1)?.pattern).toHaveLength(120)
  })
})
