import type { Model } from '../../types'

const STATUS = {
  downloaded: 'Downloaded: the weights file is in the folder.',
  downloading: 'Downloading…',
  available: 'Not downloaded yet.',
}

export function Files({ model }: { model: Model }) {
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
    </div>
  )
}
