import {changes} from './changes.mjs'
import {effectiveRequest} from '../agent/workspace-binding.mjs'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import { reviewState,referenceBytes } from '../design/visual-review.mjs'
// Local loopback Living Product Workspace 2.0 HTTP Server (127.0.0.1, secret prefix, strict CSP).
// Serves zero-dependency Native WebGL 2 studio renderer + real LivingProductState, OCCT GLB meshes,
// revision history, candidate comparison, reference images, host requests, and PDF/STEP/GLB delivery.
import { createServer } from 'node:http'
import {formats} from '../delivery/availability.mjs'
import { once } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readHead, readHistory } from '../design/store.mjs'
import { recent, bytesAt, locked } from '../design/journal.mjs'
import { frozen,machine,zip } from '../delivery/machine.mjs'
import { meshes } from '../engineering/mesh.mjs'
import { compileDesign } from '../design/compile.mjs'
import {listProcessProfiles} from '../engineering/processes.mjs'
import { listAllMaterials,resolveAnyMaterial } from '../engineering/materials.mjs'
import { dimensionLimits } from '../design/intent.mjs'
import { effectiveGeometry,proposalMatches,checkDraftVersion,assertExpectedRevision,appendWorkLoopEntry,loadIntent,listCandidates,saveDraft,saveIntent,loadCandidate, loadMeta, saveMeta, saveCandidate, loadDecisions, saveDecisions } from '../design/state.mjs'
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

// The new reservation is still private to this transaction. A follow-up must
// never change the recipient, grant edit rights or broaden a frozen selection.
function checkFollowup(meta,item,ref){
  const ctx=item.selection_context
  if(ctx.request_kind!=null&&(ctx.request_kind!=='cmf_compare'||ctx.intent!=='consultation'||
     !(ctx.part_id||ctx.part_ids)))throw Error('INVALID_REQUEST_KIND')
  if(!Object.hasOwn(ctx,'parent_request_id'))return
  const parent=meta.workspace_messages?.find(m=>m.request_id===ctx.parent_request_id)
  if(parent?.status!=='DONE'||parent.outcome!=='CONSULTATION_ANSWERED'||!parent.answer_text||
     !parent.clarification_options?.length||ctx.intent!=='consultation'||
     parent.bound!==item.bound||parent.paired!==item.paired)throw Error('INVALID_CLARIFICATION')
  const old=parent.selection_context
  const ids=c=>c.part_ids??(c.part_id?[c.part_id]:[])
  const scope=ids(old)
  if(['candidate_id','revision','revision_sha256','draft_seq','draft_digest','request_kind']
      .some(k=>ctx[k]!==old[k])||old.feature_id&&ctx.feature_id!==old.feature_id||
      scope.length&&(!ids(ctx).length||ids(ctx).some(id=>!scope.includes(id))))throw Error('INVALID_CLARIFICATION')
  if(ref){
    const before=Object.values(meta.workspace_delivery).find(r=>r.id===parent.request_id)
    if(!before||['bindingId','epoch','generation'].some(k=>before[k]!==meta.workspace_delivery[ref][k]))
      throw Error('INVALID_CLARIFICATION')
  }
}

