// Local, newline-delimited MCP JSON-RPC over stdio. Never listen on a network port.
import { createInterface } from 'node:readline'

const supported = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

export async function serve(runtime, input = process.stdin, output = process.stdout) {
  const rl = createInterface({ input, crlfDelay: Infinity })
  let initialized = false
  let version = supported[0]
  let queue = Promise.resolve()
  const pending = new Map()
  const send = obj => output.write(JSON.stringify(obj) + '\n')
  const reply = (id, result) => send({ jsonrpc: '2.0', id, result })
  const error = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } })
  async function dispatch(message, controller) {
    const { id, method, params } = message
    const p = params || {}
    if (method === 'initialize') {
      if (!isObject(params) || typeof p.protocolVersion !== 'string') return error(id, -32602, 'Invalid initialization')
      version = supported.includes(p.protocolVersion) ? p.protocolVersion : supported[0]
      initialized = true
      return reply(id, { protocolVersion: version, serverInfo: { name: 'image2project', version: runtime.version }, capabilities: { tools: {} } })
    }
    if (method === 'ping') return reply(id, {})
    if (!initialized) return error(id, -32002, 'Initialize first')
    if (method === 'tools/list') return reply(id, { tools: runtime.list() })
    if (method === 'tools/call') {
      if (!isObject(params) || typeof p.name !== 'string' || (p.arguments !== undefined && !isObject(p.arguments))) {
        return error(id, -32602, 'Invalid tool call')
      }
      if (!runtime.list().some(tool => tool.name === p.name)) return error(id, -32602, 'Unknown tool: ' + p.name)
      try {
        const result = await runtime.call(p.name, p.arguments || {}, controller.signal)
        const isError = result?.ok === false && ('error' in result || 'errors' in result)
        const payload = { content: [{ type: 'text', text: JSON.stringify(result) }], isError }
        if (supported.indexOf(version) < 2 && isObject(result)) payload.structuredContent = result
        return reply(id, payload)
      } catch (e) {
        return reply(id, { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: e?.message || String(e) }) }], isError: true })
      }
    }
    return error(id, -32601, 'Method not found: ' + method)
  }
  rl.on('line', line => {
    if (line.length > 4 * 1024 * 1024) { error(null, -32600, 'Message too large'); return }
    let message
    try { message = JSON.parse(line) } catch { error(null, -32700, 'Parse error'); return }
    if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      error(message?.id ?? null, -32600, 'Invalid request'); return
    }
    if (!Object.hasOwn(message, 'id')) {
      if (message.method === 'notifications/cancelled') pending.get(message.params?.requestId)?.abort()
      return
    }
    if (!['number', 'string'].includes(typeof message.id)) { error(null, -32600, 'Invalid request id'); return }
    if (pending.has(message.id)) { error(message.id, -32600, 'Duplicate request id'); return }
    const controller = new AbortController()
    pending.set(message.id, controller)
    queue = queue.then(() => dispatch(message, controller)).catch(e => error(message.id, -32603, e?.message || String(e))).finally(() => pending.delete(message.id))
  })
  await new Promise(resolve => rl.once('close', resolve))
  await queue
}
