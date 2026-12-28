// `pnpm dev`: the server (../../server) and Vite together. Stopping either one stops both.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const client = fileURLToPath(new URL('..', import.meta.url))
const file = (relative) => fileURLToPath(new URL(relative, import.meta.url))

const children = []
let code
function stop(exitCode) {
  code ??= exitCode
  for (const child of children) child.kill('SIGTERM')
}
function start(args, stdio) {
  const child = spawn(process.execPath, args, { cwd: client, stdio })
  children.push(child)
  child.on('exit', (status) => {
    children.splice(children.indexOf(child), 1)
    stop(status ?? 1)
    if (!children.length) process.exit(code)
  })
  return child
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0))

// The server goes first: the page asks it for the models as soon as it loads, and Vite then
// can't take its port. It says why when it can't start (such as the port being in use).
const server = start([file('../../server/src/index.ts')], ['inherit', 'inherit', 'inherit', 'ipc'])
server.once('message', () => {
  if (code === undefined) start([file('../node_modules/vite/bin/vite.js'), ...process.argv.slice(2)], 'inherit')
})
