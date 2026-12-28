import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const VIRTUAL_ID = 'virtual:model-folders'
const RESOLVED_ID = '\0' + VIRTUAL_ID

// Gives the app the list of folders in the repo's models/ directory: one per
// onboarded model. The browser can't read the disk, so this scans it (at build
// time, and again whenever something in models/ changes in dev). It only
// reads folder names, file names and sizes, plus each folder's model.json,
// never the weights themselves.
export function modelFolders(modelsDir: string): Plugin {
  function scan() {
    if (!fs.existsSync(modelsDir)) return []
    return fs
      .readdirSync(modelsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => {
        const dir = path.join(modelsDir, entry.name)
        const files = fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => ({ name: f.name, size: fs.statSync(path.join(dir, f.name)).size }))

        let info: unknown = null
        let error: string | null = null
        const jsonPath = path.join(dir, 'model.json')
        if (fs.existsSync(jsonPath)) {
          try {
            info = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
          } catch (e) {
            error = e instanceof Error ? e.message : String(e)
          }
        }
        return { id: entry.name, files, info, error }
      })
  }

  return {
    name: 'model-folders',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID
    },
    load(id) {
      if (id === RESOLVED_ID) return `export default ${JSON.stringify(scan())}`
    },
    configureServer(server) {
      // models/ is outside client/, so Vite wouldn't watch it on its own.
      server.watcher.add(modelsDir)
      const refresh = (file: string) => {
        const resolved = path.resolve(file)
        if (resolved !== modelsDir && !resolved.startsWith(modelsDir + path.sep)) return
        // Hidden names are work in progress, such as a model being published.
        if (path.relative(modelsDir, resolved).split(path.sep).some((part) => part.startsWith('.'))) return
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID)
        if (mod) server.moduleGraph.invalidateModule(mod)
        server.ws.send({ type: 'full-reload' })
      }
      for (const event of ['add', 'addDir', 'unlink', 'unlinkDir', 'change'] as const) {
        server.watcher.on(event, refresh)
      }
    },
  }
}
