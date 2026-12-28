import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { models } from '../../data/models'
import { readNotice, saveNotice, type Notice } from './modelNoticeStorage'
import { CloseIcon } from '../ui/icons'

// What to show now: an import is only done once its model is listed, and a removal once
// the model's folder is gone.
function current(): Notice | null {
  const notice = readNotice()
  if (notice?.kind === 'importing') {
    const added = models.find((m) => !notice.known.includes(m.id) && m.name === notice.name)
    return added ? { kind: 'imported', id: added.id } : null
  }
  if (notice?.kind === 'removed' && models.find((m) => m.id === notice.id)?.hasFolder) return null
  return notice
}

// Says what the last import or removal did, after the reload it causes.
export function ModelNotice() {
  const [notice, setNotice] = useState(current)
  const navigate = useNavigate()

  useEffect(() => {
    if (notice?.kind !== 'imported' || readNotice()?.kind !== 'importing') return
    saveNotice(notice)
    navigate(`/models/${notice.id}`)
  }, [notice, navigate])

  if (!notice || notice.kind === 'importing') return null
  const text =
    notice.kind === 'removed'
      ? `${notice.name} was moved to the Trash. You can restore its folder from there.`
      : `${models.find((m) => m.id === notice.id)?.name ?? 'The model'} was imported.`

  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border border-accent/40 bg-accent/15 px-4 py-2.5 text-sm">
      <p className="min-w-0 flex-1 break-words">{text}</p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => {
          saveNotice(null)
          setNotice(null)
        }}
        className="rounded p-0.5 text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-soft"
      >
        <CloseIcon width={16} height={16} />
      </button>
    </div>
  )
}
