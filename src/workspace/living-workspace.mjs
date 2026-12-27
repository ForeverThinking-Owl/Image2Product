// Local loopback Living Product Workspace 2.0 HTTP Server (127.0.0.1, secret prefix, strict CSP).
// Serves zero-dependency Native WebGL 2 studio renderer + real LivingProductState, OCCT GLB meshes,
// revision history, candidate comparison, reference images, host requests, and PDF/STEP/GLB delivery.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readHead, readHistory } from '../design/store.mjs'
import { recent, bytesAt, locked } from '../design/journal.mjs'
import { meshes } from '../engineering/mesh.mjs'
import { compileDesign } from '../design/compile.mjs'
import { listAllMaterials } from '../engineering/materials.mjs'
import { dimensionLimits } from '../design/intent.mjs'
import { listCandidates,saveDraft,saveIntent,loadCandidate, loadMeta, saveMeta, saveCandidate, loadDecisions, saveDecisions } from '../design/state.mjs'
import { checkDraftVersion, assertExpectedRevision } from '../design/guards.mjs'
import { computeDraftDigest, extractAllFeaturesByPart } from '../design/local-edit.mjs'
import { buildAssemblyIncremental } from '../engineering/part-cache.mjs'

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN'
}

const ASSETS_DIR = fileURLToPath(new URL('./assets/', import.meta.url))
const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.json': 'application/json',
  '.f32': 'application/octet-stream'
}

