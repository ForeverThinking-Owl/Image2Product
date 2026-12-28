// A host assessment is evidence about one draft. Never make it part of the design digest.
import { join } from 'node:path'
import { stableHash, nowIso } from './intent.mjs'
import { computeDraftDigest } from './local-edit.mjs'
import { read } from './store.mjs'

export function reviewTarget(project_id,candidate,intent) {
  return {projection_version:2,project_id,candidate_id:candidate.candidate_id,draft_seq:candidate.draft_seq??0,
    draft_digest:computeDraftDigest(candidate),intent_sha256:stableHash(intent)}
}

export function registerView(candidate,target,view_preset,image_sha256) {
  const basis=stableHash(target)
  const view={basis,view_preset,image_sha256}
  if (candidate.visual_views?.basis!==basis) candidate.visual_views={basis,views:{}}
  const entry={...view,view_id:stableHash(view)}
  candidate.visual_views.views[view_preset]=entry
  return entry.view_id
}

export function reviewState(projectId,candidate,intent) {
  if (!candidate) return null
  const target=reviewTarget(projectId,candidate,intent)
  const basis=stableHash(target)
  const views=candidate.visual_views?.basis===basis?Object.values(candidate.visual_views.views):[]
  const previous=candidate.visual_review
  const refs=intent?.media_attachments??[]
  const observations=(intent?.observations??[]).filter(o=>o.image_sha256)
  const missing=refs.filter(r=>!observations.some(o=>o.image_sha256===r.sha256)).map(r=>r.sha256)
  if (previous?.basis===basis) return previous
  return {target,views,missing_observations:missing,
    status:previous?'STALE':refs.length?'NOT_REVIEWED':'NO_REFERENCE',
    next:!refs.length?'NO_REFERENCE':missing.length?'OBSERVE_REFERENCES':views.length<2?'RENDER_WHOLE_VIEWS':'COMPARE_IMAGES',
    ...(previous?{previous_findings:previous.findings}:{})}
}

export function checkMapping(graph,intent) {
  const sources=new Map((intent?.observations??[]).map(o=>[o.id,o.image_sha256]))
  for (const m of graph.feature_mapping) {
    if (m.observation_id!=null && !sources.has(m.observation_id)) throw Error('UNKNOWN_OBSERVATION')
    if (m.image_sha256!=null && (!intent?.media_attachments?.some(r=>r.sha256===m.image_sha256) ||
        (m.observation_id!=null && sources.get(m.observation_id)!==m.image_sha256))) throw Error('FEATURE_SOURCE_MISMATCH')
    if (m.source_status==='OBSERVED' && !sources.get(m.observation_id)) throw Error('OBSERVATION_REQUIRED')
  }
}

export async function referenceBytes(head,ref) {
  if (!ref || !/^ref-[a-f0-9]{64}\.(png|jpg)$/.test(ref.stored_name) ||
      ref.stored_name.slice(4,68)!==ref.sha256) throw Error('INVALID_REFERENCE')
  return read(join(head.folder,'assets',ref.stored_name),24*1024**2,ref.sha256)
}

export async function recordReview(head,candidate,intent,input,graph) {
  const target=reviewTarget(head.doc.project_id,candidate,intent)
  const basis=stableHash(target)
  const observations=(intent?.observations??[]).filter(o=>o.image_sha256)
  const refs=intent?.media_attachments??[]
  if (!refs.length || !observations.length || refs.some(r=>!observations.some(o=>o.image_sha256===r.sha256)) ||
      observations.some(o=>!refs.some(r=>r.sha256===o.image_sha256))) throw Error('OBSERVE_REFERENCES_FIRST')
  const saved=candidate.visual_views
  const {view_ids,findings}=input
  if (Object.keys(input).some(k=>!['candidate_id','view_ids','findings'].includes(k))) throw Error('INVALID_VISUAL_REVIEW')
  if (!Array.isArray(view_ids)||view_ids.length<2||new Set(view_ids).size!==view_ids.length)
    throw Error('REQUIRE_DISTINCT_WHOLE_VIEWS')
  const views=[]
  for (const id of view_ids) {
    const view=saved?.basis===basis && Object.values(saved.views).find(v=>v.view_id===id)
    if (!view || !/^[a-f0-9]{64}$/.test(view.image_sha256)) throw Error('STALE_OR_UNKNOWN_VIEW')
    await read(join(head.folder,'assets','renders',view.image_sha256+'.png'),8*1024**2,view.image_sha256)
    views.push(view)
  }
  if (new Set(views.map(v=>v.image_sha256)).size<2) throw Error('REQUIRE_DISTINCT_WHOLE_VIEWS')
  for (const ref of refs) await referenceBytes(head,ref)
  const remaining=new Map(observations.map(o=>[o.id,o]))
  if (!Array.isArray(findings)||findings.length!==remaining.size) throw Error('REVIEW_EACH_OBSERVATION')
  const rows=findings.map(f=>{
    const {observation_id,status,part_ids,difference,action}=f??{}
    const obs=remaining.get(observation_id)
    if (!obs) throw Error('REVIEW_EACH_OBSERVATION')
    if (Object.keys(f).some(k=>!['observation_id','status','part_ids','difference','action'].includes(k)))
      throw Error('INVALID_VISUAL_FINDING')
    remaining.delete(observation_id)
    if (!['MATCH','DEVIATION','UNMODELED','UNCERTAIN'].includes(status) ||
        ![difference,action].every(s=>typeof s==='string'&&s.trim())) throw Error('INVALID_VISUAL_FINDING')
    if (!Array.isArray(part_ids)||new Set(part_ids).size!==part_ids.length||part_ids.some(id=>typeof id!=='string'||!Object.hasOwn(graph.inputs.parts,id))||
        (status==='UNMODELED'?part_ids.length:status!=='UNCERTAIN'&&!part_ids.length)) throw Error('INVALID_FEATURE_PARTS')
    const declared=graph.feature_mapping.filter(m=>m.observation_id===observation_id).flatMap(m=>m.part_ids)
    if (declared.some(id=>!part_ids.includes(id))) throw Error('FEATURE_MAPPING_CONFLICT')
    return {observation_id,image_sha256:obs.image_sha256,field:obs.field,scope:obs.scope,
      target:obs.target,feature:obs.feature,observed:obs.value,status,part_ids,difference,action}
  })
  const open=rows.filter(f=>f.status!=='MATCH').length
  return {basis,target,views,findings:rows,recorded_at:nowIso(),open,
    status:open?'HOST_REVIEW_WITH_GAPS':'HOST_REVIEWED',next:open?'REVISE_OR_REPORT':'SHOW_COMPARISON'}
}
