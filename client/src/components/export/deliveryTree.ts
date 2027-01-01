import type { DeliveryContent, DeliveryPreviewEntry } from '@scope/shared/deliverySchema'

export interface DeliveryBranch {
  folders: Map<string, DeliveryBranch>
  files: { name: string; error?: string }[]
  fileCount: number
  errorCount: number
}

function branch(): DeliveryBranch {
  return { folders: new Map(), files: [], fileCount: 0, errorCount: 0 }
}

// Keep duplicate filenames as separate entries so collisions stay visible.
export function deliveryTree(
  items: readonly Pick<DeliveryPreviewEntry, 'outImagePath' | 'outLabelPath' | 'error'>[],
  content: DeliveryContent,
): DeliveryBranch {
  const root = branch()
  function add(path: string, error?: string) {
    const parts = path.split('/')
    const name = parts.pop()!
    let current = root
    current.fileCount++
    if (error) current.errorCount++
    for (const part of parts) {
      let child = current.folders.get(part)
      if (!child) {
        child = branch()
        current.folders.set(part, child)
      }
      current = child
      current.fileCount++
      if (error) current.errorCount++
    }
    current.files.push({ name, error })
  }
  for (const item of items) {
    if (item.outImagePath) add(item.outImagePath, item.error)
    if (item.outLabelPath) add(item.outLabelPath, item.error)
  }
  if (content !== 'images') add('classes.txt')
  add('manifest.json')
  return root
}

// Mirrors dataset._publish and delivery._slug_folder. ZIP archives always start at v1.
export function deliveryRoot(name: string, zip: boolean) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
  return zip ? `${slug || 'output'}-v1` : `${slug || 'dataset'}-vN`
}
