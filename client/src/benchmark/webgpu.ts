// A matrix-multiplication test on the GPU through WebGPU. Returns billions of floating-point
// operations per second, or null when the browser has no (real) GPU to offer.

interface GpuBuffer {
  destroy: () => void
}
interface GpuDevice {
  createBuffer: (d: { size: number; usage: number }) => GpuBuffer
  createShaderModule: (d: { code: string }) => unknown
  createComputePipeline: (d: unknown) => { getBindGroupLayout: (i: number) => unknown }
  createBindGroup: (d: unknown) => unknown
  createCommandEncoder: () => {
    beginComputePass: () => {
      setPipeline: (p: unknown) => void
      setBindGroup: (i: number, g: unknown) => void
      dispatchWorkgroups: (x: number, y: number) => void
      end: () => void
    }
    finish: () => unknown
  }
  queue: {
    writeBuffer: (b: GpuBuffer, offset: number, data: Float32Array) => void
    submit: (c: unknown[]) => void
    onSubmittedWorkDone: () => Promise<void>
  }
  destroy: () => void
}
interface GpuAdapter {
  isFallbackAdapter?: boolean
  requestDevice: () => Promise<GpuDevice>
}
declare const GPUBufferUsage: { STORAGE: number; COPY_DST: number }

const N = 1024

const SHADER = `
@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read_write> c: array<f32>;
const N: u32 = ${N}u;
const T: u32 = 16u;
var<workgroup> ta: array<f32, 256>;
var<workgroup> tb: array<f32, 256>;
@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let row = gid.y;
  let col = gid.x;
  var sum = 0.0;
  for (var t = 0u; t < N / T; t = t + 1u) {
    ta[lid.y * T + lid.x] = a[row * N + t * T + lid.x];
    tb[lid.y * T + lid.x] = b[(t * T + lid.y) * N + col];
    workgroupBarrier();
    for (var k = 0u; k < T; k = k + 1u) {
      sum = sum + ta[lid.y * T + k] * tb[k * T + lid.x];
    }
    workgroupBarrier();
  }
  c[row * N + col] = sum;
}`

export async function gpuGflops(targetMs = 500): Promise<number | null> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<GpuAdapter | null> } }).gpu
  if (!gpu) return null
  const adapter = await gpu.requestAdapter()
  if (!adapter || adapter.isFallbackAdapter) return null
  const device = await adapter.requestDevice()
  const buffers: GpuBuffer[] = []
  try {
    const bytes = N * N * 4
    const make = () => {
      const buffer = device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST })
      buffers.push(buffer)
      return buffer
    }
    const [a, b, c] = [make(), make(), make()]
    const data = new Float32Array(N * N)
    for (let i = 0; i < data.length; i++) data[i] = (i % 11) / 11
    device.queue.writeBuffer(a, 0, data)
    device.queue.writeBuffer(b, 0, data)

    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'main' },
    })
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [a, b, c].map((buffer, binding) => ({ binding, resource: { buffer } })),
    })

    const run = async (dispatches: number) => {
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bindGroup)
      for (let i = 0; i < dispatches; i++) pass.dispatchWorkgroups(N / 16, N / 16)
      pass.end()
      const start = performance.now()
      device.queue.submit([encoder.finish()])
      await device.queue.onSubmittedWorkDone()
      return performance.now() - start
    }

    await run(1) // warm-up: the first run includes compiling the shader
    const once = await run(1)
    // Enough runs to fill the target time, but never more than a few seconds of work in one go.
    const dispatches = Math.max(1, Math.min(200, Math.round(targetMs / Math.max(once, 0.01))))
    const ms = dispatches === 1 ? once : await run(dispatches)
    return (dispatches * 2 * N * N * N) / (ms / 1000) / 1e9
  } finally {
    buffers.forEach((b) => {
      b.destroy()
    })
    device.destroy()
  }
}