export async function startLivingWorkspaceServer({ agentRuntime, runsRoot, commit, trigger, timeout = 1800000 } = {}) {
  const prefix = '/' + randomBytes(24).toString('hex') + '/'
  let timer = null
  const updates=changes(runsRoot)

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
    if(!['events','stamp'].includes(name)){
      clearTimeout(timer)
      timer = setTimeout(() => server.close(), timeout)
    }

    try {
      if (req.method === 'GET') {
        if(name==='events'){
          if(h.origin!==origin&&h['sec-fetch-site']!=='same-origin')return send(403,{error:'ACCESS_DENIED'})
          return await updates.subscribe(rawPath.split('?')[1],res)
        }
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
          const ref={stored_name:fname,sha256:fname.slice(4,68)}
          return send(200,await referenceBytes(head,ref),fname.endsWith('.png')?'image/png':'image/jpeg')
        }
        if (name.startsWith('download/')) {
          const [, pid, kind] = name.split('/')
          const head = await readHead(runsRoot, pid)
          const requested = new URL(req.url, origin).searchParams.get('revision')
          const item = (await readHistory(head)).find(row => row.pin === (requested ?? head.doc.head))
          if (!item) return send(404, { ok: false, error: 'REVISION_NOT_FOUND' })
          if(['step','glb','stl','3mf','csv'].includes(kind)){
            const src=await frozen(item)
            let ext=kind,bytes,part=''
            if(kind==='csv'){
              const rows=src.report.members.map(({id,bounds_mm:b,volume_mm3})=>[id,src.cmf[id].material_id,
                ...src.model.parts[id].size_mm,...b.slice(3).map((x,i)=>x-b[i]),volume_mm3].join(','))
              bytes=Buffer.from('\ufeffPartID,Material,LocalX_mm,LocalY_mm,LocalZ_mm,WorldX_mm,WorldY_mm,WorldZ_mm,Volume_mm3\r\n'+rows.join('\r\n'))
            }else{
              const {files}=machine(src,kind)
              const id=new URL(req.url,origin).searchParams.get('part')
              if(kind==='stl'&&id){
                if(!src.ids.includes(id))return send(404,{ok:false,error:'PART_NOT_FOUND'})
                part='-'+id
                bytes=Object.values(files)[src.ids.indexOf(id)]
              }else if(kind==='stl'&&src.ids.length>1){ext='zip';bytes=zip(files)}
              else bytes=Object.values(files)[0]
            }
            const mime={csv:'text/csv',stl:'model/stl',zip:'application/zip','3mf':'model/3mf',step:'application/step',glb:'model/gltf-binary'}
            return send(200,bytes,mime[ext],{'Content-Disposition':`attachment; filename="${pid.slice(0,8)}-R${item.row.revision}${part}.${ext}"`})
          }
          if (kind === 'pdf') {
            const exp = await agentRuntime.callTool('export_pdf_package', { project_id: pid, export_revision_sha256: item.pin,formats:['pdf'] })
            if (!exp.ok || !existsSync(exp.pdf_path)) return send(500, { ok: false, error: exp.missing?.pdf??'PDF_EXPORT_FAILED' })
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

      if(name==='stamp')return send(200,{ok:true,stamp:(await updates.snapshot(body.project_id)).stamp})
      if (name === 'state') {
        let snapshot,stamp
        for(let attempt=0;attempt<3;attempt++){
          const before=await updates.snapshot(body.project_id)
          try{
            snapshot=await agentRuntime.readProductState(body.project_id,{detail_level:'workspace'})
          }catch(error){
            if(!error.message.startsWith('HOLE_DEPTH_DECISION_REQUIRED'))throw error
            // Expose only published pins. Never recompile the ambiguous draft.
            snapshot=await locked(runsRoot,body.project_id,async head=>({
              blocked:error.message,history:await readHistory(head),candidate:null,
              state:{current_revision:{revision:head.doc.revision,revision_sha256:head.doc.head}}
            }))
          }
          stamp=(await updates.snapshot(body.project_id)).stamp
          if(stamp===before.stamp)break
          if(attempt===2)return send(409,{ok:false,error:'STATE_CHANGED'})
        }
        const {state,candidate:activeCandidateFull,compiled,history,pendingLimits:review}=snapshot
        const binding=trigger?.managed?.describe(body.project_id,snapshot.binding)
        state.workspace_messages=(state.workspace_messages??[]).map(item=>{
          if(item.answer_text&&item.answer_version==null)item.answer_version=1
          return effectiveRequest(item,binding,trigger?.managed?.idle)
        })
        const refImages = state.user_intent?.media_attachments ?? []
        return send(200, {
          ok: true,
          binding,
          seen:trigger?.managed&&state.workspace_messages?.filter(m=>m.bound).map(m=>[m.request_id,trigger.managed.visible(m)]),
          state,stamp,formats,blocked:snapshot.blocked,subscription:updates.token(body.project_id),
          mesh_key:compiled?createHash('sha256').update(JSON.stringify(compiled.inputs)).digest('hex'):null,
          pending_limits:review,
          active_candidate_full: activeCandidateFull,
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
          processes:listProcessProfiles().map(p=>p.process_id),
          materials: [...listAllMaterials(),resolveAnyMaterial('UNSPECIFIED')]
        })
      }

      if (name === 'mesh') {
        // Optional candidate / live draft preview (uses part-level incremental OCCT cache for fast local edits!)
        if (body.candidate_id && (body.preview_candidate || body.live_draft)) {
          const {cand,rev,sha,intent}=await locked(runsRoot,body.project_id,async h=>{
            if(body.live_draft && (await loadMeta(h)).active_candidate_id!==body.candidate_id)throw Error('STALE_CANDIDATE')
            return {cand:await loadCandidate(h,body.candidate_id),intent:await loadIntent(h),rev:h.doc.revision,sha:h.doc.head??''}
          })
          if (cand) {
            const compiled = compileDesign(cand.parameters)
            const inc = await buildAssemblyIncremental(compiled)
            return send(200, {
              ok: true,
              candidate_id:cand.candidate_id,draft_seq:cand.draft_seq??0,draft_digest:computeDraftDigest(cand),
              revision:rev,revision_sha256:sha,
              frames:Object.fromEntries(Object.entries(compiled.inputs.parts).map(([id,{axes,origin_mm}])=>[id,{axes,origin_mm}])),
              references:intent?.media_attachments??[],visual_review:reviewState(body.project_id,cand,intent),
              geometry_status:effectiveGeometry(cand)?.status,assembly:cand.geometry_check?.assembly,engineering_checks:cand.engineering_checks,
              checks_stale:cand.checks_stale,
              source: `candidate:${cand.candidate_id}`,
              preview_scope:'VISUAL_ONLY',unique_shapes:inc.unique_shapes,rebuild_mode: inc.mode,
              rebuilt_parts: inc.rebuilt_parts,
              reused_parts: inc.reused_parts,
              rebuild_ms: inc.elapsed_ms,
              display_name:compiled.display_name,body_envelope_mm:compiled.body_envelope_mm,
              bounds_mm:inc.bounds_mm,cmf_by_part: compiled.cmf_by_part ?? {},
              features_by_part: extractAllFeaturesByPart(cand,compiled,null,true),
              meshes: inc.triangles_by_part
            })
          }
        }
        const head=await readHead(runsRoot,body.project_id)
        const target = (await readHistory(head)).find(r => r.pin === (body.revision_sha256 ?? head.doc.head))
        if (!target) return send(404, { ok: false, error: 'REVISION_NOT_FOUND' })
        const glbBytes = await bytesAt(target, 'outputs/model.glb')
        const frozen=JSON.parse(await bytesAt(target,'design/delivery.json'))
        return send(200, { ok: true, source: 'revision:' + target.row.revision, meshes: meshes(glbBytes),
          candidate_id:frozen?.candidate_id,draft_seq:frozen?.draft_seq,draft_digest:frozen?.draft_digest,
          revision:target.row.revision,revision_sha256:target.pin,
          references:frozen.references??[],visual_review:frozen.visual_review,
          geometry_status:frozen.geometry_status,assembly:frozen.assembly,engineering_checks:frozen.engineering_checks,checks_stale:frozen.checks_stale,
          display_name:frozen.declaration.display_name,body_envelope_mm:frozen.declaration.body_envelope_mm,
          bounds_mm:target.row.observed.dimensions_mm,cmf_by_part:frozen.cmf,features_by_part:extractAllFeaturesByPart(frozen,null,null,true) })
      }

      if(name==='binding'&&trigger?.managed)return send(200,await trigger.managed.control(body))
      if (name === 'chat') {
        let ref,delivery
        const message = typeof body.message==='string'?body.message.trim():''
        if (!message || message.length > 8000) throw new Error('INVALID_MESSAGE')
        const request_id = body.request_id ?? randomUUID()
        if(typeof request_id!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(request_id))
          throw Error('INVALID_REQUEST_ID')
        await locked(runsRoot, body.project_id, async head => {
          const meta = await loadMeta(head)
          const ctx = body.selection_context ?? {}
          const existing=meta.workspace_messages?.find(m=>m.request_id===request_id)
          if(existing){
            if(existing.parent_request_id!==body.parent_request_id||existing.message!==message||!isDeepStrictEqual(existing.selection_context,ctx))
              throw Error('REQUEST_ID_CONFLICT')
            delivery=existing.delivery
            return
          }
          if ((ctx.revision!=null && ctx.revision!==head.doc.revision) ||
              (ctx.status!=null && !['RESOLVED','PART_ONLY'].includes(ctx.status)) ||
              (ctx.revision_sha256 ?? '') !== (head.doc.head ?? '') ||
              (ctx.candidate_id ?? null) !== (meta.active_candidate_id ?? null)) throw new Error('STALE_SELECTION')
          if(ctx.scope==='parts'||ctx.part_ids!=null){
            if(!ctx.candidate_id||ctx.part_id||ctx.feature_id||!Array.isArray(ctx.part_ids)||!ctx.part_ids.length||
              new Set(ctx.part_ids).size!==ctx.part_ids.length)throw Error('STALE_SELECTION')
            const graph=compileDesign((await loadCandidate(head,ctx.candidate_id)).parameters)
            if(ctx.part_ids.some(id=>typeof id!=='string'||!Object.hasOwn(graph.cmf_by_part,id)))throw Error('STALE_SELECTION')
          }
          if(ctx.status&&!ctx.part_id||ctx.scope==='part'&&!ctx.part_id||ctx.project_id&&ctx.project_id!==body.project_id)throw Error('STALE_SELECTION')
          if(ctx.feature_id!=null&&ctx.status!=='RESOLVED'||ctx.status==='RESOLVED'&&!ctx.feature_id)throw Error('STALE_SELECTION')
          if (ctx.candidate_id) {
            const cand = await loadCandidate(head, ctx.candidate_id)
            if (ctx.draft_seq!==(cand.draft_seq??0) || ctx.draft_digest!==computeDraftDigest(cand))
              throw Error('STALE_SELECTION')
            if(ctx.part_id!=null || ctx.feature_id!=null) {
              const graph=compileDesign(cand.parameters)
              if(!Object.hasOwn(graph.cmf_by_part,ctx.part_id))throw Error('STALE_SELECTION')
              const part=extractAllFeaturesByPart(cand,graph,new Set([ctx.part_id]))[ctx.part_id]
              if(ctx.feature_id!=null && !part?.features.some(f=>f.feature_id===ctx.feature_id))
                throw Error('STALE_SELECTION')
            }
          } else if(ctx.part_id!=null || ctx.feature_id!=null)throw Error('STALE_SELECTION')
          if(ctx.scope==='product'&&(ctx.part_id||ctx.part_ids||ctx.feature_id))throw Error('STALE_SELECTION')
          if(ctx.intent!=null&&!['consultation','edit','cmf'].includes(ctx.intent))throw Error('INVALID_INTENT')
          if(ctx.intent==='cmf'&&(!ctx.part_id&&!ctx.part_ids||ctx.feature_id))throw Error('PART_SELECTION_REQUIRED')
          if(ctx.image_sha256!=null&&(ctx.intent!=='cmf'||!(await loadIntent(head))?.media_attachments?.some(a=>a.sha256===ctx.image_sha256)))throw Error('STALE_REFERENCE')
          if(body.parent_request_id){
            const parent=meta.workspace_messages?.find(m=>m.request_id===body.parent_request_id)
            if(!parent?.clarification_options||!isDeepStrictEqual(parent.selection_context,ctx))throw Error('STALE_CLARIFICATION')
          }
          const purpose=ctx.intent==='cmf'?'CMF':ctx.intent!=='consultation'&&(ctx.part_id||ctx.part_ids)?'TARGETED':'CONSULTATION'
          const item = { request_id, parent_request_id:body.parent_request_id, message, purpose, status:'SAVED', selection_context: ctx, created_at: new Date().toISOString() }
          ref=trigger?.stage(meta,body.project_id,item)
          checkFollowup(meta,item,ref)
          delivery=item.delivery
          await saveMeta(head, { ...meta, workspace_messages: [...(meta.workspace_messages ?? []), item] })
        })
        if(ref&&!trigger.managed?.defer)void trigger.enqueue(ref)
        return send(200, { ok: true, request_id, delivery, selection_context:body.selection_context })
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

      const {expected_revision,expected_revision_sha256}=body
      const revision={expected_revision,expected_revision_sha256}
      if (['manufacturing','recheck','update-param','local-edit','reject-draft','preview-draft','discard-failure','commit-draft'].includes(name) &&
          (!Number.isSafeInteger(expected_revision)||typeof expected_revision_sha256!=='string'))throw Error('MESH_VERSION_REQUIRED')
      if (name === 'update-param') {
        const runId = `ws-${randomUUID().slice(0, 6)}`
        const changed=await agentRuntime.callTool('update_parameter', {
          project_id: body.project_id,
          candidate_id: body.candidate_id,
          request_id: `${runId}-u`,
          ...revision,changes: body.changes,
          expected_draft_seq: body.expected_draft_seq,
          expected_draft_digest: body.expected_draft_digest,
          actor: 'workspace_user'
        })
        if(changed.unchanged||changed.appearance_only)return send(200,changed)
        if (!changed.ok || changed.blocked) return send(409,{...changed,ok:false})
        const guard={...revision,expected_draft_seq:changed.draft_seq,expected_draft_digest:changed.draft_digest}
        const built=await agentRuntime.callTool('construct_geometry', { ...guard, project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-g` })
        if (!built.ok || built.geometry?.status!=='PASS') return send(409,{ok:false,error:'GEOMETRY_NOT_VERIFIED'})
        await agentRuntime.callTool('run_engineering_check', { ...guard, project_id: body.project_id, candidate_id: body.candidate_id, request_id: `${runId}-e` })
        return send(200,changed)
      }

      if(name==='manufacturing'){
        const {part_id,process_id,temper,surface_treatment,coating_thickness_um,expected_draft_seq,expected_draft_digest}=body
        if(!part_id||typeof part_id!=='string'||body.part_ids!=null||!expected_draft_digest||!Number.isSafeInteger(expected_draft_seq)||
           [process_id,temper,surface_treatment].some(v=>v!=null&&(typeof v!=='string'||!v.trim()||v.length>256)))
          throw Error('INVALID_PROCESS_INPUT')
        const result=await agentRuntime.callTool('assign_material',{project_id:body.project_id,candidate_id:body.candidate_id,
          ...revision,expected_draft_seq,expected_draft_digest,request_id:'ws-'+randomUUID(),part_id,process_id,temper,
          surface_treatment,coating_thickness_um,actor:'workspace_user'})
        return send(result.ok?200:409,result)
      }
      if (name === 'local-edit') {
        const resEdit = await agentRuntime.applyLocalEdit({
          project_id: body.project_id,
          candidate_id: body.candidate_id ?? null,
          request_id: body.request_id ?? `wsl-${randomUUID().slice(0, 8)}`,
          ...revision,local_op: body.local_op,
          expected_draft_seq: body.expected_draft_seq ?? null,
          expected_draft_digest: body.expected_draft_digest ?? null,
          actor: 'workspace_user',
          incremental_rebuild: body.incremental_rebuild !== false
        })
        return send(resEdit.ok ? 200 : 409,resEdit)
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
          assertExpectedRevision(head,expected_revision,expected_revision_sha256)
          const cand=await loadCandidate(head,body.candidate_id)
          await checkDraftVersion(head,cand,body.expected_draft_seq,body.expected_draft_digest)
          const decisions=await loadDecisions(head)
          const decision=decisions.pending.find(d=>d.decision_id===body.decision_id)
          if(!decision || decision.kind!=='COMMIT_REVISION_APPROVAL'||decision.candidate_id!==body.candidate_id ||
             decision.preview_sha256!==body.preview_sha256||decision.draft_seq!==body.expected_draft_seq||
             decision.draft_digest!==body.expected_draft_digest||decision.expected_revision!==body.expected_revision||
             decision.expected_revision_sha256!==body.expected_revision_sha256)throw Error('STALE_PROPOSAL')
          if(typeof (body.reason??'')!=='string'||(body.reason?.length??0)>4000)throw Error('INVALID_FEEDBACK')
          const reason=body.reason?.trim()||null
          if(decision.status==='REJECTED'&&decision.reason===reason&&
            (body.selection_context?.part_id??null)===(decision.selection_context?.part_id??null)&&
            (body.selection_context?.feature_id??null)===(decision.selection_context?.feature_id??null))return
          if(!proposalMatches(head,cand,decision))throw Error('STALE_PROPOSAL')
          const ctx=body.selection_context
          if(ctx){
            const graph=compileDesign(cand.parameters)
            const part=extractAllFeaturesByPart(cand,graph,new Set([ctx.part_id]))[ctx.part_id]
            if(!part||ctx.feature_id&&!part.features.some(f=>f.feature_id===ctx.feature_id))throw Error('STALE_SELECTION')
            decision.selection_context={part_id:ctx.part_id,feature_id:ctx.feature_id??null}
          }
          Object.assign(decision,{status:'REJECTED',actor:'workspace_user',reason,answered_at:new Date().toISOString()})
          await saveDecisions(head,decisions)
          cand.pending_proposal=null
          cand.status='EXPLORING'
          await saveCandidate(head,cand)
        })
        return send(200,{ok:true,rejected:true})
      }

      if (name==='recheck'||name === 'preview-draft' || name === 'commit-draft' || name === 'discard-failure') {
        const cid=body.candidate_id
        const {expected_draft_seq,expected_draft_digest}=body
        const guard={...revision,expected_draft_seq,expected_draft_digest}
        const ask = (tool, extra = {}) => agentRuntime.callTool(tool, { project_id: body.project_id,
          candidate_id: cid, request_id: 'ws-' + randomUUID(), ...guard, ...extra })
        if (name==='recheck'||name === 'preview-draft'||name==='discard-failure') {
          await locked(runsRoot,body.project_id,async h=>{
            assertExpectedRevision(h,expected_revision,expected_revision_sha256)
            const candidate=await loadCandidate(h,cid)
            await checkDraftVersion(h,candidate,expected_draft_seq,expected_draft_digest)
            if(name==='recheck'){
              const ids=body.part_ids,parts=compileDesign(candidate.parameters).inputs.parts
              if(!Number.isSafeInteger(expected_draft_seq)||!expected_draft_digest||!Array.isArray(ids)||!ids.length||
                new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!Object.hasOwn(parts,id)))throw Error('INVALID_SELECTION')
            }
            if(name==='preview-draft'&&body.discard_failure_request_id!=null)throw Error('SEPARATE_DISCARD_REQUIRED')
            if(name==='discard-failure'&&body.discard_failure_request_id==null)throw Error('STALE_FAILURE')
            if(body.discard_failure_request_id!=null){
              const failure=candidate.failed_edits?.at(-1)
              if(!failure || failure.request_id!==body.discard_failure_request_id)throw Error('STALE_FAILURE')
              candidate.failed_edits.pop()
              await saveCandidate(h,candidate)
              await appendWorkLoopEntry(h,{tool:'discard_failed_edit',actor:'workspace_user',candidate_id:cid,failure})
            }
            if(name!=='discard-failure'&&candidate.failed_edits?.length)throw Error('UNRESOLVED_LOCAL_EDIT')
          })
          if(name==='discard-failure')return send(200,{ok:true,discarded:true})
          let verified=await ask('run_geometry_check').catch(e=>{
            if(e.message==='CONSTRUCT_GEOMETRY_REQUIRED'||e.code==='ENOENT')return null
            throw e
          })
          const geometry_reused=verified?.ok===true
          if(!geometry_reused){
            const geometry=await ask('construct_geometry')
            if(!geometry.ok||geometry.geometry?.status!=='PASS')return send(409,{ok:false,error:'GEOMETRY_NOT_VERIFIED'})
            verified=await ask('run_geometry_check')
          }
          if(!verified.ok)return send(409,{ok:false,error:'GEOMETRY_NOT_VERIFIED'})
          const eng=await ask('run_engineering_check')
          if(name==='recheck'){
            const results=[]
            for(const part_id of body.part_ids){
              const checked=await ask('run_engineering_check',{scope:'dfm',part_id})
              results.push({part_id,status:checked.dfm?.dfm_report?.overall_status??checked.dfm_report?.overall_status??'INCOMPLETE',
                process_id:checked.part_spec?.process_id,checks:checked.dfm_report?.checks?.length})
            }
            return send(200,{ok:true,geometry:verified.status,assembly:verified.assembly?.status,engineering:eng.overall_status,results})
          }
          const proposal=await ask('propose_revision')
          return send(proposal.ok ? 200 : 409, { ...proposal, engineering_status: proposal.dfm_failures?.length ? 'FAIL' : eng.overall_status,
            assembly:verified.assembly,solid_status:verified.solid_status,bounds_mm:verified.bounds_mm,geometry_reused })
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

  const close=server.close.bind(server)
  server.close=(...args)=>{updates.close();return close(...args)}
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const authority = `127.0.0.1:${server.address().port}`
  const origin = `http://${authority}`
  timer = setTimeout(() => server.close(), timeout)
  server.on('close', () => clearTimeout(timer))
  return { url: origin + prefix, server }
}
