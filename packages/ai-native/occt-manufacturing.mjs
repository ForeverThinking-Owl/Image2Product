// Async worker_threads wrapper around occt-manufacturing-worker.mjs.
// Isolates OCCT WASM heap (256 MB cap) and enforces hard timeouts without polluting host memory.
import { Worker } from 'node:worker_threads'
import { createHash } from 'node:crypto'

const WORKER_URL = new URL('./occt-manufacturing-worker.mjs', import.meta.url)

function runWorker(workerData, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_URL, {
      workerData,
      env: {},
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 64 }
    })
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      worker.terminate().catch(() => {})
      reject(new Error('OCCT_MFG_TIMEOUT'))
    }, timeoutMs)

    worker.once('message', msg => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.terminate().catch(() => {})
      if (msg.error) reject(new Error(msg.error))
      else resolve(msg.value)
    })
    worker.once('error', err => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })
    worker.once('exit', code => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error(`OCCT_MFG_EXIT_${code}`))
    })
  })
}

let cachedProbe = null

export async function probeOcctManufacturingApi({ force = false } = {}) {
  if (cachedProbe && !force) return cachedProbe
  cachedProbe = await runWorker({ action: 'probe' }, 30000)
  return cachedProbe
}

export async function buildAndInspectManufacturingSolid(spec, { sectionPlanes = [], meshDeflection = 0.08, timeoutMs = 45000 } = {}) {
  const res = await runWorker({ action: 'build_and_inspect', spec, sectionPlanes, meshDeflection }, timeoutMs)
  const geometry_sha256 = createHash('sha256').update(res.step).digest('hex')
  return { ...res, geometry_sha256 }
}

export async function inspectStepForManufacturing(stepBytes, { solidIndex = null, sectionPlanes = [], meshDeflection = 0.08, timeoutMs = 45000 } = {}) {
  const buf = stepBytes instanceof Uint8Array ? Uint8Array.from(stepBytes) : Uint8Array.from(Buffer.from(stepBytes))
  const res = await runWorker({ action: 'inspect_step', stepBytes: buf, solidIndex, sectionPlanes, meshDeflection }, timeoutMs)
  const step_sha256 = createHash('sha256').update(buf).digest('hex')
  return { ...res, step_sha256 }
}

export async function buildParametricPart(spec, { meshDeflection = 0.12, timeoutMs = 60000 } = {}) {
  const res = await runWorker({ action: 'build_parametric_part', spec, meshDeflection }, timeoutMs)
  if (!res.ok || !res.step) return res
  const geometry_sha256 = createHash('sha256').update(res.step).digest('hex')
  return { ...res, geometry_sha256 }
}
