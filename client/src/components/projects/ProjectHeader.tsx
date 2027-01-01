import type { ComponentType, SVGProps } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { Project } from '@scope/shared/types'
import { visibleProjectTabs, type ProjectTabId } from '@scope/shared/workflowSchema'
import {
  AnnotationIcon,
  ChevronDownIcon,
  DatabaseIcon,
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
  data: DatabaseIcon,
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
  const tabs = visibleProjectTabs(project)

  return (
    <header className="sticky top-0 z-20 flex h-14 items-stretch gap-3 border-b border-line bg-panel px-3 sm:gap-5 sm:px-5 xl:grid xl:grid-cols-[1fr_auto_1fr]">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          to="/"
          aria-label="S.C.O.P.E. home"
          title="Back to Projects"
          className={`flex shrink-0 items-center gap-2 rounded-md p-1.5 transition-colors hover:bg-white/5 ${focus}`}
        >
          <LogoMark />
        </Link>
        <span aria-hidden="true" className="hidden h-4 w-px shrink-0 bg-line md:block" />
        <Link
          to="/"
          className={`hidden shrink-0 rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-white/5 hover:text-fg md:block ${focus}`}
        >
          Projects
        </Link>
        <ChevronDownIcon
          width={14}
          height={14}
          className="hidden shrink-0 -rotate-90 text-faint md:block"
        />
        <h1
          className="sr-only truncate text-sm font-medium tracking-tight text-fg sm:not-sr-only sm:max-w-56"
          title={project.name}
        >
          {project.name}
        </h1>
      </div>

      {/* Keep absolutely positioned screen-reader labels inside the scrolling tab bar. */}
      <nav aria-label="Project sections" className="relative flex min-w-0 overflow-x-auto">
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
