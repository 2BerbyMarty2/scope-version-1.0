import { useEffect, useLayoutEffect, useRef } from 'react'
import { Link, NavLink, Outlet, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { LogoMark, SettingsIcon } from './components/ui/icons'
import { useProjectsStore } from './store/projects'
import { useWorkspaceStore } from './store/workspace'
import { WorkspacePage } from './pages/WorkspacePage'
import { useSettings } from './store/settings'
import { SettingsPage } from './pages/SettingsPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { ModelsPage } from './pages/ModelsPage'
import { ModelPage } from './pages/ModelPage'
import { DevicePage } from './pages/DevicePage'
import { GuidePage } from './pages/GuidePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ProjectPage } from './pages/ProjectPage'
import { OverviewTab } from './pages/project/OverviewTab'
import { AnnotationTab } from './pages/project/AnnotationTab'
import { OutputTab } from './pages/project/OutputTab'
import { TrainingTab } from './pages/project/TrainingTab'
import { GraphTab } from './pages/project/GraphTab'
import { HistoryTab } from './pages/project/HistoryTab'
import { SettingsTab } from './pages/project/SettingsTab'
import { VisibleTabGuard } from './pages/project/VisibleTabGuard'

const navLink = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-1.5 sm:px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft ${
    isActive ? 'bg-white/10 text-fg' : 'text-muted hover:bg-white/5 hover:text-fg'
  }`

function Layout() {
  // A new page opens at the top. Going back or forward keeps the browser's own scroll position, and
  // a link that only changes the address's query (such as choosing a model on the Device page) stays put.
  const { pathname } = useLocation()
  const navigationType = useNavigationType()
  const shownPath = useRef(pathname)
  useEffect(() => {
    if (shownPath.current === pathname) return
    shownPath.current = pathname
    if (navigationType !== 'POP') window.scrollTo(0, 0)
  }, [pathname, navigationType])

  return (
    <div className="min-h-screen">
      {/* Stays at the top while the page scrolls. Every page uses the same container width, so the header and content don't shift when you switch between Projects and Models. */}
      <header className="sticky top-0 z-20 border-b border-line bg-panel">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-2 py-2.5 sm:gap-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 text-sm font-semibold tracking-tight">
            <LogoMark />
            <span className="sr-only sm:not-sr-only">S.C.O.P.E.</span>
          </Link>
          <nav aria-label="Main" className="flex items-center sm:gap-1">
            <NavLink to="/" end className={navLink}>
              Projects
            </NavLink>
            <NavLink to="/models" className={navLink}>
              Models
            </NavLink>
            <NavLink to="/device" className={navLink}>
              Device
            </NavLink>
            <NavLink to="/guide" className={navLink}>
              Guide
            </NavLink>
            <NavLink to="/settings" className={navLink}>
              <SettingsIcon className="sm:hidden" />
              <span className="sr-only sm:not-sr-only">Settings</span>
            </NavLink>
          </nav>
          <span className="ml-auto hidden text-sm text-faint xl:block">Smart Custom Object Project Environment</span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Outlet />
      </main>
    </div>
  )
}

export function App() {
  const loadProjects = useProjectsStore((s) => s.load)
  const projectsError = useProjectsStore((s) => s.error)
  const workspace = useWorkspaceStore((s) => s.status)
  const checkWorkspace = useWorkspaceStore((s) => s.check)
  useEffect(() => {
    const refresh = () => {
      void checkWorkspace()
      void loadProjects()
    }
    refresh()
    // An agent app can change projects while this page is in the background.
    const shown = () => { if (!document.hidden) refresh() }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', shown)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', shown)
    }
  }, [loadProjects, checkWorkspace])
  const accent = useSettings((s) => s.accent)
  const reduceMotion = useSettings((s) => s.reduceMotion)
  useLayoutEffect(() => {
    document.documentElement.dataset.accent = accent
    document.documentElement.classList.toggle('reduce-motion', reduceMotion)
  }, [accent, reduceMotion])

  if (workspace && workspace.state !== 'ready') return <WorkspacePage status={workspace} />

  return (
    <>
    {projectsError && <div role="alert" className="border-b border-danger bg-panel px-4 py-2 text-center text-sm text-danger-soft">
      {projectsError} <button type="button" onClick={() => void loadProjects()} className="ml-2 underline">Reload projects</button>
    </div>}
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<ProjectsPage />} />
        <Route path="models" element={<ModelsPage />} />
        <Route path="models/:modelId" element={<ModelPage />} />
        <Route path="device" element={<DevicePage />} />
        <Route path="guide/:topic?" element={<GuidePage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      {/* An opened project brings its own top bar instead of the main header. */}
      <Route path="project/:projectId" element={<ProjectPage />}>
        <Route index element={<OverviewTab />} />
        <Route path="annotation" element={<VisibleTabGuard tab="editor"><AnnotationTab /></VisibleTabGuard>} />
        <Route path="output" element={<VisibleTabGuard tab="output"><OutputTab /></VisibleTabGuard>} />
        <Route path="training" element={<VisibleTabGuard tab="training"><TrainingTab /></VisibleTabGuard>} />
        <Route path="graph" element={<VisibleTabGuard tab="graph"><GraphTab /></VisibleTabGuard>} />
        <Route path="history" element={<VisibleTabGuard tab="history"><HistoryTab /></VisibleTabGuard>} />
        <Route path="settings" element={<SettingsTab />} />
      </Route>
    </Routes>
    </>
  )
}
