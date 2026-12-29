import { startServer } from './app.ts'
import { loadConfig } from './config.ts'

const config = loadConfig()

try {
  const server = await startServer(config)
  let stopping = false
  const stop = () => {
    if (stopping) return
    stopping = true
    // Training runs are separate processes and carry on.
    setTimeout(() => process.exit(1), 8000).unref()
    server.close().then(() => process.exit(0), (error) => {
      console.error('The server did not close cleanly', error)
      process.exit(1)
    })
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  // Said only once a signal would close cleanly.
  console.log(`S.C.O.P.E. server on http://localhost:${server.port}/`)
  if (server.workspace.state !== 'ready') {
    console.warn(`${server.workspace.message} (${server.workspace.path})\nOpen the app to choose what to do.`)
  }
  // Started by client/scripts/dev.mjs: tell it, and stop if it goes away.
  if (process.send) {
    process.on('disconnect', stop)
    process.send('listening')
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Stop what is using it, or set SCOPE_PORT to another port.`)
  } else {
    console.error(error)
  }
  process.exit(1)
}
