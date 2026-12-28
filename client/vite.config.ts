import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { loadConfig } from '../server/src/config.ts'

const repoPath = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))
// The same root, database and port as the server, which answers /api (see server/src/config.ts).
const { database, modelsDir, port } = loadConfig()

const watchData = (): Plugin => ({
  name: 'watch-data',
  configureServer(server) {
    // model-info/ (the catalog) and models/ are outside client/, so Vite wouldn't watch them on its own.
    server.watcher.add([repoPath('../model-info'), modelsDir])
    // The app asks the server for the model folders when it loads, so a change there only needs a reload.
    const reload = (file: string) => {
      const resolved = path.resolve(file)
      if (resolved !== modelsDir && !resolved.startsWith(modelsDir + path.sep)) return
      // Hidden names are work in progress, such as a model being published.
      if (path.relative(modelsDir, resolved).split(path.sep).some((part) => part.startsWith('.'))) return
      server.ws.send({ type: 'full-reload' })
    }
    for (const event of ['add', 'addDir', 'unlink', 'unlinkDir', 'change'] as const) server.watcher.on(event, reload)
  },
})

export default defineConfig({
  plugins: [react(), tailwindcss(), watchData()],
  server: {
    port: 5173,
    proxy: {
      // The browser's Host and Origin are passed on as they are: the server compares them.
      '^/api(/|\\?|$)': { target: `http://127.0.0.1:${port}`, changeOrigin: false },
    },
    // model-info/ is imported by the app, so the dev server has to be allowed to read it.
    fs: {
      allow: ['..'],
      deny: [
        '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
        '**/data/.scope/**', '**/*.sqlite', '**/*.sqlite-*', '**/*.sqlite.v*-*.bak',
        database.replaceAll('\\', '/'), database.replaceAll('\\', '/') + '-*', database.replaceAll('\\', '/') + '.v*-*.bak',
      ],
    },
  },
})
