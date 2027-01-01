import { expect, it } from 'vitest'
import { nextPending } from '../src/components/annotate/reviewQueue'

it('finds the next pending image across pages, skipping reviewed gaps and wrapping once', async () => {
  const images = [0, 2, 9, 12, 15, 24, 80].map((index) => ({ index }))
  for (let after = -1; after <= 81; after++) {
    const result = await nextPending(after, images.length, 2, async (offset) => images.slice(offset, offset + 2))
    expect(result).toEqual(images.find((item) => item.index > after) ?? images[0])
  }
})

it('does not fetch another page for a completed folder', async () => {
  expect(await nextPending(3, 0, 24, async () => { throw new Error('Unexpected request') })).toBeUndefined()
})
