// Filtered pages retain full-folder indices. Find the first page ending after
// the open image, even when that image is absent from the unreviewed list.
export async function nextPending<T extends { index: number }>(
  after: number, count: number, pageSize: number, read: (offset: number) => Promise<T[]>,
): Promise<T | undefined> {
  if (!count) return
  let low = 0
  let high = Math.ceil(count / pageSize) - 1
  let candidate: T | undefined
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const page = await read(middle * pageSize)
    const found = page.find((item) => item.index > after)
    if (!found) low = middle + 1
    else {
      candidate = found
      if (page[0].index <= after) break
      high = middle - 1
    }
  }
  return candidate ?? (await read(0))[0]
}
