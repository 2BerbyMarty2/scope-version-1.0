import { execFile } from 'node:child_process'
import path from 'node:path'

// How the server runs a program, and which Python it uses. Shared by SystemInspector and DiagnosticsRunner.
//
// Programs are only ever run with a fixed list of arguments (no shell, nothing taken from a request),
// each with a time limit. Written so Node can run it as it is (no enums or parameter properties).

export type RunResult =
  | { ok: true; stdout: string }
  | { ok: false; reason: 'not-found' | 'timeout' | 'failed'; message: string }

// `cwd` is where the program starts (computer_diagnostics is run with `python -m`, which finds the package
// from the folder it starts in). Aborting `signal` stops the program, and the run ends once it has gone. `onErrorLine` gets each
// line of stderr as it comes, for progress. A runner that has no use for it can ignore it.
export type Runner = (file: string, args: string[], timeoutMs: number, cwd?: string, maxBuffer?: number, input?: string, signal?: AbortSignal, onErrorLine?: (line: string) => void) => Promise<RunResult>

export const defaultRunner: Runner = (file, args, timeoutMs, cwd, maxBuffer = 2 * 1024 * 1024, input, signal, onErrorLine) =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve({ ok: false, reason: 'failed', message: `${file} was stopped` })
    const stop = () => child.kill('SIGTERM')
    const child = execFile(file, args, { timeout: timeoutMs, maxBuffer, windowsHide: true, cwd }, (error, stdout, stderr) => {
      signal?.removeEventListener('abort', stop)
      if (!error) return resolve({ ok: true, stdout: String(stdout) })
      const e = error as NodeJS.ErrnoException & { killed?: boolean; signal?: string }
      if (e.code === 'ENOENT') return resolve({ ok: false, reason: 'not-found', message: `${file} isn't installed` })
      if (signal?.aborted) return resolve({ ok: false, reason: 'failed', message: `${file} was stopped` })
      if (e.killed || e.signal === 'SIGTERM') return resolve({ ok: false, reason: 'timeout', message: `${file} took too long` })
      // What the program itself said last (Python: "No module named ...") tells more than execFile's own message.
      const said = String(stderr).trim().split('\n').pop()
      resolve({ ok: false, reason: 'failed', message: `${file} failed: ${said || e.message.split('\n')[0]}` })
    })
    // Not execFile's own `signal`, which answers before the program has ended. A program that cleans up
    // when told to stop must have done so by the time this resolves.
    signal?.addEventListener('abort', stop, { once: true })
    if (onErrorLine) {
      let rest = ''
      child.stderr?.on('data', (chunk) => {
        const lines = (rest + String(chunk)).split('\n')
        rest = lines.pop()!
        lines.forEach(onErrorLine)
      })
    }
    if (input !== undefined) {
      child.stdin?.on('error', () => { /* The process callback reports failures. */ })
      child.stdin?.end(input)
    }
  })

export interface PythonCandidate {
  file: string
  args: string[]
  display: string
  // The project's own .venv is only tried if it is there.
  mustExist: boolean
}

// The project's own Python first (its .venv is what the server uses to run models), then the ones the system has.
export function pythonCandidates(projectRoot: string, platform: NodeJS.Platform): PythonCandidate[] {
  const venv = platform === 'win32' ? path.join(projectRoot, '.venv', 'Scripts', 'python.exe') : path.join(projectRoot, '.venv', 'bin', 'python')
  const shown = (p: string) => path.relative(projectRoot, p) || p
  const list: PythonCandidate[] = [{ file: venv, args: [], display: shown(venv), mustExist: true }]
  if (platform === 'win32') {
    list.push({ file: 'python', args: [], display: 'python', mustExist: false }, { file: 'py', args: ['-3'], display: 'py -3', mustExist: false })
  } else {
    list.push({ file: 'python3', args: [], display: 'python3', mustExist: false }, { file: 'python', args: [], display: 'python', mustExist: false })
  }
  return list
}
