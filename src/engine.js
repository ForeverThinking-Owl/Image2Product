/**
 * The Python engine bridge.
 *
 * One narrow contract: spawn a script, write JSON to stdin, read one JSON
 * object from stdout, treat stderr as diagnostics. No shell, no quoting, no
 * interactive prompts. Cancellation kills the child.
 */
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

const MAX_CAPTURE = 256 * 1024

export function pythonCandidates(configured) {
  const list = []
  if (configured) list.push(configured)
  if (process.env.I2P_PYTHON) list.push(process.env.I2P_PYTHON)
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  list.push(process.platform === 'win32'
    ? path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe')
    : path.join(dshHome, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'bin', 'python3'))
  list.push(process.platform === 'win32' ? 'python' : 'python3')
  return [...new Set(list.filter(Boolean))]
}

/** Run one engine script with a JSON request on stdin. */
export function runEngine(python, script, { args = [], input, timeoutMs = 60000, signal } = {}) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(python, [script, ...args], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    } catch (error) {
      reject(error)
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
      fn(value)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* already gone */ }
      finish(reject, new Error('engine timed out after ' + timeoutMs + 'ms: ' + path.basename(script)))
    }, timeoutMs)
    const onAbort = () => {
      try { child.kill() } catch { /* already gone */ }
      const error = new Error('engine call aborted')
      error.name = 'AbortError'
      finish(reject, error)
    }
    if (signal) {
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
    child.stdout.on('data', (chunk) => {
      if (stdout.length < MAX_CAPTURE) stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk) => {
      if (stderr.length < MAX_CAPTURE) stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => finish(reject, error))
    child.on('close', (code) => {
      const line = stdout.trim().split('\n').filter(Boolean).pop()
      let payload = null
      try { payload = line ? JSON.parse(line) : null } catch { payload = null }
      if (!payload) {
        finish(reject, new Error('engine produced no JSON (exit ' + code + '): ' + (stderr.trim().split('\n').pop() || stdout.trim().slice(0, 300))))
        return
      }
      if (!payload.ok) {
        const detail = payload.error || {}
        const error = new Error((detail.code || 'ENGINE_ERROR') + ': ' + (detail.message || 'unknown engine failure'))
        error.code = detail.code
        finish(reject, error)
        return
      }
      finish(resolve, payload)
    })
    if (input !== undefined) child.stdin.end(JSON.stringify(input))
    else child.stdin.end()
  })
}

const probes = new Map()

/**
 * Find a Python that can render cards. The probe runs the real script, so a
 * "found python but no Pillow" outcome is reported precisely instead of
 * failing halfway through a render.
 */
export async function resolvePython({ configured, engineScript, signal } = {}) {
  const candidates = pythonCandidates(configured)
  const key = JSON.stringify([engineScript, ...candidates])
  if (probes.has(key)) return probes.get(key)
  const attempt = (async () => {
    const failures = []
    for (const candidate of candidates) {
      signal?.throwIfAborted()
      try {
        const result = await runEngine(candidate, engineScript, { args: ['--probe'], timeoutMs: 30000, signal })
        return { python: candidate, font: result.font, pillow: true, failures }
      } catch (error) {
        signal?.throwIfAborted()
        failures.push(candidate + ': ' + (error?.message ?? String(error)))
      }
    }
    return { python: null, failures }
  })()
  const result = await attempt
  if (result.python) probes.set(key, result)
  return result
}

export function resetPythonProbe() {
  probes.clear()
}
