import { Link, NavLink } from 'react-router-dom'
import type { Project } from '@scope/shared/types'
import {
  AnnotationIcon,
  ArrowLeftIcon,
  CollapseIcon,
  ExpandIcon,
  GraphIcon,
  HistoryIcon,
  LogoMark,
  OverviewIcon,
  SettingsIcon,
  TrainingIcon,
} from '../ui/icons'

const tabs = [
  { path: '', label: 'Overview', Icon: OverviewIcon },
  { path: 'annotation', label: 'Annotation & Preprocessing', Icon: AnnotationIcon },
  { path: 'training', label: 'Training', Icon: TrainingIcon },
  { path: 'graph', label: 'Graph', Icon: GraphIcon },
  { path: 'history', label: 'History', Icon: HistoryIcon },
  { path: 'settings', label: 'Settings', Icon: SettingsIcon },
]

const navItem =
  'items-center gap-2.5 overflow-hidden whitespace-nowrap rounded-md text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft'

interface ProjectSidebarProps {
  project: Project
  collapsed: boolean
  onToggle: () => void
}

// Collapsing only applies from the md breakpoint up. Below it the sidebar is a
// top bar (tabs in a scrolling row) and has no toggle.
//
// The collapse animation only ever changes two things: the sidebar's width, and
// the opacity of the text labels. Everything else is identical in both states —
// icons keep the same padding so they never move, every row keeps its height so
// nothing shifts vertically, and the labels stay in the DOM (so links keep their
// accessible names) and are clipped by each row and the sidebar edge as it
// narrows. Icons sit 7px from the row edge, which centers them in the 32px-wide
// rail (49px wide, minus its border and 8px padding on each side).
export function ProjectSidebar({ project, collapsed, onToggle }: ProjectSidebarProps) {
  // On collapse, labels fade out fast, before the width finishes closing. On
  // expand, they wait briefly so they fade in as the space opens up.
  const label = `transition-opacity motion-reduce:transition-none ${
    collapsed ? 'md:opacity-0 md:duration-100' : 'md:delay-75 md:duration-150'
  }`
  const initial = Array.from(project.name.trim())[0]?.toUpperCase() ?? '?'

  return (
    <aside
      className={`flex flex-col gap-4 border-b border-line bg-panel p-3 md:sticky md:top-0 md:h-screen md:shrink-0 md:overflow-x-hidden md:overflow-y-auto md:border-r md:border-b-0 md:px-2 md:py-3 md:transition-[width] md:duration-[250ms] md:ease-[cubic-bezier(0.32,0.72,0,1)] md:motion-reduce:transition-none ${
        collapsed ? 'md:w-[49px]' : 'md:w-64'
      }`}
    >
      <div className="flex items-center justify-between gap-3 md:flex-col md:items-stretch">
        <Link
          to="/"
          title={collapsed ? 'S.C.O.P.E.' : undefined}
          className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap px-1 text-sm font-semibold tracking-tight md:px-[5px] md:py-1"
        >
          <LogoMark />
          <span className={label}>S.C.O.P.E.</span>
        </Link>

        <Link
          to="/"
          title={collapsed ? 'Back to projects' : undefined}
          className={`flex ${navItem} border border-line bg-field px-2.5 py-[5px] text-fg hover:bg-line md:px-1.5`}
        >
          <ArrowLeftIcon />
          <span className={label}>Back to projects</span>
        </Link>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex h-8 items-center gap-2.5 overflow-hidden px-1 md:px-[7px]">
          <span
            aria-hidden="true"
            className="grid size-[18px] shrink-0 place-items-center rounded bg-accent/25 text-[11px] font-semibold text-accent-soft"
          >
            {initial}
          </span>
          <h1
            className={`truncate text-[15px] font-semibold tracking-tight ${label}`}
            title={project.name}
          >
            {project.name}
          </h1>
        </div>

        <nav aria-label="Project sections" className="flex gap-0.5 overflow-x-auto md:flex-col md:overflow-visible">
          {tabs.map(({ path, label: text, Icon }) => (
            <NavLink
              key={text}
              to={path ? `/project/${project.id}/${path}` : `/project/${project.id}`}
              end
              title={collapsed ? text : undefined}
              className={({ isActive }) =>
                `flex shrink-0 ${navItem} px-3 py-1.5 md:px-[7px] ${
                  isActive ? 'bg-white/10 text-fg' : 'text-muted hover:bg-white/5 hover:text-fg'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={isActive ? 'text-accent-soft' : undefined} />
                  <span className={label}>{text}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : undefined}
        className={`${navItem} mt-auto hidden px-3 py-1.5 text-muted hover:bg-white/5 hover:text-fg md:flex md:px-[7px]`}
      >
        {collapsed ? <ExpandIcon /> : <CollapseIcon />}
        <span className={label}>Collapse</span>
      </button>
    </aside>
  )
}
