import { useSyncExternalStore } from 'react'
import { btnSecondary } from '../../styles'
import type { GraphSaver } from './persist'

const pill = 'rounded-full border border-line bg-panel/85 px-3 py-1.5 text-xs text-muted shadow-2xl backdrop-blur-md'
const box = 'flex max-w-72 flex-col items-start gap-2 rounded-lg border border-danger bg-panel p-3 text-xs shadow-2xl'

export function GraphSaveStatus({ saver, onReload }: { saver: GraphSaver; onReload: () => void }) {
  const status = useSyncExternalStore(saver.subscribe, () => saver.status)

  return (
    <>
      <p role="status" className={status === 'pending' || status === 'saving' || status === 'saved' ? pill : 'sr-only'}>
        {status === 'pending' || status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : ''}
      </p>
      {status === 'error' && (
        <div role="alert" className={box}>
          <p className="text-danger-soft">Save failed. {saver.message}</p>
          <button type="button" onClick={() => void saver.flush()} className={btnSecondary}>
            Retry
          </button>
        </div>
      )}
      {status === 'conflict' && (
        <div role="alert" className={box}>
          <p className="text-danger-soft">
            This graph was changed somewhere else, so your edits here are no longer being saved. Reloading replaces
            them with the saved graph.
          </p>
          <button type="button" onClick={onReload} className={btnSecondary}>
            Reload saved graph
          </button>
        </div>
      )}
    </>
  )
}
