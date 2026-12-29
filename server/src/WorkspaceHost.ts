import { statSync } from 'node:fs'
import type { WorkspaceStatus } from '@scope/shared/workspaceSchema'
import type { Config } from './config.ts'
import type { Routes } from './routes/http.ts'
import { defaultFree, openWorkspace, type Opened } from './Workspace.ts'

// Holds the workspace in use, and the routes that need its database while it is there.
export function workspaceHost(initial: Config, storageRoutes: (config: Config) => Routes[]) {
  let config = initial
  let opened: Opened | undefined
  let routes: Routes[] | undefined
  let identity = ''
  let switching = false

  const identify = () => {
    const stat = statSync(config.database, { throwIfNoEntry: false })
    return stat ? `${stat.dev}:${stat.ino}` : ''
  }

  function open() {
    opened = openWorkspace(config)
    if (opened.state === 'ready') {
      routes = storageRoutes(config)
      identity = identify()
    }
  }

  async function closeRoutes() {
    const closing = routes
    routes = undefined
    identity = ''
    await Promise.all(closing?.map((route) => route.close()) ?? [])
  }

  // Whether the database is still the one that was opened. An open handle would go on writing to a
  // deleted or replaced file.
  function check() {
    if (switching) return
    if (!opened) return open()
    if (opened.state !== 'ready' || identify() === identity) return
    void closeRoutes().catch((error) => console.error('Storage did not close cleanly', error))
    opened = undefined
    open()
    return 'changed' as const
  }

  function status(): WorkspaceStatus {
    check()
    const current = opened ?? { state: 'missing' as const, message: 'The workspace is being changed.' }
    if (current.state === 'ready') return { state: 'ready', path: config.workspaceRoot }
    return {
      state: current.state, message: current.message, path: config.workspaceRoot,
      fromEnvironment: config.workspaceFrom === 'environment', defaultFree: defaultFree(config.root),
    }
  }

  return {
    config: () => config,
    status,
    // The routes to use now, or why there are none.
    storage(): { routes: Routes[] } | { message: string } {
      const changed = check()
      if (!changed && routes) return { routes }
      return { message: opened && opened.state !== 'ready' ? opened.message : 'The workspace changed. Try again.' }
    },
    retry() {
      if (opened && opened.state !== 'ready') opened = undefined
      return status()
    },
    async replace(next: () => Config) {
      switching = true
      try {
        await closeRoutes()
        config = next()
        opened = undefined
      } finally {
        switching = false
      }
      return status()
    },
    close: closeRoutes,
  }
}

export type WorkspaceHost = ReturnType<typeof workspaceHost>
