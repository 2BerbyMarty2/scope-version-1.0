import { Link } from 'react-router-dom'
import { models } from '../../data/models'
import { ArrowRightIcon, ModelIcon } from '../ui/icons'

// A slim entry point to the models library, for the projects page.
export function ModelsLink() {
  const downloaded = models.filter((m) => m.status === 'downloaded').length

  return (
    <Link
      to="/models"
      className="group flex items-center gap-3 rounded-lg border border-line bg-panel px-4 py-3 transition-colors hover:border-line-hover hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-soft"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-field text-muted">
        <ModelIcon />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">Browse models</span>
        <span className="block text-xs text-muted">
          {models.length} models · {downloaded} downloaded
        </span>
      </span>
      <ArrowRightIcon className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-fg" />
    </Link>
  )
}
