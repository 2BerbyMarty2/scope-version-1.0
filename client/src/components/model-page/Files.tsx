import { ownInfoIds } from '../../data/models'
import { useDownloadsStore } from '../../store/downloads'
import type { Model } from '../../types'
import { RemoveModel } from './RemoveModel'
import { RenameModel } from './RenameModel'

const STATUS = {
  downloaded: 'Downloaded: the weights file is in the folder.',
  downloading: 'Downloading…',
  available: 'Not downloaded yet.',
}

export function Files({ model }: { model: Model }) {
  const removed = useDownloadsStore((s) => s.removed[model.id])
  if (removed) {
    return (
      <p role="status" className="text-sm text-muted">
        Moved to the Trash.{' '}
        {import.meta.env.DEV ? 'Reload the page if this doesn’t update.' : 'Rebuild and restart S.C.O.P.E. to update the list.'}
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      {model.hasFolder ? (
        <p className="text-muted">
          This model has its own folder:{' '}
          <code className="rounded bg-field px-1.5 py-0.5 text-xs text-fg">models/{model.id}/</code>
        </p>
      ) : (
        <p className="text-muted">
          No folder yet. A model gets its own folder, <code className="rounded bg-field px-1.5 py-0.5 text-xs text-fg">models/{model.id}/</code>, when it is added to this machine.
        </p>
      )}
      <p className={model.status === 'downloaded' ? 'text-accent-soft' : 'text-muted'}>{STATUS[model.status]}</p>
      {model.hasFolder && (
        <div className="flex flex-wrap items-start gap-2">
          {model.kind === 'trained' && ownInfoIds.has(model.id) && <RenameModel model={model} />}
          <RemoveModel model={model} />
        </div>
      )}
    </div>
  )
}
