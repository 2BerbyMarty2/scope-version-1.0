import { existsSync } from 'node:fs'
import { readFile, statfs } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { defaultRunner, pythonCandidates } from './process.ts'
import type { PythonCandidate, Runner } from './process.ts'
import type { CpuInfo, DiskInfo, GpuInfo, GpuVendor, MemoryInfo, Probe, PythonInfo, SystemInfo, SystemPlan, TorchInfo } from '@scope/shared/systemInfo'

// Reads what a browser can't see about the computer the server runs on: the processor model, the exact
// memory, the graphics cards and their drivers, the free disk space, and the Python / PyTorch install.
//
// It only ever runs fixed, read-only commands (no shell, nothing taken from a request), each with a
// time limit, and reports the ones that ran (`commands`) so the user can be shown them. Where it can
// it uses Node itself (the `os` module, `statfs`) instead of a command.
//
// Written so Node can run it as it is (no enums or parameter properties) and so a test can pretend to be
// another computer: the platform and the way commands are run can be replaced, and the parsers are static
// functions that take the text a command printed.

// How commands are run lives in process.ts (DiagnosticsRunner uses it too); these stay importable from here.
export type { RunResult, Runner } from './process.ts'

export interface SystemInspectorOptions {
  // The repository's root: its .venv is looked at first for Python.
  projectRoot: string
  // Where model weights are kept; the disk that holds it is the one measured.
  modelsDir: string
  platform?: NodeJS.Platform
  runner?: Runner
}

const GB = 1024 ** 3

// Prints one line of JSON: the Python version and which of PyTorch, torchvision and Ultralytics import.
const PYTHON_PROBE = `
import json, os, sys
# Importing ultralytics looks up two internet hosts (an "am I online" check) unless told not to.
os.environ["YOLO_OFFLINE"] = "true"
out = {"version": sys.version.split()[0]}
try:
    import torch
    mps = getattr(torch.backends, "mps", None)
    out["torch"] = {
        "version": torch.__version__,
        "cudaBuild": torch.version.cuda,
        "cudaAvailable": bool(torch.cuda.is_available()),
        "mpsAvailable": bool(mps and mps.is_available()),
        "devices": [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())] if torch.cuda.is_available() else [],
    }
except Exception:
    pass
try:
    import torchvision
    out["torchvision"] = torchvision.__version__
except Exception:
    pass
try:
    import ultralytics
    out["ultralytics"] = ultralytics.__version__
except Exception:
    pass
print(json.dumps(out))
`.trim()

export function vendorOf(name: string): GpuVendor | undefined {
  if (/nvidia|geforce|quadro|\brtx\b|\bgtx\b|tesla/i.test(name)) return 'nvidia'
  if (/apple/i.test(name)) return 'apple'
  if (/amd|radeon|\bati\b/i.test(name)) return 'amd'
  if (/intel/i.test(name)) return 'intel'
  return undefined
}

const round1 = (n: number) => Math.round(n * 10) / 10

export class SystemInspector {
  private readonly projectRoot: string
  private readonly modelsDir: string
  private readonly platform: NodeJS.Platform
  private readonly run: Runner

  constructor(options: SystemInspectorOptions) {
    this.projectRoot = options.projectRoot
    this.modelsDir = options.modelsDir
    this.platform = options.platform ?? process.platform
    this.run = options.runner ?? defaultRunner
  }

  // The commands a full read would run on this operating system, without running them.
  plan(): SystemPlan {
    const commands = [
      'The processor and total memory: read through Node’s own os module',
      'Free disk space: statfs on the models folder',
      this.platform === 'darwin' ? 'sw_vers -productVersion' : this.platform === 'linux' ? 'The operating system’s name: read from /etc/os-release' : 'The operating system’s name: read through Node’s own os module',
      ...(this.platform === 'darwin' ? ['vm_stat'] : []),
      ...this.platformCommands().map((c) => c.display),
      `${this.pythonCandidates()[0].display}: import torch, torchvision and ultralytics, and print their versions`,
    ]
    return { platform: this.platform, commands }
  }

  // Reads everything, all at once. One thing failing never stops the others.
  async readAll(): Promise<SystemInfo> {
    const ran: string[] = []
    const [osName, cpu, memory, disk, gpus, python] = await Promise.all([
      this.readOsName(ran),
      this.readCpu(ran),
      this.readMemory(ran),
      this.readDisk(),
      this.readGpus(ran),
      this.readPython(ran),
    ])
    return {
      readAt: new Date().toISOString(),
      platform: this.platform,
      osName,
      arch: os.arch(),
      cpu,
      memory,
      disk,
      gpus,
      python,
      commands: ran,
    }
  }

