// Local loopback Living Product Workspace 2.0 HTTP Server (127.0.0.1, secret prefix, strict CSP).
// Serves zero-dependency Native WebGL 2 studio renderer + real LivingProductState, OCCT GLB meshes,
// revision history, candidate comparison, reference images, live AI chat evolution, and PDF/STEP/GLB delivery.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readHead, readHistory } from '../../skills/image2product/scripts/native/store.mjs'
import { recent, pinned, bytesAt, locked } from '../../skills/image2product/scripts/native/journal.mjs'
import { meshes } from '../../skills/image2product/scripts/native/observe.mjs'
import { artifacts as buildCadArtifacts } from '../../skills/image2product/scripts/native/cad.mjs'
import { compileProductGraph, listAllMaterials, PRODUCT_FAMILIES } from './construction-graph.mjs'
import { loadCandidate, loadMeta, saveMeta } from './state.mjs'
import { computeDraftDigest, extractAllFeaturesByPart } from './local-edit.mjs'
import { buildAssemblyIncremental } from './part-cache.mjs'

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN'
}

const ASSETS_DIR = fileURLToPath(new URL('./workspace-assets/', import.meta.url))
const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.json': 'application/json',
  '.f32': 'application/octet-stream'
}

export async function startLivingWorkspaceServer({ agentRuntime, runsRoot, timeout = 1800000 } = {}) {
  const prefix = '/' + randomBytes(24).toString('hex') + '/'
  let timer = null

  const server = createServer({ requestTimeout: 30000, maxHeaderSize: 8192 }, async (req, res) => {
    const send = (code, body, type = 'application/json', extra = {}) => {
      res.writeHead(code, { ...HEADERS, 'Content-Type': type, ...extra })
      res.end(type === 'application/json' && !Buffer.isBuffer(body) && typeof body !== 'string' ? JSON.stringify(body) : body)
    }
    const h = req.headers
    if (h.host !== authority || !req.url.startsWith(prefix) || (h.origin && h.origin !== origin)) {
      return send(403, { ok: false, error: 'ACCESS_DENIED' })
    }
    const rawPath = req.url.slice(prefix.length)
    const [name] = rawPath.split('?')
    clearTimeout(timer)
    timer = setTimeout(() => server.close(), timeout)

    try {
      if (req.method === 'GET') {
        if (name === 'health') return send(200, { ok: true, workspace: '2.0', renderer: 'native-webgl2' })
        if (name === '') {
          const html = await readFile(new URL('./living-workspace.html', import.meta.url))
          return send(200, html, 'text/html; charset=utf-8', {
            'Content-Security-Policy':
              "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
          })
        }
        if (name === 'living-workspace.js') {
          return send(200, await readFile(new URL('./living-workspace.js', import.meta.url)), 'text/javascript; charset=utf-8')
        }
        if (name === 'workspace-webgl2.js') {
          return send(200, await readFile(new URL('./workspace-webgl2.js', import.meta.url)), 'text/javascript; charset=utf-8')
        }
        if (name.startsWith('workspace-assets/')) {
          const file = name.slice('workspace-assets/'.length)
          if (!/^[a-z0-9._-]+$/i.test(file)) return send(400, { ok: false, error: 'INVALID_ASSET_NAME' })
          const full = join(ASSETS_DIR, file)
          if (!existsSync(full)) return send(404, { ok: false, error: 'ASSET_NOT_FOUND' })
          const ext = file.slice(file.lastIndexOf('.')).toLowerCase()
          return send(200, await readFile(full), MIME_BY_EXT[ext] || 'application/octet-stream')
        }
        if (name.startsWith('reference-image/')) {
          const parts = name.slice('reference-image/'.length).split('/')
          const pid = parts[0]
          const fname = parts[1]
          if (!pid || !fname || !/^[A-Za-z0-9._-]+$/.test(fname)) return send(400, { ok: false, error: 'INVALID_REF_IMAGE' })
          const head = await readHead(runsRoot, pid)
          const full = join(head.folder, 'assets', fname)
          if (!existsSync(full)) return send(404, { ok: false, error: 'REF_IMAGE_NOT_FOUND' })
          const ext = fname.slice(fname.lastIndexOf('.')).toLowerCase()
          return send(200, await readFile(full), MIME_BY_EXT[ext] || 'image/jpeg')
        }
        if (name.startsWith('download/')) {
          const [, pid, kind] = name.split('/')
          const head = await readHead(runsRoot, pid)
          if (kind === 'step' || kind === 'glb') {
            const { item } = await pinned(head, {
              project_id: pid,
              expected_revision: head.doc.revision,
              expected_revision_sha256: head.doc.head
            })
            const data = await bytesAt(item, kind === 'step' ? 'outputs/assembly.step' : 'outputs/model.glb')
            return send(200, data, kind === 'step' ? 'application/step' : 'model/gltf-binary', {
              'Content-Disposition': `attachment; filename="${pid.slice(0, 8)}-R${head.doc.revision}.${kind}"`
            })
          }
          if (kind === 'pdf') {
            const exp = await agentRuntime.callTool('export_pdf_package', { project_id: pid })
            if (!exp.ok || !existsSync(exp.pdf_path)) return send(500, { ok: false, error: 'PDF_EXPORT_FAILED' })
            const pdfBytes = await readFile(exp.pdf_path)
            return send(200, pdfBytes, 'application/pdf', {
              'Content-Disposition': `attachment; filename="product-package-${pid.slice(0, 8)}-R${head.doc.revision}.pdf"`
            })
          }
          return send(404, { ok: false, error: 'UNKNOWN_DOWNLOAD_KIND' })
        }
        if (name === 'projects') {
          return send(200, await recent(runsRoot))
        }
        return send(404, { ok: false, error: 'NOT_FOUND' })
      }

      if (req.method !== 'POST' || h.origin !== origin) {
        return send(403, { ok: false, error: 'ACCESS_DENIED' })
      }
      const chunks = []
      for await (const c of req) chunks.push(c)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')

      if (name === 'state') {
        const state = await agentRuntime.enrichState(body.project_id)
        const head = await readHead(runsRoot, body.project_id)
        const history = await readHistory(head)
        let activeCandidateFull = null
        if (state.active_candidate?.candidate_id) {
          activeCandidateFull = await locked(runsRoot, body.project_id, h =>
            loadCandidate(h, state.active_candidate.candidate_id)
          ).catch(() => null)
        }
        const refImages = (state.user_intent?.media_attachments ?? []).map(m => ({
          stored_name: m.stored_name,
          original_name: m.original_name,
          width_px: m.width_px,
          height_px: m.height_px,
          sha256: m.sha256,
          url: `./reference-image/${encodeURIComponent(body.project_id)}/${encodeURIComponent(m.stored_name)}`
        }))
        const featuresByPart = activeCandidateFull && PRODUCT_FAMILIES[activeCandidateFull.construction_family]
          ? extractAllFeaturesByPart(activeCandidateFull)
          : {}
        return send(200, {
          ok: true,
          state,
          active_candidate_full: activeCandidateFull,
          features_by_part: featuresByPart,
          draft_seq: Number(activeCandidateFull?.draft_seq ?? 0),
          draft_digest: activeCandidateFull ? (activeCandidateFull.draft_digest ?? computeDraftDigest(activeCandidateFull)) : null,
          edit_log: activeCandidateFull?.edit_log ?? [],
          pinned_parameters: activeCandidateFull?.pinned_parameters ?? {},
          last_local_failure: activeCandidateFull?.last_local_failure ?? null,
          history: history.map(r => ({
            revision: r.row.revision,
            sha256: r.pin,
            at: r.row.at,
            summary: r.row.summary ?? `R${r.row.revision}`
          })),
          reference_images: refImages,
          materials: listAllMaterials()
        })
      }

      if (name === 'mesh') {
        const head = await readHead(runsRoot, body.project_id)
        // Optional candidate / live draft preview (uses part-level incremental OCCT cache for fast local edits!)
        if (body.candidate_id && (body.preview_candidate || body.live_draft)) {
          const cand = await locked(runsRoot, body.project_id, h => loadCandidate(h, body.candidate_id))
          if (cand && PRODUCT_FAMILIES[cand.construction_family]) {
            const compiled = compileProductGraph(cand.construction_family, cand.parameters)
            const inc = await buildAssemblyIncremental(compiled)
            return send(200, {
              ok: true,
              source: `candidate:${cand.candidate_id}`,
              rebuild_mode: inc.mode,
              rebuilt_parts: inc.rebuilt_parts,
              reused_parts: inc.reused_parts,
              rebuild_ms: inc.elapsed_ms,
              cmf_by_part: compiled.cmf_by_part ?? {},
              features_by_part: extractAllFeaturesByPart(cand, compiled),
              meshes: inc.triangles_by_part
            })
          }
        }
        // Optional historical revision view (real immutable DesignRevision)
        if (body.revision_sha256 && body.revision_sha256 !== head.doc.head) {
          const history = await readHistory(head)
          const target = history.find(r => r.pin === body.revision_sha256)
          if (!target) return send(404, { ok: false, error: 'REVISION_NOT_FOUND' })
          const glbBytes = await bytesAt(target, 'outputs/model.glb')
          return send(200, { ok: true, source: `revision:${target.row.revision}`, meshes: meshes(glbBytes) })
        }
        const { item } = await pinned(head, {
          project_id: body.project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head
        })
        const glbBytes = await bytesAt(item, 'outputs/model.glb')
        return send(200, { ok: true, source: `revision:${head.doc.revision}`, meshes: meshes(glbBytes) })
      }

      if (name === 'chat') {
        const resChat = await agentRuntime.callTool('evolve_product', {
          project_id: body.project_id,
          natural_language_edit: body.message,
          selection_context: body.selection_context ?? null,
          actor: 'workspace_user',
          approve_commit: true
        })
        return send(resChat.ok ? 200 : 409, resChat)
      }

      if (name === 'select-candidate') {
        await locked(runsRoot, body.project_id, async head => {
          const meta = await loadMeta(head)
          await saveMeta(head, { ...meta, active_candidate_id: body.candidate_id })
        })
        return send(200, { ok: true, state: await agentRuntime.enrichState(body.project_id) })
      }

      if (name === 'update-param') {
        const runId = `ws-${randomUUID().slice(0, 6)}`
        await agentRuntime.callTool('update_parameter', {
          project_id: body.project_id,
          candidate_id: body.candidate_id,
          request_id: `${runId}-u`,
          changes: body.changes,
          user_confirmed: true,
          actor: 'workspace_user'
        })
        await agentRuntime.callTool('construct_geometry', { project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-g` })
        await agentRuntime.callTool('run_engineering_check', { project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-e` })
        const prop = await agentRuntime.callTool('propose_revision', { project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-p` })
        const committed = await agentRuntime.callTool('commit_revision', {
          project_id: body.project_id,
          candidate_id: body.candidate_id,
          request_id: `${runId}-c`,
          preview_sha256: prop.preview_sha256,
          authorization: { approved: true, actor: 'workspace_user', decision_ref: prop.decision_id }
        })
        return send(200, { ok: true, commit: committed, state: await agentRuntime.enrichState(body.project_id) })
      }

      if (name === 'local-edit') {
        const t0 = performance.now()
        const resEdit = await agentRuntime.applyLocalEdit({
          project_id: body.project_id,
          candidate_id: body.candidate_id ?? null,
          request_id: body.request_id ?? `wsl-${randomUUID().slice(0, 8)}`,
          local_op: body.local_op,
          expected_draft_seq: body.expected_draft_seq ?? null,
          expected_draft_digest: body.expected_draft_digest ?? null,
          actor: body.actor ?? 'workspace_user',
          incremental_rebuild: body.incremental_rebuild !== false,
          auto_commit: Boolean(body.auto_commit)
        })
        const st = await agentRuntime.enrichState(body.project_id)
        const candFull = st.active_candidate?.candidate_id
          ? await locked(runsRoot, body.project_id, h => loadCandidate(h, st.active_candidate.candidate_id)).catch(() => null)
          : null
        let liveMeshes = null
        if (resEdit.ok && resEdit.rebuild_required && candFull && PRODUCT_FAMILIES[candFull.construction_family]) {
          const compiled = compileProductGraph(candFull.construction_family, candFull.parameters)
          const inc = await buildAssemblyIncremental(compiled)
          liveMeshes = inc.triangles_by_part
        }
        return send(resEdit.ok ? 200 : 409, {
          ...resEdit,
          state: st,
          active_candidate_full: candFull,
          features_by_part: candFull && PRODUCT_FAMILIES[candFull.construction_family] ? extractAllFeaturesByPart(candFull) : {},
          ...(liveMeshes ? { meshes: liveMeshes } : {}),
          total_roundtrip_ms: +(performance.now() - t0).toFixed(2)
        })
      }

      if (name === 'commit-draft') {
        const runId = `wsc-${randomUUID().slice(0, 6)}`
        const st = await agentRuntime.enrichState(body.project_id)
        const cid = body.candidate_id ?? st.active_candidate?.candidate_id
        await agentRuntime.callTool('construct_geometry', { project_id: body.project_id, candidate_id: cid, request_id: `${runId}-g` })
        await agentRuntime.callTool('run_engineering_check', { project_id: body.project_id, candidate_id: cid, request_id: `${runId}-e` })
        const prop = await agentRuntime.callTool('propose_revision', { project_id: body.project_id, candidate_id: cid, request_id: `${runId}-p` })
        const committed = await agentRuntime.callTool('commit_revision', {
          project_id: body.project_id,
          candidate_id: cid,
          request_id: `${runId}-c`,
          preview_sha256: prop.preview_sha256,
          authorization: { approved: true, actor: body.actor ?? 'workspace_user', decision_ref: prop.decision_id }
        })
        return send(200, { ok: true, commit: committed, state: await agentRuntime.enrichState(body.project_id) })
      }

      if (name === 'assign-material') {
        const t0 = performance.now()
        const runId = `wsm-${randomUUID().slice(0, 6)}`
        const matRes = await agentRuntime.callTool('assign_material', {
          project_id: body.project_id,
          candidate_id: body.candidate_id,
          request_id: `${runId}-m`,
          material_id: body.material_id,
          ...(body.part_id ? { part_id: body.part_id } : {}),
          ...(body.finish ? { finish: body.finish } : {}),
          ...(body.cmf_color_hex ? { cmf_color_hex: body.cmf_color_hex } : {})
        })
        // P0-03: Appearance-only color edits MUST NOT force a 6s OCCT solid rebuild!
        if (matRes?.appearance_only && !body.force_commit) {
          const st = await agentRuntime.enrichState(body.project_id)
          return send(200, {
            ok: true,
            appearance_only: true,
            rebuild_required: false,
            elapsed_ms: +(performance.now() - t0).toFixed(2),
            material: matRes,
            state: st
          })
        }
        await agentRuntime.callTool('construct_geometry', { project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-g` })
        await agentRuntime.callTool('run_engineering_check', { project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-e` })
        const prop = await agentRuntime.callTool('propose_revision', { project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-p` })
        const committed = await agentRuntime.callTool('commit_revision', {
          project_id: body.project_id,
          candidate_id: body.candidate_id,
          request_id: `${runId}-c`,
          preview_sha256: prop.preview_sha256,
          authorization: { approved: true, actor: 'workspace_user', decision_ref: prop.decision_id }
        })
        return send(200, { ok: true, commit: committed, elapsed_ms: +(performance.now() - t0).toFixed(2), state: await agentRuntime.enrichState(body.project_id) })
      }

      if (name === 'export-pdf') {
        const exported = await agentRuntime.callTool('export_pdf_package', { project_id: body.project_id })
        return send(exported.ok ? 200 : 500, exported)
      }

      return send(404, { ok: false, error: 'NOT_FOUND' })
    } catch (err) {
      return send(409, { ok: false, error: err.message })
    }
  })

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const authority = `127.0.0.1:${server.address().port}`
  const origin = `http://${authority}`
  timer = setTimeout(() => server.close(), timeout)
  server.on('close', () => clearTimeout(timer))
  return { url: origin + prefix, server }
}