export async function startLivingWorkspaceServer({ agentRuntime, runsRoot, commit, timeout = 1800000 } = {}) {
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
        if (name.startsWith('assets/')) {
          const file = name.slice('assets/'.length)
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
          const requested = new URL(req.url, origin).searchParams.get('revision')
          const item = (await readHistory(head)).find(row => row.pin === (requested ?? head.doc.head))
          if (!item) return send(404, { ok: false, error: 'REVISION_NOT_FOUND' })
          if (kind === 'step' || kind === 'glb') {
            const data = await bytesAt(item, kind === 'step' ? 'outputs/assembly.step' : 'outputs/model.glb')
            return send(200, data, kind === 'step' ? 'application/step' : 'model/gltf-binary', {
              'Content-Disposition': `attachment; filename="${pid.slice(0, 8)}-R${item.row.revision}.${kind}"`
            })
          }
          if (kind === 'pdf') {
            const exp = await agentRuntime.callTool('export_pdf_package', { project_id: pid, export_revision_sha256: item.pin })
            if (!exp.ok || !existsSync(exp.pdf_path)) return send(500, { ok: false, error: 'PDF_EXPORT_FAILED' })
            const pdfBytes = await readFile(exp.pdf_path)
            return send(200, pdfBytes, 'application/pdf', {
              'Content-Disposition': `attachment; filename="product-package-${pid.slice(0, 8)}-R${item.row.revision}.pdf"`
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
        const review=(await loadMeta(head)).pending_limits?.review
        const refImages = (state.user_intent?.media_attachments ?? []).map(m => ({
          stored_name: m.stored_name,
          original_name: m.original_name,
          width_px: m.width_px,
          height_px: m.height_px,
          sha256: m.sha256,
          url: `./reference-image/${encodeURIComponent(body.project_id)}/${encodeURIComponent(m.stored_name)}`
        }))
        const featuresByPart = activeCandidateFull
          ? extractAllFeaturesByPart(activeCandidateFull)
          : {}
        return send(200, {
          ok: true,
          state,
          pending_limits:review,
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
            at: r.row.created,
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
          const {cand,rev,sha}=await locked(runsRoot,body.project_id,async h=>({
            cand:await loadCandidate(h,body.candidate_id),rev:h.doc.revision,sha:h.doc.head??''}))
          if (cand) {
            const compiled = compileDesign(cand.parameters)
            const inc = await buildAssemblyIncremental(compiled)
            return send(200, {
              ok: true,
              candidate_id:cand.candidate_id,draft_seq:cand.draft_seq??0,draft_digest:computeDraftDigest(cand),
              revision:rev,revision_sha256:sha,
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
        const target = (await readHistory(head)).find(r => r.pin === (body.revision_sha256 ?? head.doc.head))
        if (!target) return send(404, { ok: false, error: 'REVISION_NOT_FOUND' })
        const glbBytes = await bytesAt(target, 'outputs/model.glb')
        const frozen=JSON.parse(await bytesAt(target,'design/delivery.json'))
        return send(200, { ok: true, source: 'revision:' + target.row.revision, meshes: meshes(glbBytes),
          candidate_id:frozen?.candidate_id,draft_seq:frozen?.draft_seq,draft_digest:frozen?.draft_digest,
          revision:target.row.revision,revision_sha256:target.pin,
          cmf_by_part:frozen.cmf,features_by_part:extractAllFeaturesByPart(frozen) })
      }

      if (name === 'chat') {
        const message = String(body.message ?? '').trim()
        if (!message || message.length > 8000) throw new Error('INVALID_MESSAGE')
        const request_id = randomUUID()
        await locked(runsRoot, body.project_id, async head => {
          const meta = await loadMeta(head)
          const ctx = body.selection_context ?? {}
          if ((ctx.revision_sha256 ?? '') !== (head.doc.head ?? '') ||
              (ctx.candidate_id ?? null) !== (meta.active_candidate_id ?? null)) throw new Error('STALE_SELECTION')
          if (ctx.candidate_id) {
            const cand = await loadCandidate(head, ctx.candidate_id)
            if (Number(ctx.draft_seq) !== Number(cand.draft_seq ?? 0) ||
                (ctx.draft_digest && ctx.draft_digest !== computeDraftDigest(cand))) throw new Error('STALE_SELECTION')
          }
          const item = { request_id, message, selection_context: ctx, created_at: new Date().toISOString() }
          await saveMeta(head, { ...meta, workspace_messages: [...(meta.workspace_messages ?? []), item] })
        })
        return send(200, { ok: true, request_id })
      }

      if (name === 'select-candidate') {
        await locked(runsRoot, body.project_id, async head => {
          const meta = await loadMeta(head)
          assertExpectedRevision(head,body.expected_revision,body.expected_revision_sha256)
          const cand=await loadCandidate(head,body.candidate_id)
          if (!Number.isSafeInteger(body.expected_revision) || typeof body.expected_revision_sha256!=='string' ||
              body.expected_draft_digest!==computeDraftDigest(cand) || body.expected_draft_seq!==(cand.draft_seq??0) ||
              (meta.active_candidate_id??null)!==body.previous_candidate_id) throw Error('STALE_CANDIDATE')
          await saveMeta(head, { ...meta, active_candidate_id: body.candidate_id })
        })
        return send(200, { ok: true, state: await agentRuntime.enrichState(body.project_id) })
      }

      if (name === 'update-param') {
        const runId = `ws-${randomUUID().slice(0, 6)}`
        const changed=await agentRuntime.callTool('update_parameter', {
          project_id: body.project_id,
          candidate_id: body.candidate_id,
          request_id: `${runId}-u`,
          changes: body.changes,
          expected_draft_seq: body.expected_draft_seq,
          expected_draft_digest: body.expected_draft_digest,
          actor: 'workspace_user'
        })
        if (!changed.ok || changed.blocked) return send(409,{...changed,ok:false})
        const guard={expected_draft_seq:changed.draft_seq,expected_draft_digest:changed.draft_digest}
        const built=await agentRuntime.callTool('construct_geometry', { ...guard, project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-g` })
        if (!built.ok || built.geometry?.status!=='PASS') return send(409,{ok:false,error:'GEOMETRY_NOT_VERIFIED'})
        await agentRuntime.callTool('run_engineering_check', { ...guard, project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-e` })
        return send(200, { ok: true, draft: true, state: await agentRuntime.enrichState(body.project_id) })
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
          actor: 'workspace_user',
          incremental_rebuild: body.incremental_rebuild !== false,
          auto_commit: false
        })
        const st = await agentRuntime.enrichState(body.project_id)
        const candFull = st.active_candidate?.candidate_id
          ? await locked(runsRoot, body.project_id, h => loadCandidate(h, st.active_candidate.candidate_id)).catch(() => null)
          : null
        let liveMeshes = null
        if (resEdit.ok && resEdit.rebuild_required && candFull) {
          const compiled = compileDesign(candFull.parameters)
          const inc = await buildAssemblyIncremental(compiled)
          liveMeshes = inc.triangles_by_part
        }
        return send(resEdit.ok ? 200 : 409, {
          ...resEdit,
          state: st,
          active_candidate_full: candFull,
          features_by_part: candFull ? extractAllFeaturesByPart(candFull) : {},
          ...(liveMeshes ? { meshes: liveMeshes } : {}),
          total_roundtrip_ms: +(performance.now() - t0).toFixed(2)
        })
      }

      if (name === 'review-limits') {
        const applied=await locked(runsRoot,body.project_id,async head=>{
          const meta=await loadMeta(head)
          const pending=meta.pending_limits
          if (!pending || pending.review.id!==body.review_id || typeof body.accept!=='boolean') throw Error('STALE_LIMIT_REVIEW')
          const {review,intent}=pending
          if (body.accept) {
            const candidates=await listCandidates(head)
            if (review.revision!==head.doc.revision || candidates.length!==review.affected.length ||
                candidates.some(c=>!review.affected.some(a=>a.id===c.candidate_id && a.seq===(c.draft_seq??0) &&
                  a.digest===computeDraftDigest(c)))) throw Error('STALE_LIMIT_REVIEW')
            const decisions=await loadDecisions(head)
            for (const d of decisions.pending) if (d.status==='OPEN' && d.kind==='COMMIT_REVISION_APPROVAL') d.status='SUPERSEDED'
            await saveDecisions(head,decisions)
            for(const c of candidates){
              c.dimension_limits=dimensionLimits(intent)
              await saveDraft(head,c)
            }
            await saveIntent(head,intent)
          }
          meta.limit_history=[...(meta.limit_history??[]),{...review,accepted:body.accept,at:new Date().toISOString()}]
          delete meta.pending_limits
          await saveMeta(head,meta)
          return body.accept
        })
        return send(200,{ok:true,applied})
      }

      if (name === 'reject-draft') {
        await locked(runsRoot,body.project_id,async head=>{
          const cand=await loadCandidate(head,body.candidate_id)
          const decisions=await loadDecisions(head)
          const decision=decisions.pending.find(d=>d.status==='OPEN' && d.decision_id===body.decision_id &&
            d.candidate_id===body.candidate_id && d.preview_sha256===body.preview_sha256)
          if (!decision || cand.pending_proposal?.preview_sha256!==body.preview_sha256) throw Error('STALE_PROPOSAL')
          decision.status='REJECTED'
          cand.pending_proposal=null
          cand.status='EXPLORING'
          await saveCandidate(head,cand)
          await saveDecisions(head,decisions)
        })
        return send(200,{ok:true,rejected:true})
      }

      if (name === 'preview-draft' || name === 'commit-draft') {
        const st = await agentRuntime.enrichState(body.project_id)
        const cid = st.active_candidate?.candidate_id
        if (!cid || cid !== body.candidate_id) throw new Error('STALE_CANDIDATE')
        const {expected_draft_seq,expected_draft_digest,expected_revision,expected_revision_sha256}=body
        const guard={expected_draft_seq,expected_draft_digest,expected_revision,expected_revision_sha256}
        await locked(runsRoot,body.project_id,async h=>{
          if (!Number.isInteger(expected_revision)||typeof expected_revision_sha256!=='string') throw Error('MESH_VERSION_REQUIRED')
          assertExpectedRevision(h,expected_revision,expected_revision_sha256)
          await checkDraftVersion(h,await loadCandidate(h,cid),expected_draft_seq,expected_draft_digest)
        })
        const ask = (tool, extra = {}) => agentRuntime.callTool(tool, { project_id: body.project_id,
          candidate_id: cid, request_id: 'ws-' + randomUUID(), ...guard, ...extra })
        if (name === 'preview-draft') {
          const geometry = await ask('construct_geometry')
          if (!geometry.ok || geometry.geometry?.status !== 'PASS') return send(409, { ok: false, error: 'GEOMETRY_NOT_VERIFIED' })
          const eng = await ask('run_engineering_check')
          const proposal = await ask('propose_revision')
          return send(proposal.ok ? 200 : 409, { ...proposal, engineering_status: eng.overall_status, bounds_mm: geometry.geometry.bounds_mm })
        }
        if (!body.decision_id || !body.preview_sha256 || body.confirmed !== true) throw new Error('HUMAN_APPROVAL_REQUIRED')
        const committed = await commit({ ...guard,project_id:body.project_id, candidate_id:cid, request_id:'ws-'+randomUUID(), preview_sha256: body.preview_sha256,
          authorization: { approved: true, actor: 'workspace_user', decision_ref: body.decision_id } })
        if (!committed.ok) return send(409, committed)
        return send(200, { ok: true, commit: committed, state: await agentRuntime.enrichState(body.project_id) })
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
