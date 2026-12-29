import type { ComponentType, SVGProps } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { Project } from '@scope/shared/types'
import { visibleProjectTabs, type ProjectTabId } from '@scope/shared/workflowSchema'
import {
  AnnotationIcon,
  GraphIcon,
  HistoryIcon,
  LogoMark,
  OutputIcon,
  OverviewIcon,
  SettingsIcon,
  TrainingIcon,
} from '../ui/icons'

const TAB_ICONS: Record<ProjectTabId, ComponentType<SVGProps<SVGSVGElement>>> = {
  overview: OverviewIcon,
  editor: AnnotationIcon,
  output: OutputIcon,
  training: TrainingIcon,
  graph: GraphIcon,
  history: HistoryIcon,
  settings: SettingsIcon,
}

const focus =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft'

// The bar across the top of an opened project: a breadcrumb back to the
// projects on the left and the visible tabs, centered when there is room (xl). Below lg
// the tabs are icons only; their names stay as screen-reader text and tooltips.
export function ProjectHeader({ project }: { project: Project }) {
  const initial = Array.from(project.name.trim())[0]?.toUpperCase() ?? '?'
  const tabs = visibleProjectTabs(project)

  return (
    <header className="sticky top-0 z-20 flex h-14 items-stretch gap-3 border-b border-line bg-panel px-3 sm:gap-5 sm:px-5 xl:grid xl:grid-cols-[1fr_auto_1fr]">
      <div className="flex min-w-0 items-center gap-1.5">
        <Link to="/" aria-label="S.C.O.P.E. home" title="S.C.O.P.E." className={`shrink-0 rounded-md p-1 ${focus}`}>
          <LogoMark />
        </Link>
        <Link
          to="/"
          className={`ml-1.5 hidden shrink-0 rounded-md px-1.5 py-1 text-sm text-muted transition-colors hover:bg-white/5 hover:text-fg md:block ${focus}`}
        >
          Projects
        </Link>
        <span aria-hidden="true" className="hidden text-sm text-faint md:block">
          /
        </span>
        <span
          aria-hidden="true"
          className="ml-1 grid size-5 shrink-0 place-items-center rounded bg-accent/25 text-[11px] font-semibold text-accent-soft"
        >
          {initial}
        </span>
        <h1
          className="sr-only truncate text-sm font-semibold tracking-tight sm:not-sr-only sm:max-w-56"
          title={project.name}
        >
          {project.name}
        </h1>
      </div>

      <nav aria-label="Project sections" className="flex min-w-0 overflow-x-auto">
        {tabs.map(({ id, path, label }) => {
          const Icon = TAB_ICONS[id]
          return (
            <NavLink
              key={id}
              to={path ? `/project/${project.id}/${path}` : `/project/${project.id}`}
              end
              title={label}
              className={({ isActive }) =>
                `group flex shrink-0 items-center border-b-2 pt-0.5 text-sm whitespace-nowrap transition-colors ${focus} ${
                  isActive ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
                }`
              }
            >
              {({ isActive }) => (
                <span className="flex items-center gap-2 rounded-md px-2.5 py-1.5 transition-colors group-hover:bg-white/5">
                  <Icon className={isActive ? 'text-accent-soft' : undefined} />
                  <span className="sr-only lg:not-sr-only">{label}</span>
                </span>
              )}
            </NavLink>
          )
        })}
      </nav>
    </header>
  )
}
