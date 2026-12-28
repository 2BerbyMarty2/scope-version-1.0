import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { modelFolders } from './vite/model-folders'
import { systemInfo } from './vite/system-info'
import { modelRoutes } from './vite/models'
import { projectRoutes } from './vite/projects'
import { projectImageRoutes } from './vite/project-images'
import { trainingRoutes } from './vite/training'

const repoPath = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))
const projectDatabase = process.env.SCOPE_PROJECT_DB || repoPath('../data/.scope/projects.sqlite')
const training = trainingRoutes(repoPath('..'), projectDatabase)

// model-info/ (the catalog of downloadable models) sits outside client/, so Vite
// doesn't watch it by itself and wouldn't notice files being added or removed
// while the dev server is running.
const watchModelInfo = (): Plugin => ({
  name: 'watch-model-info',
  configureServer(server) {
    server.watcher.add(repoPath('../model-info'))
  },
})

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    watchModelInfo(),
    modelFolders(repoPath('../models')),
    systemInfo({ projectRoot: repoPath('..'), modelsDir: repoPath('../models') }),
    projectImageRoutes(repoPath('..'), projectDatabase),
    projectRoutes(projectDatabase, training.busy),
    modelRoutes(repoPath('..'), projectDatabase),
    training,
  ],
  server: {
    port: 5173,
    // model-info/ is imported by the app, so the dev server has to be allowed to read it.
    fs: {
      allow: ['..'],
      deny: [
        '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
        '**/data/.scope/**', '**/*.sqlite', '**/*.sqlite-*', '**/*.sqlite.v*-*.bak',
        projectDatabase.replaceAll('\\', '/'), projectDatabase.replaceAll('\\', '/') + '-*', projectDatabase.replaceAll('\\', '/') + '.v*-*.bak',
      ],
    },
  },
})
