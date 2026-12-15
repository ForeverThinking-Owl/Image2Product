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
  let events = Promise.resolve()
  const observe = stage => { events = events.then(() => runtime.note?.(stage)) }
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
      observe('initialized')
      const info = { protocolVersion: version, serverInfo: { name: 'image2project', version: runtime.version }, capabilities: { tools: {} } }
      if (runtime.desktop) {
        info.instructions = 'On first use, call i2p_project_continue with only {"project_id":"workspace"} and show workspace.index. This works offline. New projects use local engineering. Follow decision.next_task first. Read reply "design plan" for sources, checks and failure history. Respect design_constraints and convergence.stop. Use bounded rounds only with explicit choices. Inspect engineering_review.structural_reasoning. Omit the objective to follow the diagnosis. Keep span loads separate from whole-assembly stability. Recheck reviewed local methods as suggestions only. On failed spans use the automatic comparison or reply "optimize". When the user has authorized alternatives, use optimization.mode "draft" with those choices, guide.resume and a new request_id. Never approve or export automatically. Disclose and authorize remote use before continuing legacy cloud projects. Capture only volunteered field notes after explaining sharing settings.'
      }
      return reply(id, info)
    }
    if (method === 'ping') return reply(id, {})
    if (!initialized) return error(id, -32002, 'Initialize first')
    if (method === 'tools/list') {
      observe('listed')
      return reply(id, { tools: runtime.list() })
    }
    if (method === 'tools/call') {
      if (!isObject(params) || typeof p.name !== 'string' || (p.arguments !== undefined && !isObject(p.arguments))) {
        return error(id, -32602, 'Invalid tool call')
      }
      if (!runtime.list().some(tool => tool.name === p.name)) return error(id, -32602, 'Unknown tool: ' + p.name)
      try {
        await events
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
  await events
}
