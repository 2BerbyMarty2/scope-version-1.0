import { useRef, useState } from 'react'
import { MAX_BUNDLE_BYTES, type BundleAction, type BundleImportReply } from '@scope/shared/projectBundleSchema'
import { importPortableArchive } from '../../api/projects'
import { projectRequest, useProjectsStore } from '../../store/projects'
import { btnPrimary, btnSecondary } from '../../styles'
import { Dialog } from '../ui/Dialog'

const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`

// Reads an exported project file, shows what is in it and what it clashes with, then imports it.
export function ImportProjectFile() {
  const load = useProjectsStore((s) => s.load)
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ bundle: unknown; preview: BundleImportReply }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const send = (action: BundleAction, bundle: unknown) =>
    projectRequest<BundleImportReply>('/import-bundle', 'POST', { action, bundle })

  async function attempt(work: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The project file could not be imported.')
    } finally {
      setBusy(false)
    }
  }

  const choose = (file: File) => attempt(async () => {
    setMessage('')
    setPending(undefined)
    if (file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip') {
      const data = await importPortableArchive(file)
      await load()
      setMessage(
        `Restored “${data.projectName}” with ${many(data.datasetsRestored, 'dataset')} and ${many(data.filesRestored, 'verified file')}.` +
        (data.linkedDirectoriesOmitted.length ? ` Omitted external links: ${data.linkedDirectoriesOmitted.join(', ')}.` : ''),
      )
      return
    }
    if (file.size > MAX_BUNDLE_BYTES) throw new Error('Project files are limited to 50 MB.')
    let bundle: unknown
    try {
      bundle = JSON.parse(await file.text())
    } catch {
      throw new Error('That file is not valid JSON.')
    }
    setPending({ bundle, preview: await send('preview', bundle) })
  })

  const confirm = (action: 'import' | 'copy') => attempt(async () => {
    const result = await send(action, pending!.bundle)
    await load()
    setPending(undefined)
    setMessage(result.imported
      ? `Imported “${result.imported.name}”.${result.directories.length ? ' To get the labels back on this computer, assign the local image folder in the project and remove any old folder path that differs.' : ''}`
      : 'Nothing was imported: this project is already here.')
  })

  const preview = pending?.preview
  const duplicate = !!preview?.conflicts.length

  return (
    <>
      <button type="button" className={btnSecondary} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Importing…' : 'Import project / archive'}
      </button>
      <input ref={input} type="file" accept=".json,.zip,application/json,application/zip" className="hidden" aria-label="Project file or portable archive"
        onChange={(e) => {
          const file = e.target.files?.[0]
          // So the same file can be chosen again.
          e.target.value = ''
          if (file) void choose(file)
        }} />
      {message && <p role="status" className="basis-full text-sm text-muted">{message}</p>}
      {error && !preview && <p role="alert" className="basis-full text-sm text-danger-soft">{error}</p>}
      <Dialog open={!!preview} onClose={() => { setPending(undefined); setError('') }} title="Import project file" locked={busy}>
        {preview && (
          <>
            <p className="mt-3 break-words text-sm font-medium">{preview.name}</p>
            <p className="mt-1 text-sm text-muted">
              {many(preview.images, 'labeled image')}, {many(preview.boxes, 'box', 'boxes')}, {many(preview.classes, 'class', 'classes')},{' '}
              {many(preview.recipes, 'recipe')} and {many(preview.flows, 'graph flow')}.
            </p>
            {preview.directories.length > 0 && (
              <>
                <p className="mt-3 text-sm text-muted">Folder paths are kept as written. No folder is opened until you confirm it.</p>
                <ul className="mt-2 max-h-32 space-y-1 overflow-auto break-all text-sm">
                  {preview.directories.map((path, index) => <li key={index}>{path}</li>)}
                </ul>
              </>
            )}
            {(preview.runs > 0 || preview.exports > 0) && (
              <p className="mt-3 text-sm text-muted">
                {many(preview.runs, 'training run')} and {many(preview.exports, 'dataset export')} are listed in the file but not restored, because their files are not in it. You can add existing training datasets again in Export.
              </p>
            )}
            {duplicate && (
              <p className="mt-3 text-sm">
                A project with this {preview.conflicts.map((entry) => entry === 'id' ? 'ID' : 'name').join(' and ')} is already here. It will not be changed.
              </p>
            )}
            {error && <p role="alert" className="mt-3 text-sm text-danger-soft">{error}</p>}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => { setPending(undefined); setError('') }}>
                {duplicate ? 'Skip' : 'Cancel'}
              </button>
              <button type="button" className={btnPrimary} disabled={busy} onClick={() => confirm(duplicate ? 'copy' : 'import')}>
                {duplicate ? 'Import as a copy' : 'Import'}
              </button>
            </div>
          </>
        )}
      </Dialog>
    </>
  )
}
