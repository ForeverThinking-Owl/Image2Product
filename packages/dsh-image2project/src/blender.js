/**
 * Blender bridge: find the executable, run one script headless, read the
 * I2P_RESULT line it prints. Blender is only needed for rendering; nothing
 * else in the plugin depends on it.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const RESULT_PREFIX = 'I2P_RESULT '
const TAIL_BYTES = 64 * 1024

export function blenderCandidates(configured) {
  const list = []
  if (configured) list.push(configured)
  if (process.env.I2P_BLENDER) list.push(process.env.I2P_BLENDER)
  if (process.platform === 'win32') {
    list.push(path.join('C:\\Program Files', 'Blender Foundation', 'BLENDER_GLOB'))
    list.push(path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Blender Foundation', 'BLENDER_GLOB'))
  } else if (process.platform === 'darwin') {
    list.push('/Applications/Blender.app/Contents/MacOS/Blender')
  }
  list.push('blender')
  return list
}

async function expandGlob(entry) {
  if (!entry.includes('BLENDER_GLOB')) return [entry]
  const root = path.dirname(entry)
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
  const dirs = entries
    .filter((e) => e.isDirectory() && /^Blender/i.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  const exe = process.platform === 'win32' ? 'blender.exe' : 'blender'
  return dirs.map((dir) => path.join(root, dir, exe))
}

function run(command, args, { timeoutMs, signal, keepTail = false } = {}) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      reject(error)
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const collect = (chunk, current) => {
      const text = current + chunk.toString('utf8')
      return keepTail && text.length > TAIL_BYTES ? text.slice(-TAIL_BYTES) : text
    }
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
      fn(value)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* gone */ }
      finish(reject, new Error('blender timed out after ' + timeoutMs + 'ms'))
    }, timeoutMs)
    const onAbort = () => {
      try { child.kill() } catch { /* gone */ }
      const error = new Error('blender aborted')
      error.name = 'AbortError'
      finish(reject, error)
    }
    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
    child.stdout.on('data', (chunk) => { stdout = collect(chunk, stdout) })
    child.stderr.on('data', (chunk) => { stderr = collect(chunk, stderr) })
    child.on('error', (error) => finish(reject, error))
    child.on('close', (code) => finish(resolve, { code, stdout, stderr }))
  })
}

const probes = new Map()

/** Locate a usable Blender once per process. */
export async function findBlender({ configured, signal } = {}) {
  const key = blenderCandidates(configured).join('|')
  if (probes.has(key)) return probes.get(key)
  const attempt = (async () => {
    for (const entry of blenderCandidates(configured)) {
      for (const candidate of await expandGlob(entry)) {
        if (candidate === 'blender') {
          try {
            const result = await run('blender', ['--version'], { timeoutMs: 30000, keepTail: true, signal })
            if (result.code === 0) return { path: 'blender', version: result.stdout.split('\n')[0].trim() }
          } catch { /* not on PATH */ }
          continue
        }
        const stat = await fs.stat(candidate).catch(() => null)
        if (!stat?.isFile()) continue
        const result = await run(candidate, ['--version'], { timeoutMs: 30000, keepTail: true, signal })
        if (result.code === 0) return { path: candidate, version: result.stdout.split('\n')[0].trim() }
      }
    }
    return null
  })()
  probes.set(key, attempt)
  return attempt
}

export function resetBlenderProbe() {
  probes.clear()
}

/** Run any engine script inside Blender and read its I2P_RESULT line. */
export async function runBlenderScript({ blender, script, args = [], timeoutMs = 300000, signal }) {
  const result = await run(blender, ['-b', '--factory-startup', '--python', script, '--', ...args], { timeoutMs, keepTail: true, signal })
  const line = result.stdout.split('\n').filter((entry) => entry.startsWith(RESULT_PREFIX)).pop()
  if (!line) {
    const tail = result.stderr.trim().split('\n').slice(-3).join(' | ') || 'no diagnostics'
    throw new Error('Blender produced no result (exit ' + result.code + '): ' + tail)
  }
  let payload = null
  try {
    payload = JSON.parse(line.slice(RESULT_PREFIX.length))
  } catch (error) {
    throw new Error('Blender result was not valid JSON: ' + error.message)
  }
  if (!payload.ok) {
    const detail = payload.error || {}
    const error = new Error((detail.code || 'RENDER_FAILED') + ': ' + (detail.message || 'unknown'))
    error.code = detail.code
    throw error
  }
  return payload
}

/** Render the six views of one GLB. */
export function renderViews({ blender, script, glb, outDir, size = 900, timeoutMs = 300000, signal }) {
  return runBlenderScript({
    blender,
    script,
    args: ['--glb', glb, '--out-dir', outDir, '--size', String(size)],
    timeoutMs,
    signal,
  })
}
