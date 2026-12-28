import fs from 'node:fs'
import path from 'node:path'
import { isOwnPage, sendJson, type Routes } from './http.ts'
import type { ModelFolder } from '@scope/shared/systemInfo'

// GET /api/model-folders: the folders in models/, one per onboarded model. The browser can't read the disk,
// so the app asks when it loads. Only folder names, file names and sizes are read, plus each folder's
// model.json, never the weights themselves.
export function scanModelFolders(modelsDir: string): ModelFolder[] {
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

export function modelFolderRoutes(modelsDir: string): Routes {
  return {
    handler(req, res, next) {
      if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/api/model-folders') return next()
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Only GET is allowed.' })
      if (!isOwnPage(req)) return sendJson(res, 403, { error: 'Only this computer’s own page may ask.' })
      try {
        sendJson(res, 200, scanModelFolders(modelsDir))
      } catch (error) {
        console.error('The models folder could not be read', error)
        sendJson(res, 500, { error: 'The models folder could not be read.' })
      }
    },
    close() {},
  }
}
