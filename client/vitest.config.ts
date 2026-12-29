import { defineConfig } from 'vitest/config'

// Kept apart from vite.config.ts, which reads the server's settings and watches the data folders.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
})
