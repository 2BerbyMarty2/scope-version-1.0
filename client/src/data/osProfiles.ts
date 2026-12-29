import { type NEEDS_THE_SERVER, hasGpu, type DeviceInfo } from '../device/types'

// What is specific to each operating system on the Device page: how models can run on it, how to look
// up what a browser can't read, and how to set it up. The interfaces in components/os/ are built on
// this, one per operating system, so each can be changed on its own.

export type OsId = 'macos' | 'windows' | 'linux'
export const OS_IDS: OsId[] = ['macos', 'windows', 'linux']
export const OS_NAMES: Record<OsId, string> = { macos: 'macOS', windows: 'Windows', linux: 'Linux' }

export function isOsId(value: string | null): value is OsId {
  return value !== null && (OS_IDS as string[]).includes(value)
}

export type GpuVendor = 'apple' | 'nvidia' | 'amd' | 'intel'

// Who makes this computer's graphics card, from its name.
export function gpuVendor(device: DeviceInfo | null): GpuVendor | null {
  if (!device || device.gpu.software) return null
  const text = [device.gpu.name, device.gpu.webgl, device.gpu.webgpu].filter(Boolean).join(' ')
  if (/nvidia|geforce|quadro|\brtx\b|\bgtx\b|tesla/i.test(text)) return 'nvidia'
  if (/apple/i.test(text)) return 'apple'
  if (/amd|radeon|\bati\b/i.test(text)) return 'amd'
  if (/intel/i.test(text)) return 'intel'
  return null
}

export type AcceleratorStatus = 'likely' | 'possible' | 'no' | 'always' | 'unknown'

export const ACCELERATOR_STATUS_TEXT: Record<AcceleratorStatus, string> = {
  likely: 'Likely available',
  possible: 'Possible',
  no: 'Not detected',
  always: 'Always available',
  unknown: 'Can’t tell yet',
}

// A way of running models on this operating system, and what it needs.
export interface Accelerator {
  id: string
  name: string
  use: string
  needs: string
  // Whether this computer probably has it, from what the browser can read; null before it has read anything.
  status: (device: DeviceInfo | null) => AcceleratorStatus
}

// One thing a browser can't read, and the command that shows it on this operating system.
export interface Lookup {
  item: (typeof NEEDS_THE_SERVER)[number]
  command: string
  note?: string
}

export interface SetupStep {
  title: string
  body: string
  command?: string
}

export interface OsProfile {
  id: OsId
  name: string
  // Where the commands are typed, and how that window's prompt looks.
  shell: string
  prompt: string
  intro: string
  callout: { title: string; body: string }
  accelerators: Accelerator[]
  lookups: Lookup[]
  setup: SetupStep[]
}

const cpuOnly: Accelerator = {
  id: 'cpu',
  name: 'Processor only',
  use: 'Works everywhere, but is the slowest choice for large models and for training.',
  needs: 'Nothing extra.',
  status: () => 'always',
}

const torchCheck = (call: string) => `python3 -c "import torch; print(torch.${call})"`