  // ---- what it reads ---------------------------------------------------------------------

  async readCpu(ran: string[] = []): Promise<Probe<CpuInfo>> {
    const cpus = os.cpus()
    if (cpus.length === 0) return { status: 'error', message: 'Node could not list the processors.' }
    const value: CpuInfo = { model: cpus[0].model.trim(), logicalCores: cpus.length }
    const physical = await this.physicalCores(ran)
    if (physical !== undefined) value.physicalCores = physical
    return { status: 'ok', value }
  }

  // The name and version of the operating system, in words: from `sw_vers` on a Mac, /etc/os-release on Linux.
  async readOsName(ran: string[] = []): Promise<string> {
    if (this.platform === 'darwin') {
      ran.push('sw_vers -productVersion')
      const result = await this.run('sw_vers', ['-productVersion'], 5_000)
      if (result.ok && result.stdout.trim()) return `macOS ${result.stdout.trim()}`
    } else if (this.platform === 'linux') {
      try {
        const pretty = SystemInspector.parseOsRelease(await readFile('/etc/os-release', 'utf8'))
        if (pretty) return pretty
      } catch {
        // No /etc/os-release: fall through to Node's own name.
      }
    }
    return `${os.type()} ${os.release()}`
  }

  // Total memory from Node; the memory that is available from `vm_stat` on a Mac, where Node's own
  // "free" figure leaves out everything used as cache and so looks far too low.
  async readMemory(ran: string[] = []): Promise<Probe<MemoryInfo>> {
    let available = os.freemem()
    if (this.platform === 'darwin') {
      ran.push('vm_stat')
      const result = await this.run('vm_stat', [], 5_000)
      const fromVm = result.ok ? SystemInspector.parseVmStat(result.stdout) : undefined
      if (fromVm !== undefined) available = fromVm
    }
    return { status: 'ok', value: { totalGB: round1(os.totalmem() / GB), availableGB: round1(available / GB) } }
  }

  // The disk that holds the models folder (or the nearest folder above it that exists).
  async readDisk(): Promise<Probe<DiskInfo>> {
    let dir = this.modelsDir
    while (!existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir)
    try {
      const s = await statfs(dir)
      return { status: 'ok', value: { path: this.modelsDir, totalGB: round1((s.blocks * s.bsize) / GB), freeGB: round1((s.bavail * s.bsize) / GB) } }
    } catch (e) {
      return { status: 'error', message: `Disk space could not be read: ${e instanceof Error ? e.message : 'unknown error'}` }
    }
  }

  async readGpus(ran: string[] = []): Promise<Probe<GpuInfo[]>> {
    let listed: GpuInfo[] = []
    let listFailure: string | undefined
    for (const command of this.platformCommands()) {
      if (command.role === 'cores') continue
      ran.push(command.display)
      const result = await this.run(command.file, command.args, 20_000)
      if (!result.ok) {
        // A missing tool is normal (no NVIDIA card, no lspci); anything else is worth mentioning if nothing else answers.
        if (result.reason !== 'not-found' && command.role === 'list') listFailure = result.message
        continue
      }
      if (command.role === 'list') listed = command.parse(result.stdout)
      else if (command.role === 'nvidia') listed = SystemInspector.mergeNvidia(listed, SystemInspector.parseNvidiaSmi(result.stdout))
      else if (command.role === 'cuda') listed = SystemInspector.attachCuda(listed, SystemInspector.parseCudaVersion(result.stdout))
    }
    if (listed.length === 0 && listFailure) return { status: 'error', message: listFailure }
    return { status: 'ok', value: listed }
  }

  // Tries the project's own Python first (its .venv is what the server would use), then the ones the system has.
  async readPython(ran: string[] = []): Promise<Probe<PythonInfo>> {
    const tried: string[] = []
    for (const candidate of this.pythonCandidates()) {
      if (candidate.mustExist && !existsSync(candidate.file)) continue
      tried.push(candidate.display)
      const result = await this.run(candidate.file, [...candidate.args, '-c', PYTHON_PROBE], 30_000)
      if (!result.ok) {
        if (result.reason === 'not-found') continue
        ran.push(candidate.display)
        return { status: 'error', message: result.message }
      }
      ran.push(`${candidate.display}: import torch, torchvision and ultralytics, and print their versions`)
      const info = SystemInspector.parsePythonProbe(result.stdout, candidate.display)
      if (info) return { status: 'ok', value: info }
      return { status: 'error', message: `${candidate.display} ran but its answer wasn't understood.` }
    }
    return { status: 'missing', message: `Python wasn't found (looked for ${tried.join(', ') || 'python3, python'}).` }
  }

