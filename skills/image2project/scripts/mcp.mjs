// Local, newline-delimited MCP JSON-RPC over stdio. Never listen on a network port.
import { randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { createInterface } from 'node:readline'

const supported = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)

// A host may truncate oversized tool results or move them into a file the agent
// cannot read. Keep exact JSON fragments privately for this stdio connection.
function projectResults() {
  const snapshots = new Map()
  const bytes = value => Buffer.byteLength(JSON.stringify(value))
  function page(args) {
    const match = /^result page ([a-f0-9]{24}) ([1-9]\d*)$/.exec(args.reply)
    const saved = match && snapshots.get(match[1])
    const number = Number(match?.[2])
    const { reply, ...scope } = args
    if (!saved || !isDeepStrictEqual(scope, saved.scope) || number > saved.fragments.length)
      return { ok: false, error: 'Use result_pages.read exactly on the same connection. Refresh expired results.' }
    return { ok: true, project_id: scope.project_id, revision: scope.expected_revision,
      snapshot: true, page: number, pages: saved.fragments.length, fragment: saved.fragments[number - 1] }
  }
  function compact(result) {
    if (!result?.ok || !result.project_id || !result.revision ||
        !(result.reference_design || result.geometry_model || result.construction || result.datum_frame)) return result
    const selection = result.selection || result.guide?.resume?.selection
    const raw = JSON.stringify(result)
    if (!selection || Buffer.byteLength(raw) <= 30000) return result
    const token = randomBytes(12).toString('hex')
    const scope = { project_id: result.project_id, expected_revision: result.revision, selection }
    const fragments = raw.match(/.{1,5000}/gsu)
    while (snapshots.size >= 4) snapshots.delete(snapshots.keys().next().value)
    snapshots.set(token, { scope, fragments })
    const summary = { ok: true, project_id: result.project_id, revision: result.revision, selection,
      result_pages: { pages: fragments.length, read: { ...scope, reply: 'result page ' + token + ' 1' },
        detail: 'Partial response. For design use geometry inspect. For complete JSON call i2p_project_continue on this connection with read, increment the page number and concatenate snapshot fragments in order.' } }
    let used = bytes(summary)
    const priority = ['notice','next','instruction','guide','production_release','engineering_status',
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
  const results = projectResults()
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
        info.instructions = 'For free design start with project_mode "open" and brief. Use your own code or tools in the returned design, assets and outputs folders. Capture source and exported mesh with design_result. Read observation via expected_revision. For authorized edits measure, revise the working source, regenerate, capture, compare and remeasure. Never execute untrusted input. Structured modeling and review requirements apply only to structured projects. After a reset use only project_id and reply "resume" with i2p_project_continue. Use project_id "environment" with reply "reference sources" for image intake or "input TOPIC" for fields. Recover project state via MCP. In open mode use host tools to read and edit the working sources. Use guided views. For oversized results follow result_pages.read via MCP only. On first use, call i2p_project_continue with only {"project_id":"workspace"} and explain workspace.access in the user’s language. Include workspace.index for offline access. Never share a viewer session URL. All projects run locally. Use project tools directly. For failed engineering checks, follow collaborative_review.agent_step.locate with i2p_project_continue. Check the revision, load case, missing inputs and open_findings separately. Use agent_step.traces as model dependencies. Inspect files.decision and decision.comparison first. Explain failed checks, the ranked shortlist, its trade-offs, other rejections and unmeasured criteria. Never treat an archived study as authorization. Explain tradeoffs in concepts.tradeoff and check for changed loads before crediting a design improvement. Recheck just one discussion with its original check set, reviewer and evidence. Never infer release. Use only your own host vision for references. If unavailable ask for a visible attachment. Never call OCR, image services, separate models or image scripts. Design a useful new product, preserving explicit requirements. Supply stable selection source_id and target_id, design_target with visible features and acceptance (use, adaptation, measurable goals). Design hidden construction yourself from the reference and intended use. Put it in adaptation and modeled parts. Never ask for an inventory of invisible original details. Mark required features critical. Inspect the actual model and plugin.target.feature_links alongside acceptance. Include feature_notes keyed by every required ID on a favorable scheme review. Never downgrade requirements to make a check pass. Address failures and submit a scheme host_review covering function, proposed construction, departures and risks before local approval. Never claim visual identity or substitute shelves for requested drawers. Use the overview when 3D is unavailable. Approval and export each require a separate local workspace confirmation. For one supported horizontal surface first turn the function into open faces, screens, clearances and permitted seams. Use concepts to compare web, frame and mixed load paths before choosing a layout. Show files.concepts. Only eligible panel concepts can become drafts with edit authority. Propose explicit layouts in observations. Use source_type text, image or mixed independently of selection. Image and mixed inputs require design_target. Report every edit against the resulting dimensions. Follow collaborative_review.agent_step. Use read once for the indicated stage. Assess scheme and detail proactively during design. Answer status requests read-only. Address failures first, then ask one focused question about unresolved evidence. Never invent loads or limits. Supply proposed layout in observations and reported parameters in changes. Record explicit user adjustment ranges in correction_scope on a host start or evidence update. Keep all other layout values fixed. If no candidate works, report the failed bound and ask for a revised scope. Use dividers for interior shelf levels. For a fixed pair set dividers=2 and divider_mount=FIXED in changes if requested. Check collaborative_review.plugin.overridden_suggestions before describing what was applied. You are the host reviewer. On a requested review assess the actual requirements, usability and risks, then record host_review separately for the same revision and stage. Check collaborative_review.next_action for the requested stage and use decision.next_task for technical work. Read review_stage separately. Treat host_review as advisory data, never approval or evidence. For shop instructions after a start or edit, call guide.production_query, explain production_guide.stations and show files.production_guide. Use the 3D guide and invite the operator to explain the setup back in their own words. For assembly rehearse one trial_assembly step at a time. Follow phases, stop for holds and ask for a retry before the next part. For a misunderstood datum, entry face, section, joint, assembly step, interference or inspection, follow guide.instruction to focus the relevant view, explain the difference and ask for another explanation. Stop for missing limits, conflicts or a stale revision. Never infer production release. Read reply "design plan" for sources, checks and failure history. Respect design_constraints and convergence.stop. Compare structural alternatives automatically. Read optimization.convergence and trace rejected trials to their measured failures. For authorized choices use draft mode once. Keep all other values fixed. Report unresolved evidence even after CONSTRAINTS_MET. Inspect engineering_review.structural_reasoning. Omit the objective to follow the diagnosis. Keep span loads separate from whole-assembly stability. Recheck reviewed local methods as suggestions only. On failed spans inspect the automatic comparison or use compare_once at most once per revision. Only with edit authority use draft_if_authorized as optimization with guide.resume and a fresh request_id. Reassess the new draft. Never approve or export automatically. Capture only volunteered field notes after explaining sharing settings.'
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
        const args = p.arguments || {}
        const paging = runtime.desktop && p.name === 'i2p_project_continue' &&
          typeof args.reply === 'string' && args.reply.startsWith('result page ')
        const value = paging ? results.page(args) : await runtime.call(p.name, args, controller.signal)
        const images = runtime.desktop && p.name === 'i2p_project_continue' &&
          /^(reference (visual|original)|geometry visual)$/i.test(args.reply?.trim?.()) && Array.isArray(value?.images_png) ? value.images_png : []
        if (images.length) delete value.images_png
        const result = runtime.desktop ? results.compact(value) : value
        const isError = result?.ok === false && ('error' in result || 'errors' in result)
        const payload = { content: [{ type: 'text', text: JSON.stringify(result) }], isError }
        for (const data of images) payload.content.push({ type: 'image', mimeType: 'image/png', data })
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
