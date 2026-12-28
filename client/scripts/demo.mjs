// `pnpm demo`: the app on demo data, on ports of its own, so it can run beside `pnpm dev`.
// `pnpm demo --reset` throws the demo data away and makes it again. See ../../server/scripts/demo-data.ts.
import { createDemo, DEMO_ROOT } from '../../server/scripts/demo-data.ts'

const reset = process.argv.includes('--reset')
const rest = process.argv.slice(2).filter((argument) => argument !== '--reset')

console.log('Preparing the demo data…')
try {
  if (!await createDemo(DEMO_ROOT, { reset })) console.log('Using the demo data from last time. Add --reset to start again.')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}

process.env.SCOPE_ROOT = DEMO_ROOT
delete process.env.SCOPE_PROJECT_DB // the demo's own database, whatever the terminal has set
process.env.SCOPE_PORT = '5274'
process.argv.splice(2, Infinity, '--port', '5273', '--strictPort', ...rest)
await import('./dev.mjs')
