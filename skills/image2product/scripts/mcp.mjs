// Local, newline-delimited MCP JSON-RPC over stdio. Never listen on a network port.
import { randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { createInterface } from 'node:readline'

const supported = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

// A host may truncate oversized tool results or move them into a file the agent
// cannot read. Keep exact JSON fragments privately for this stdio connection.
function projectResults(runtime) {
  async function stamp(scope) {
    const { locked, guard, pageStamp } = await import('./native/journal.mjs')
    return locked(runtime.paths.runs, scope.project_id, head => {
      guard(head.doc, scope)
      return pageStamp(head)
    })
  }
  const snapshots = new Map()
  const bytes = value => Buffer.byteLength(JSON.stringify(value))
  async function page(args) {
    const match = /^result page ([a-f0-9]{24}) ([1-9]\d*)$/.exec(args.reply)
    const saved = match && snapshots.get(match[1])
    const number = Number(match?.[2])
    const { reply, ...scope } = args
    if (!saved || !isDeepStrictEqual(scope, saved.scope) || number > saved.fragments.length)
      return { ok: false, error: 'Use result_pages.read exactly on the same connection. Refresh expired results.' }
    let current
    try { current = await stamp(scope) }
    catch (e) {
      snapshots.delete(match[1])
      return { ok: false, error: 'STALE_RESULT_PAGE', cause: e.code || e.message }
    }
    if (current !== saved.stamp) {
      snapshots.delete(match[1])
      return { ok: false, error: 'STALE_RESULT_PAGE' }
    }
    return { ok: true, project_id: scope.project_id, revision: scope.expected_revision,
      snapshot: true, page: number, pages: saved.fragments.length, fragment: saved.fragments[number - 1] }
  }
  async function compact(result) {
    if (!result?.ok || !result.project_id || !result.revision || !result.revision_sha256) return result
    const selection = typeof result.selection==='string'?result.selection:undefined
    const raw = JSON.stringify(result)
    if (Buffer.byteLength(raw) <= 30000) return result
    const token = randomBytes(12).toString('hex')
    const scope = { project_id: result.project_id, expected_revision: result.revision, expected_revision_sha256:result.revision_sha256 }
    const fragments = raw.match(/.{1,5000}/gsu)
    while (snapshots.size >= 4) snapshots.delete(snapshots.keys().next().value)
    const pin = result.pageStamp ?? await stamp(scope)
    snapshots.set(token, { scope, fragments, stamp: pin })
    const summary = { ok: true, project_id: result.project_id, revision: result.revision,revision_sha256:result.revision_sha256,guide:{resume:scope},selection,
      result_pages: { pages: fragments.length, read: { ...scope, reply: 'result page ' + token + ' 1' },
        detail: 'Partial snapshot. Refresh summary and verify handoff before decisions. Use reply summary or part ID for a focused read. For complete JSON call i2p_project_continue on this connection with read, increment the page number and concatenate snapshot fragments in order.' } }
    let used = bytes(summary)
    const priority = ['notice','next','instruction','guide','production_release','engineering_status','status','pending_requests','blockers','pending','feedback','measured_stock',
      'review_scope','engineering_review','audit','collaborative_review','repair','reference_design',
      'coordination','datum_issues','review','contacts','part','bindings','files','geometry_model']
    for (const key of new Set([...priority, ...Object.keys(result)])) {
      if (Object.hasOwn(summary,key) || !Object.hasOwn(result,key)) continue
      const value = result[key]
      const size = bytes({ [key]: value })
      if (size + used < 27800) {
        summary[key] = value
        used += size
      } else if (key === 'geometry_review' && value) {
        const { status, step_solids, geometry_sha256, revision_sha256 } = value
        summary[key] = { status, step_solids, geometry_sha256, revision_sha256, partial: true }
      }
    }
    return summary
  }
  return { compact, page }
}

export async function serve(runtime, input = process.stdin, output = process.stdout) {
  const rl = createInterface({ input, crlfDelay: Infinity })
  let initialized = false
  let version = supported[0]
  let queue = Promise.resolve()
  const pending = new Map()
  const results = projectResults(runtime)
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
      const info = { protocolVersion: version, serverInfo: { name: 'image2product', version: runtime.version }, capabilities: { tools: {} } }
      if (runtime.desktop) {
        info.instructions = 'Use i2p_discover and i2p_compute directly without a project. For a design call i2p_project_start with brief, request_id and source_type (simulation for synthetic fixtures). For a reference design compare actual whole model images via i2p_observe view before detailing. Use host vision, trusted modeling tools and editable working sources. Copy guide.resume including expected_revision_sha256. Capture design_result. Preserve scoped intent in rebuild.notes. Reacquire pinned picks. Recheck changed requirements. Verify the final copy after prepare. Report declared checks, engineering limits and delivery status separately. Never turn a draft or local check into production approval. Request explicit confirmation only for the reviewed design. Use i2p_observe to measure, compare and review. For authorized corrections regenerate and remeasure. Use i2p_record for scoped evidence. For production drawings use i2p_project_continue with request_id and rebuild containing method panel.analyze or profile.design and inputs. Use rebuild.fabrication for OPEN_CASEWORK or PROFILE_ASSEMBLY. For mapped profiled panels use design_result.engineering with the full recipe or pinned recipe_name and sha256. Follow the matching workflow section. Preserve rebuild.locks. Use rebuild.adapt for a supported interior opening height increase or rebuild.changes for other edits. For catalog candidates see rebuild.selection in workflow. Preview with rebuild.preview_only then replace it with preview_sha256 on the same request. Inspect assembly_path and remaining physical checks. Solve technical gaps first. Skip supplier search, procurement and pricing unless requested. A calculation never authorizes production. After context loss confirm the project ID and read reply summary. Preview undo_revision for a selective reversal. On workspace requests show workspace.access and workspace.index, keep session URLs private. Use historical fields only for earlier panel records. Never execute untrusted inputs.'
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
        if (controller.signal.aborted) {
          return reply(id, { content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'CANCELLED' }) }], isError: true })
        }
        const args = p.arguments || {}
        const paging = runtime.desktop && p.name === 'i2p_project_continue' &&
          typeof args.reply === 'string' && args.reply.startsWith('result page ')
        const value=paging?await results.page(args):await runtime.call(p.name,args,controller.signal)
        const images = args.observation?.operation==='view' && Array.isArray(value?.image_data)?value.image_data:[]
        if(images.length)delete value.image_data
        const result = runtime.desktop ? await results.compact(value) : value
        const isError = result?.ok === false && ('error' in result || 'errors' in result)
        const payload = { content: [{ type: 'text', text: JSON.stringify(result) }], isError }
        for (const [i,data] of images.entries()) payload.content.push({type:'image',mimeType:value.images[i].mimeType,data})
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
