import { useEffect, useId, useRef, useState } from 'react'
import { directoryName } from '@scope/shared/directories'
import { btnSecondary, inputField } from '../../styles'
import type { Project } from '@scope/shared/types'
import { imageUrl, requestProjectImage } from '../annotate/ProjectImageList'
import { count } from './labels'

// Adds datasets exported earlier, or moved since, back to the list of exports.
export function FindExports({ project, onFound }: { project: Project; onFound: () => void }) {
  const id = useId()
  const [chosen, setChosen] = useState('')
  const [stage, setStage] = useState<'choosing' | 'searching'>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  const directory = project.directories.find((entry) => entry.id === chosen)

  async function find() {
    if (!directory) return
    setError('')
    setMessage('')
    setStage('choosing')
    let grant = ''
    try {
      ({ grant } = await requestProjectImage<{ grant: string }>('choose', { path: directory.path }, { method: 'POST' }))
      if (!active.current) return
      setStage('searching')
      const { added, skipped } = await requestProjectImage<{ added: number; skipped: number }>('find-exports', {}, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: project.id, directory: directory.id, grant }),
      })
      // The records are saved even if this has been closed, so the list is told either way.
      if (added) onFound()
      if (!active.current) return
      const where = directoryName(directory.path)
      setMessage([
        added ? `Added ${count(added, 'dataset')} from ${where} to the list.` : `No new datasets found in ${where}.`,
        skipped ? `${count(skipped, 'folder')} with a manifest.json could not be used: damaged, incomplete or from another project.` : '',
      ].join(' ').trim())
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : 'Could not look for datasets.')
    } finally {
      if (grant) void fetch(imageUrl('grant', { grant }), { method: 'DELETE', keepalive: true }).catch(() => {})
      if (active.current) setStage(undefined)
    }
  }

  if (!project.directories.length) return null

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-xs text-muted">
        Add datasets exported earlier or moved. The folder you choose and the folders directly inside it are searched.
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select id={id} value={directory ? chosen : ''} disabled={!!stage} className={`${inputField} w-full max-w-sm truncate`}
          onChange={(e) => { setChosen(e.target.value); setError(''); setMessage('') }}>
          <option value="">Choose a directory…</option>
          {project.directories.map((entry) => <option key={entry.id} value={entry.id}>{directoryName(entry.path)} ({entry.path})</option>)}
        </select>
        <button type="button" className={btnSecondary} disabled={!directory || !!stage} onClick={() => void find()}>Find datasets</button>
      </div>
      <p role="status" className="text-sm text-muted empty:hidden">
        {stage === 'choosing' ? 'Choose the assigned folder in the system picker…' : stage === 'searching' ? 'Looking for datasets…' : message}
      </p>
      {error && <p role="alert" className="break-words text-sm text-danger-soft">{error}</p>}
    </div>
  )
}
