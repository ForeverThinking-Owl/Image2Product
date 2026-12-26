// Reusable JSON-RPC 2.0 stdio MCP client for external benchmark & acceptance runs.
// Connects to Image2Product's standalone MCP server over stdio without importing core internals.
import { spawn, spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = resolve(THIS_DIR, '../../../..')
export const DEFAULT_MCP_SERVER_SCRIPT = resolve(REPO_ROOT, 'packages/ai-native/mcp-server.mjs')

/**
 * Force-terminate a spawned process and its entire child tree (Windows `taskkill /T /F`,
 * POSIX SIGKILL) so timed-out or interrupted benchmark/MCP children never leak locks.
 */
export function killProcessTree(pid, proc = null) {
  if (!pid) return
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        timeout: 5000
      })
    } catch {}
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
  }
  if (proc) {
    try {
      proc.kill('SIGKILL')
    } catch {}
  }
}

export class ExternalMcpClient {
  constructor({
    role = 'external-client',
    i2pHome,
    i2pRunsRoot = null,
    serverScript = DEFAULT_MCP_SERVER_SCRIPT,
    nodePath = process.execPath,
    timeoutMs = 90000,
    extraEnv = {}
  } = {}) {
    if (!i2pHome) throw new Error('ISOLATED_I2P_HOME_REQUIRED')
    this.role = role
    this.i2pHome = resolve(i2pHome)
    this.i2pRunsRoot = i2pRunsRoot ? resolve(i2pRunsRoot) : resolve(this.i2pHome, 'Workspace', 'Projects')
    this.serverScript = resolve(serverScript)
    this.nodePath = nodePath
    this.timeoutMs = timeoutMs
    this.extraEnv = extraEnv

    this.proc = null
    this.rl = null
    this.nextId = 1
    this.pending = new Map()
    this.stderrLines = []
    this.callLog = []
    this.serverInfo = null
    this.protocolVersion = null
  }

  async connect() {
    if (this.proc) return this.serverInfo
    const env = {
      ...process.env,
      ...this.extraEnv,
      I2P_HOME: this.i2pHome,
      I2P_RUNS_ROOT: this.i2pRunsRoot,
      I2P_OFFLINE: '1',
      I2P_LOCAL_WEB: '0'
    }
    this.proc = spawn(this.nodePath, [this.serverScript], {
      cwd: REPO_ROOT,
      env,
      stdio: ['pipe', 'pipe', 'pipe']
    })

    this.proc.stderr.setEncoding('utf8')
    this.proc.stderr.on('data', chunk => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.trim()) this.stderrLines.push(line)
      }
    })

    this.proc.on('exit', (code, signal) => {
      const err = new Error(`MCP server exited prematurely (role=${this.role}, code=${code}, signal=${signal}): ${this.stderrLines.slice(-5).join(' | ')}`)
      for (const [, waiter] of this.pending) {
        clearTimeout(waiter.timer)
        waiter.reject(err)
      }
      this.pending.clear()
    })

    this.rl = createInterface({ input: this.proc.stdout, crlfDelay: Infinity })
    this.rl.on('line', line => {
      const trimmed = line.trim()
      if (!trimmed) return
      let msg
      try {
        msg = JSON.parse(trimmed)
      } catch {
        return
      }
      if (msg.id != null && this.pending.has(msg.id)) {
        const waiter = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        clearTimeout(waiter.timer)
        if (msg.error) {
          waiter.reject(new Error(`JSON-RPC error ${msg.error.code}: ${msg.error.message}`))
        } else {
          waiter.resolve(msg.result)
        }
      }
    })

    const init = await this.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: `i2p-benchmark-${this.role}`, version: '1.0.0' }
    })
    this.serverInfo = init.serverInfo ?? null
    this.protocolVersion = init.protocolVersion ?? null
    this.notify('notifications/initialized', {})
    return init
  }

  notify(method, params = {}) {
    if (!this.proc || !this.proc.stdin.writable) throw new Error('MCP_NOT_CONNECTED')
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n')
  }

  request(method, params = {}, timeoutMs = this.timeoutMs) {
    if (!this.proc || !this.proc.stdin.writable) {
      return Promise.reject(new Error('MCP_NOT_CONNECTED'))
    }
    const id = this.nextId++
    return new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        rejectPromise(new Error(`MCP_TIMEOUT role=${this.role} method=${method} after ${timeoutMs}ms`))
      }, timeoutMs)
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer })
      this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }

  async ping() {
    return this.request('ping', {})
  }

  async listTools() {
    const res = await this.request('tools/list', {})
    return res.tools ?? []
  }

  async callTool(name, args = {}, { allowError = false, timeoutMs = this.timeoutMs } = {}) {
    const startedAt = Date.now()
    let raw
    let parsed = null
    let isError = false
    let errorMsg = null
    try {
      raw = await this.request('tools/call', { name, arguments: args }, timeoutMs)
      isError = Boolean(raw?.isError)
      const text = raw?.content?.[0]?.text ?? '{}'
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = { raw_text: text }
      }
      if (isError || parsed?.ok === false) {
        isError = true
        errorMsg = parsed?.error ?? 'MCP_TOOL_RETURNED_ERROR'
      }
    } catch (err) {
      isError = true
      errorMsg = err.message
      parsed = { ok: false, error: err.message }
    }
    const durationMs = Date.now() - startedAt
    this.callLog.push({
      role: this.role,
      tool: name,
      duration_ms: durationMs,
      ok: !isError,
      error: errorMsg,
      timestamp: new Date().toISOString()
    })
    if (isError && !allowError) {
      const err = new Error(`MCP tool ${name} failed (role=${this.role}): ${errorMsg}`)
      err.toolResult = parsed
      throw err
    }
    return { ok: !isError, isError, result: parsed, duration_ms: durationMs }
  }

  get pid() {
    return this.proc?.pid ?? null
  }

  async close() {
    if (!this.proc) return
    const proc = this.proc
    const pid = proc.pid
    this.proc = null
    for (const [, waiter] of this.pending) {
      clearTimeout(waiter.timer)
      waiter.reject(new Error(`MCP_CLIENT_CLOSED role=${this.role}`))
    }
    this.pending.clear()
    if (this.rl) {
      this.rl.close()
      this.rl = null
    }
    try {
      proc.stdin.end()
    } catch {}
    if (proc.exitCode !== null || proc.killed) return
    await new Promise(resolveExit => {
      const done = () => {
        clearTimeout(killTimer)
        resolveExit()
      }
      const killTimer = setTimeout(() => {
        killProcessTree(pid, proc)
        resolveExit()
      }, 2500)
      if (typeof killTimer.unref === 'function') killTimer.unref()
      proc.once('exit', done)
      proc.once('close', done)
    })
  }
}