  // ---- how it runs things on each operating system ---------------------------------------

  private platformCommands(): Command[] {
    const nvidia: Command[] = [
      { role: 'nvidia', file: 'nvidia-smi', args: ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'], display: 'nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits (only if an NVIDIA driver is installed)', parse: () => [] },
      { role: 'cuda', file: 'nvidia-smi', args: [], display: 'nvidia-smi (only if an NVIDIA driver is installed)', parse: () => [] },
    ]
    if (this.platform === 'darwin') {
      return [
        { role: 'list', file: 'system_profiler', args: ['SPDisplaysDataType', '-json'], display: 'system_profiler SPDisplaysDataType -json', parse: SystemInspector.parseMacGpus },
        { role: 'cores', file: 'sysctl', args: ['-n', 'hw.physicalcpu'], display: 'sysctl -n hw.physicalcpu', parse: () => [] },
        ...nvidia,
      ]
    }
    if (this.platform === 'win32') {
      return [
        { role: 'list', file: 'powershell', args: ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ConvertTo-Json -Compress'], display: 'powershell: Get-CimInstance Win32_VideoController', parse: SystemInspector.parseWindowsGpus },
        { role: 'cores', file: 'powershell', args: ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum'], display: 'powershell: Get-CimInstance Win32_Processor', parse: () => [] },
        ...nvidia,
      ]
    }
    return [
      { role: 'list', file: 'lspci', args: [], display: 'lspci', parse: SystemInspector.parseLspci },
      { role: 'cores', file: 'lscpu', args: ['-p=CORE,SOCKET'], display: 'lscpu -p=CORE,SOCKET', parse: () => [] },
      ...nvidia,
    ]
  }

  private pythonCandidates(): PythonCandidate[] {
    return pythonCandidates(this.projectRoot, this.platform)
  }

  // Physical cores: the one thing Node can't say. Skipped where the command isn't there.
  private async physicalCores(ran: string[]): Promise<number | undefined> {
    const command = this.platformCommands().find((c) => c.role === 'cores')
    if (!command) return undefined
    ran.push(command.display)
    const result = await this.run(command.file, command.args, 10_000)
    if (!result.ok) return undefined
    if (this.platform === 'linux') return SystemInspector.parseLscpuCores(result.stdout)
    const n = Number.parseInt(result.stdout.trim(), 10)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }

  // ---- parsers: the text a command printed in, what it means out ------------------------------

  // macOS: `system_profiler SPDisplaysDataType -json`.
  static parseMacGpus(text: string): GpuInfo[] {
    let data: { SPDisplaysDataType?: Record<string, unknown>[] }
    try {
      data = JSON.parse(text)
    } catch {
      return []
    }
    return (data.SPDisplaysDataType ?? []).map((g) => {
      const name = String(g.sppci_model ?? g._name ?? 'Unknown graphics')
      const vendor = vendorOf(String(g.spdisplays_vendor ?? '')) ?? vendorOf(name)
      const gpu: GpuInfo = { name }
      if (vendor) gpu.vendor = vendor
      const cores = Number.parseInt(String(g.sppci_cores ?? ''), 10)
      if (Number.isFinite(cores)) gpu.cores = cores
      const metal = String(g.spdisplays_mtlgpufamilysupport ?? '').match(/metal(\d+)/i)
      if (metal) gpu.metal = `Metal ${metal[1]}`
      else if (g.spdisplays_mtlgpufamilysupport) gpu.metal = 'Metal'
      const vram = String(g.spdisplays_vram ?? '').match(/([\d.]+)\s*(GB|MB)/i)
      if (vram) gpu.memoryGB = round1(vram[2].toUpperCase() === 'GB' ? Number(vram[1]) : Number(vram[1]) / 1024)
      // Apple silicon has no memory of its own to report: it shares the computer's.
      if (vendor === 'apple' || (!vram && String(g.spdisplays_vram_shared ?? '') !== '')) gpu.sharedMemory = true
      return gpu
    })
  }

  // Windows: `Get-CimInstance Win32_VideoController | ConvertTo-Json` (one object or a list).
  static parseWindowsGpus(text: string): GpuInfo[] {
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      return []
    }
    const rows = (Array.isArray(data) ? data : [data]) as Record<string, unknown>[]
    return rows
      .filter((r) => r && typeof r.Name === 'string')
      .map((r) => {
        const name = String(r.Name)
        const gpu: GpuInfo = { name }
        const vendor = vendorOf(name)
        if (vendor) gpu.vendor = vendor
        if (typeof r.DriverVersion === 'string' && r.DriverVersion) gpu.driver = r.DriverVersion
        // AdapterRAM is a 32-bit number, so it stops at 4 GB whatever the card has: only believe it below that.
        const ram = Number(r.AdapterRAM)
        if (Number.isFinite(ram) && ram > 0 && ram < 4 * GB - 1024 ** 2) gpu.memoryGB = round1(ram / GB)
        return gpu
      })
  }

  // Linux: `lspci`, keeping the display adapters.
  static parseLspci(text: string): GpuInfo[] {
    return text
      .split('\n')
      .filter((line) => /(VGA compatible controller|3D controller|Display controller)/i.test(line))
      .map((line) => {
        const name = line.replace(/^\S+\s+[^:]+:\s*/, '').replace(/\s*\(rev [0-9a-f]+\)\s*$/i, '').trim()
        const gpu: GpuInfo = { name }
        const vendor = vendorOf(name)
        if (vendor) gpu.vendor = vendor
        return gpu
      })
  }

  // `nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits` (memory in MiB).
  static parseNvidiaSmi(text: string): GpuInfo[] {
    return text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .flatMap((line) => {
        const [name, mib, driver] = line.split(',').map((p) => p.trim())
        if (!name) return []
        const gpu: GpuInfo = { name, vendor: 'nvidia' }
        const memory = Number(mib)
        if (Number.isFinite(memory) && memory > 0) gpu.memoryGB = round1(memory / 1024)
        if (driver) gpu.driver = driver
        return [gpu]
      })
  }

  // The header of plain `nvidia-smi`: "... CUDA Version: 12.4 ...".
  static parseCudaVersion(text: string): string | undefined {
    return text.match(/CUDA Version:\s*([\d.]+)/)?.[1]
  }

  // NVIDIA entries from nvidia-smi are better than the ones the platform listed, so they take their place.
  static mergeNvidia(listed: GpuInfo[], fromSmi: GpuInfo[]): GpuInfo[] {
    return fromSmi.length === 0 ? listed : [...listed.filter((g) => g.vendor !== 'nvidia'), ...fromSmi]
  }

  static attachCuda(gpus: GpuInfo[], cuda: string | undefined): GpuInfo[] {
    return cuda ? gpus.map((g) => (g.vendor === 'nvidia' ? { ...g, cudaVersion: cuda } : g)) : gpus
  }

  // `vm_stat` on a Mac: the bytes that are free, inactive or speculative (all usable straight away).
  static parseVmStat(text: string): number | undefined {
    const pageSize = Number(text.match(/page size of (\d+) bytes/)?.[1])
    if (!Number.isFinite(pageSize)) return undefined
    const pages = (label: string) => Number(text.match(new RegExp(`Pages ${label}:\\s+(\\d+)`))?.[1] ?? Number.NaN)
    const usable = pages('free') + pages('inactive') + pages('speculative')
    return Number.isFinite(usable) ? usable * pageSize : undefined
  }

  // /etc/os-release: the PRETTY_NAME line, without its quotes.
  static parseOsRelease(text: string): string | undefined {
    return text.match(/^PRETTY_NAME=(?:"([^"]*)"|(.*))$/m)?.slice(1).find(Boolean)?.trim()
  }

  // `lscpu -p=CORE,SOCKET`: comment lines start with #, each other line is one logical processor.
  static parseLscpuCores(text: string): number | undefined {
    const cores = new Set(text.split('\n').filter((l) => l.trim() && !l.startsWith('#')))
    return cores.size > 0 ? cores.size : undefined
  }

  static parsePythonProbe(text: string, command: string): PythonInfo | null {
    const line = text.trim().split('\n').at(-1) ?? ''
    let data: { version?: string; torch?: TorchInfo; torchvision?: string; ultralytics?: string }
    try {
      data = JSON.parse(line)
    } catch {
      return null
    }
    if (typeof data.version !== 'string') return null
    const info: PythonInfo = { command, version: data.version }
    if (data.torch) {
      info.torch = {
        version: String(data.torch.version),
        cudaBuild: data.torch.cudaBuild ? String(data.torch.cudaBuild) : undefined,
        cudaAvailable: data.torch.cudaAvailable === true,
        mpsAvailable: data.torch.mpsAvailable === true,
        devices: Array.isArray(data.torch.devices) ? data.torch.devices.map(String) : [],
      }
    }
    if (data.torchvision) info.torchvision = String(data.torchvision)
    if (data.ultralytics) info.ultralytics = String(data.ultralytics)
    return info
  }
}

interface Command {
  role: 'list' | 'nvidia' | 'cuda' | 'cores'
  file: string
  args: string[]
  display: string
  parse: (text: string) => GpuInfo[]
}