export const OS_PROFILES: Record<OsId, OsProfile> = {
  macos: {
    id: 'macos',
    name: 'macOS',
    shell: 'Terminal',
    prompt: '%',
    intro: 'Macs with Apple silicon run models on their own GPU through Metal. There is no NVIDIA CUDA on a Mac, so guides that say “install CUDA” don’t apply here.',
    callout: {
      title: 'One pool of memory',
      body: 'On Apple silicon the graphics use the same memory as the rest of the computer, so the GPU can work with most of it. A Mac’s memory total says more about what it can run than a PC’s system memory does.',
    },
    accelerators: [
      {
        id: 'mps',
        name: 'Apple GPU (Metal)',
        use: 'PyTorch and Ultralytics use it with the device name “mps”.',
        needs: 'An Apple silicon Mac, or one with a supported AMD GPU, on macOS 12.3 or later.',
        status: (d) => (!d ? 'unknown' : gpuVendor(d) === 'apple' ? 'likely' : gpuVendor(d) === 'amd' ? 'possible' : 'no'),
      },
      {
        id: 'coreml',
        name: 'Core ML',
        use: 'Runs models converted to the Core ML format (or through ONNX Runtime’s Core ML provider), on the Neural Engine, GPU or processor.',
        needs: 'A conversion step: the models are not Core ML files as downloaded.',
        status: () => 'always',
      },
      cpuOnly,
    ],
    lookups: [
      { item: 'The processor model', command: 'sysctl -n machdep.cpu.brand_string' },
      { item: 'The exact amount of memory', command: 'sysctl -n hw.memsize', note: 'In bytes; divide by 1073741824 for GB.' },
      { item: 'The graphics card’s memory', command: 'system_profiler SPDisplaysDataType', note: 'On Apple silicon the GPU shares the computer’s memory.' },
      { item: 'GPU drivers (CUDA on NVIDIA, Metal on Mac)', command: 'system_profiler SPDisplaysDataType | grep Metal', note: 'Metal comes with macOS; there is no separate driver to install.' },
      { item: 'Free disk space', command: 'df -h /' },
      { item: 'Python and the Ultralytics / PyTorch install', command: 'python3 -c "import torch, ultralytics; print(torch.__version__, ultralytics.__version__)"' },
    ],
    setup: [
      { title: 'Install Python 3', body: 'From python.org, or with Homebrew.', command: 'brew install python' },
      { title: 'Install the libraries', body: 'Ultralytics brings PyTorch with it, and the standard macOS build already supports the Apple GPU.', command: 'pip3 install ultralytics' },
      { title: 'Check that the GPU is used', body: 'This prints True when the Apple GPU is available to PyTorch.', command: torchCheck('backends.mps.is_available()') },
    ],
  },

  windows: {
    id: 'windows',
    name: 'Windows',
    shell: 'PowerShell',
    prompt: 'PS>',
    intro: 'An NVIDIA graphics card with CUDA is the best-supported way to run and train models on Windows. Other graphics cards can run converted models through DirectML.',
    callout: {
      title: 'Linux tools on Windows',
      body: 'WSL 2 runs a Linux environment inside Windows, including NVIDIA CUDA. It helps when a library or a guide only supports Linux.',
    },
    accelerators: [
      {
        id: 'cuda',
        name: 'NVIDIA GPU (CUDA)',
        use: 'The best-supported way to run and train models with PyTorch and Ultralytics (device “cuda”).',
        needs: 'An NVIDIA graphics card and its driver. PyTorch’s CUDA build brings the CUDA runtime with it.',
        status: (d) => (!d ? 'unknown' : gpuVendor(d) === 'nvidia' ? 'likely' : 'no'),
      },
      {
        id: 'directml',
        name: 'Any DirectX 12 GPU (DirectML)',
        use: 'Runs models through ONNX Runtime’s DirectML provider on NVIDIA, AMD and Intel graphics cards.',
        needs: 'A DirectX 12 graphics card and models converted to ONNX. PyTorch support is more limited than with CUDA.',
        status: (d) => (!d ? 'unknown' : hasGpu(d) ? 'possible' : 'no'),
      },
      cpuOnly,
    ],
    lookups: [
      { item: 'The processor model', command: 'Get-CimInstance Win32_Processor | Select-Object Name, NumberOfCores, NumberOfLogicalProcessors' },
      { item: 'The exact amount of memory', command: '[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)', note: 'In GB.' },
      { item: 'The graphics card’s memory', command: 'nvidia-smi --query-gpu=name,memory.total --format=csv', note: 'NVIDIA cards only. For other cards, look in Task Manager’s Performance tab.' },
      { item: 'GPU drivers (CUDA on NVIDIA, Metal on Mac)', command: 'nvidia-smi', note: 'Shows the driver version and the highest CUDA version it supports.' },
      { item: 'Free disk space', command: 'Get-PSDrive C' },
      { item: 'Python and the Ultralytics / PyTorch install', command: 'python -c "import torch, ultralytics; print(torch.__version__, ultralytics.__version__)"' },
    ],
    setup: [
      { title: 'Install Python 3', body: 'From python.org, or with winget.', command: 'winget install Python.Python.3.12' },
      { title: 'With an NVIDIA card, install PyTorch’s CUDA build first', body: 'pip’s default PyTorch on Windows is processor-only. Choose the CUDA command for your setup at pytorch.org/get-started, run it, then install Ultralytics.', command: 'pip install ultralytics' },
      { title: 'Check that the GPU is used', body: 'This prints True when CUDA is available to PyTorch.', command: 'python -c "import torch; print(torch.cuda.is_available())"' },
    ],
  },

  linux: {
    id: 'linux',
    name: 'Linux',
    shell: 'Terminal',
    prompt: '$',
    intro: 'Most PyTorch and Ultralytics guides assume Linux with an NVIDIA card. AMD cards use ROCm, and everything falls back to the processor.',
    callout: {
      title: 'The driver comes first',
      body: 'On Linux the graphics driver is installed separately from the models’ software. If nvidia-smi (or rocm-smi) doesn’t show your card, fix that before anything else.',
    },
    accelerators: [
      {
        id: 'cuda',
        name: 'NVIDIA GPU (CUDA)',
        use: 'The best-supported way to run and train models with PyTorch and Ultralytics (device “cuda”).',
        needs: 'An NVIDIA graphics card with its driver installed. PyTorch’s CUDA build brings the CUDA runtime with it.',
        status: (d) => (!d ? 'unknown' : gpuVendor(d) === 'nvidia' ? 'likely' : 'no'),
      },
      {
        id: 'rocm',
        name: 'AMD GPU (ROCm)',
        use: 'PyTorch’s ROCm builds run on supported AMD cards (and still use the device name “cuda”).',
        needs: 'A graphics card ROCm supports, and the ROCm build of PyTorch.',
        status: (d) => (!d ? 'unknown' : gpuVendor(d) === 'amd' ? 'possible' : 'no'),
      },
      cpuOnly,
    ],
    lookups: [
      { item: 'The processor model', command: "lscpu | grep 'Model name'" },
      { item: 'The exact amount of memory', command: 'free -h' },
      { item: 'The graphics card’s memory', command: 'nvidia-smi --query-gpu=name,memory.total --format=csv', note: 'NVIDIA. For AMD use: rocm-smi --showmeminfo vram' },
      { item: 'GPU drivers (CUDA on NVIDIA, Metal on Mac)', command: 'nvidia-smi', note: 'Shows the driver version and the highest CUDA version it supports.' },
      { item: 'Free disk space', command: 'df -h /' },
      { item: 'Python and the Ultralytics / PyTorch install', command: 'python3 -c "import torch, ultralytics; print(torch.__version__, ultralytics.__version__)"' },
    ],
    setup: [
      { title: 'Install Python 3 and pip', body: 'This is for Debian and Ubuntu; other distributions use their own package manager.', command: 'sudo apt install python3 python3-pip python3-venv' },
      { title: 'Install the graphics driver', body: 'For NVIDIA, use your distribution’s driver tool, then check the card shows up.', command: 'nvidia-smi' },
      { title: 'Install the libraries', body: 'The standard Linux PyTorch build includes CUDA support, and Ultralytics brings PyTorch with it.', command: 'pip install ultralytics' },
      { title: 'Check that the GPU is used', body: 'This prints True when CUDA (or ROCm) is available to PyTorch.', command: torchCheck('cuda.is_available()') },
    ],
  },
}
