import { Link } from 'react-router-dom'
import { btnSecondary } from '../styles'
import { usePageTitle } from '../hooks/usePageTitle'
import { ArrowLeftIcon } from '../components/ui/icons'

interface NotFoundPageProps {
  title?: string
  message?: string
  backTo?: string
  backLabel?: string
}

export function NotFoundPage({
  title = 'Page not found',
  message = "That address doesn't lead anywhere.",
  backTo = '/',
  backLabel = 'Back to projects',
}: NotFoundPageProps) {
  usePageTitle(`${title} · S.C.O.P.E.`)

  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line px-6 py-16 text-center">
      <h1 className="text-base font-semibold">{title}</h1>
      <p className="text-sm text-muted">{message}</p>
      <Link to={backTo} className={`${btnSecondary} mt-2`}>
        <ArrowLeftIcon />
        {backLabel}
      </Link>
    </div>
  )
}
