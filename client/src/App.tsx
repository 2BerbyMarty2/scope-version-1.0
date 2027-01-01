import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { APP_VERSION } from '@scope/shared/appInfo'
import { LogoMark, SettingsIcon } from './components/ui/icons'
import { useProjectsStore } from './store/projects'
import { useWorkspaceStore } from './store/workspace'
import { WorkspacePage } from './pages/WorkspacePage'
import { useSettings } from './store/settings'
import { ProjectsPage } from './pages/ProjectsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ProjectPage } from './pages/ProjectPage'
import { OverviewTab } from './pages/project/OverviewTab'
import { VisibleTabGuard } from './pages/project/VisibleTabGuard'

// Lazy-loaded pages and project tabs (Plan 19.1) so heavy features like Graph (@xyflow/react),
// Data/Kaggle, Output, Device diagnostics and Editor don't bloat the initial entry bundle.
const ModelsPage = lazy(() => import('./pages/ModelsPage').then((m) => ({ default: m.ModelsPage })))
const ModelPage = lazy(() => import('./pages/ModelPage').then((m) => ({ default: m.ModelPage })))
const DevicePage = lazy(() => import('./pages/DevicePage').then((m) => ({ default: m.DevicePage })))
const GuidePage = lazy(() => import('./pages/GuidePage').then((m) => ({ default: m.GuidePage })))
const VersionPage = lazy(() => import('./pages/VersionPage').then((m) => ({ default: m.VersionPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const KagglePage = lazy(() => import('./pages/project/KagglePage').then((m) => ({ default: m.KagglePage })))
const DatasetOrganizerPage = lazy(() => import('./pages/project/DatasetOrganizerPage').then((m) => ({ default: m.DatasetOrganizerPage })))
const AnnotationTab = lazy(() => import('./pages/project/AnnotationTab').then((m) => ({ default: m.AnnotationTab })))
const OutputTab = lazy(() => import('./pages/project/OutputTab').then((m) => ({ default: m.OutputTab })))
const TrainingTab = lazy(() => import('./pages/project/TrainingTab').then((m) => ({ default: m.TrainingTab })))
const GraphTab = lazy(() => import('./pages/project/GraphTab').then((m) => ({ default: m.GraphTab })))
const HistoryTab = lazy(() => import('./pages/project/HistoryTab').then((m) => ({ default: m.HistoryTab })))
const SettingsTab = lazy(() => import('./pages/project/SettingsTab').then((m) => ({ default: m.SettingsTab })))

const routeFallback = <p className="p-6 text-sm text-muted">Loading…</p>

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
            <NavLink to="/version" className={navLink}>
              Version
            </NavLink>
            <NavLink to="/settings" className={navLink}>
              <SettingsIcon className="sm:hidden" />
              <span className="sr-only sm:not-sr-only">Settings</span>
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-faint xl:block">Smart Custom Object Project Environment</span>
            <Link
              to="/version"
              title="View version & features"
              className="rounded-full border border-line bg-field px-2 py-0.5 font-mono text-[11px] text-muted transition-colors hover:border-line-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-soft"
            >
              v{APP_VERSION}
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-10">
        <Suspense fallback={routeFallback}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}

function OverviewRedirect({ section }: { section: 'project-data' }) {
  const { search } = useLocation()
  return <Navigate to={`..${search}#${section}`} replace />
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
    <Suspense fallback={routeFallback}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<ProjectsPage />} />
          <Route path="models" element={<ModelsPage />} />
          <Route path="models/:modelId" element={<ModelPage />} />
          <Route path="device" element={<DevicePage />} />
          <Route path="guide/:topic?" element={<GuidePage />} />
          <Route path="version" element={<VersionPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        {/* An opened project brings its own top bar instead of the main header. */}
        <Route path="project/:projectId" element={<ProjectPage />}>
          <Route index element={<OverviewTab />} />
          <Route path="kaggle" element={<KagglePage />} />
          <Route path="data" element={<OverviewRedirect section="project-data" />} />
          <Route path="data/:datasetId" element={<DatasetOrganizerPage />} />
          <Route path="annotation" element={<VisibleTabGuard tab="editor"><AnnotationTab /></VisibleTabGuard>} />
          <Route path="output" element={<VisibleTabGuard tab="output"><OutputTab /></VisibleTabGuard>} />
          <Route path="training" element={<VisibleTabGuard tab="training"><TrainingTab /></VisibleTabGuard>} />
          <Route path="graph" element={<VisibleTabGuard tab="graph"><GraphTab /></VisibleTabGuard>} />
          <Route path="history" element={<VisibleTabGuard tab="history"><HistoryTab /></VisibleTabGuard>} />
          <Route path="settings" element={<SettingsTab />} />
        </Route>
      </Routes>
    </Suspense>
    </>
  )
}
