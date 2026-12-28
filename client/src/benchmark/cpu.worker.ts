// Runs a small matrix multiplication for a fixed time and reports how many billion
// floating-point operations per second it managed. One of these runs on each thread
// being measured; see benchmark/index.ts.
const N = 192

function multiply(a: Float32Array, b: Float32Array, c: Float32Array) {
  c.fill(0)
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < N; k++) {
      const aik = a[i * N + k]
      for (let j = 0; j < N; j++) c[i * N + j] += aik * b[k * N + j]
    }
  }
}

self.onmessage = (event: MessageEvent<{ ms: number }>) => {
  const a = new Float32Array(N * N)
  const b = new Float32Array(N * N)
  const c = new Float32Array(N * N)
  for (let i = 0; i < a.length; i++) {
    a[i] = (i % 7) / 7
    b[i] = (i % 5) / 5
  }
  const start = performance.now()
  let now = start
  let rounds = 0
  while (now - start < event.data.ms) {
    multiply(a, b, c)
    rounds++
    now = performance.now()
  }
  const seconds = (now - start) / 1000
  ;(self as unknown as Worker).postMessage({ gflops: (rounds * 2 * N * N * N) / seconds / 1e9 })
}
