// Deterministic Local Feature Editing, Compact Context Derivation, Pinned-Parameter Guard,
// Feasibility/Conflict Diagnostics, and Selective Undo Engine (P0-01, P0-04, P0-05).
// Single authoritative write path shared by Workspace UI and MCP Product Agent.
import { createHash, randomUUID } from 'node:crypto'
import { compileDesign, edgeClearance, effectiveParts } from './compile.mjs'
import { resolveAnyMaterial,visualFields } from '../engineering/materials.mjs'

const r3 = v => +Number(v).toFixed(3)

export function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']'
  const keys = Object.keys(value).filter(k=>value[k]!==undefined).sort()
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}'
}

export function computeDraftDigest(candidate) {
  return createHash('sha256')
    .update(canonicalStringify({
      dimension_limits:candidate?.dimension_limits??{},
      parameters: candidate?.parameters ?? {},
      material_assignments: candidate?.material_assignments ?? null,
      part_manufacturing_overrides: candidate?.part_manufacturing_overrides ?? {},
      pinned_parameters: candidate?.pinned_parameters ?? {}
    }))
    .digest('hex')
    .slice(0, 16)
}

// Store a sparse write set. Absence differs from an explicit null.
export function fieldWrites(before,after,path=[]){
  if(canonicalStringify(before)===canonicalStringify(after))return []
  const record=x=>x===undefined||x!==null&&typeof x==='object'&&!Array.isArray(x)
  if(record(before)&&record(after)){
    const keys=new Set([...Object.keys(before??{}),...Object.keys(after??{})])
    if(keys.size)return [...keys].flatMap(k=>fieldWrites(before?.[k],after?.[k],[...path,k]))
  }
  const cell=value=>value===undefined?{present:false}:{present:true,value:structuredClone(value)}
  return [{path,before:cell(before),after:cell(after)}]
}
export function editFields(c){
  return {parameters:c.parameters,part_manufacturing_overrides:c.part_manufacturing_overrides??{}}
}
export function recordFields(c,before,op,request_id){
  const writes=fieldWrites(before,editFields(c))
  if(!writes.length)return false
  const op_id=op+'-'+request_id
  if(c.edit_log?.some(entry=>entry.op_id===op_id))throw Error('OPERATION_ID_CONFLICT')
  ;(c.edit_log??=[]).push({op,op_id,request_id,seq:(c.draft_seq??0)+1,
    base_digest:c.draft_digest,writes,actor:'agent',applied_at:new Date().toISOString(),undone:false})
  return true
}

export function advanceDraft(candidate) {
  candidate.draft_seq=(candidate.draft_seq??0)+1
  candidate.draft_digest=computeDraftDigest(candidate)
  candidate.pending_proposal=null
  candidate.status='EXPLORING'
  return candidate
}

function hexToRgb255(hex) {
  const s = String(hex || '').replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]
}

export function colorRgbDelta(hexA, hexB) {
  const a = hexToRgb255(hexA)
  const b = hexToRgb255(hexB)
  if (!a || !b) return 999
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function resolveAxesForPart(part) {
  if (Array.isArray(part?.axes) && part.axes.length === 3) return part.axes
  const o = String(part?.orientation || 'Z').toUpperCase()
  if (o === 'Y_NEG') return [[1, 0, 0], [0, 0, 1], [0, -1, 0]]
  if (o === 'Y_POS') return [[-1, 0, 0], [0, 0, 1], [0, 1, 0]]
  if (o === 'X_POS') return [[0, 1, 0], [0, 0, 1], [1, 0, 0]]
  if (o === 'X_NEG') return [[0, -1, 0], [0, 0, 1], [-1, 0, 0]]
  return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
}

/**
 * Derive stable, deterministic feature descriptors (holes, hole arrays, fillets) from a compiled
 * part & its raw spec so screen picks, UI controls, and Agent patches share exact IDs and frames.
 */
export function extractPartFeatures(partSpec, compiledPart = null, compact=false) {
  const src = compiledPart ?? partSpec ?? {}
  const partId = src.id ?? partSpec?.id
  const origin = (src.origin_mm ?? partSpec?.origin_mm ?? [0, 0, 0]).map(Number)
  const size = (src.size_mm ?? partSpec?.size_mm ?? [20, 20, 20]).map(Number)
  const axes = resolveAxesForPart(src)
  const holes = src.holes ?? partSpec?.holes ?? []

  const localToWorld = (lx, ly, lz) => [
    origin[0] + axes[0][0] * lx + axes[1][0] * ly + axes[2][0] * lz,
    origin[1] + axes[0][1] * lx + axes[1][1] * ly + axes[2][1] * lz,
    origin[2] + axes[0][2] * lx + axes[1][2] * ly + axes[2][2] * lz
  ]

  const features = []
  holes.forEach((h, idx) => {
    const fid = h.id ? String(h.id) : `H${idx + 1}`
    const x = Number(h.x)
    const y = Number(h.y)
    const d = Number(h.diameter ?? h.d ?? h.diameter_mm ?? 6)
    const r = d / 2
    const depth = Number(h.depth ?? size[2])
    const face = String(h.face || 'A').toUpperCase()
    const through = Boolean(h.through ?? depth >= size[2] - 0.01)
    const zEntry = face === 'A' ? size[2] : 0
    const zMid = face === 'A' ? size[2] - depth / 2 : depth / 2

    const edgeMargins = src.profile?.type==='box' && !src.profile.corner_radius_mm ? {
      left_mm: r3(x - r),
      right_mm: r3(size[0] - (x + r)),
      bottom_mm: r3(y - r),
      top_mm: r3(size[1] - (y + r))
    } : null
    const minEdge=edgeClearance(src.profile,size,x,y,r)

    features.push({
      feature_id: fid,
      global_id: `${partId}::${fid}`,
      part_id: partId,
      kind: 'hole',
      hole_index: idx,
      face,
      local_xy_mm: [x, y],
      diameter_mm: d,
      depth_mm: depth,
      through,
      world_center_mm: localToWorld(x, y, zMid),
      world_entry_mm: localToWorld(x, y, zEntry),
      world_exit_mm: through ? localToWorld(x, y, face === 'A' ? 0 : size[2]) : null,
      world_bottom_mm: through ? null : localToWorld(x,y,face==='A'?size[2]-depth:depth),
      face_frame: {
        origin_mm: origin,
        u_x: axes[0],
        u_y: axes[1],
        u_n: axes[2]
      },
      edge_margins_mm: edgeMargins,
      min_edge_margin_mm: minEdge==null?null:r3(minEdge),
      editable_params: ['x', 'y', 'd', 'depth']
    })
  })

  // Compute sibling hole web clearances
  for (let i = 0; i < features.length; i++) {
    const fi = features[i]
    const siblings = []
    let minWeb=Infinity
    for (let j = 0; j < features.length; j++) {
      if (i === j) continue
      const fj = features[j]
      const c2c = Math.hypot(fi.local_xy_mm[0] - fj.local_xy_mm[0], fi.local_xy_mm[1] - fj.local_xy_mm[1])
      const web = c2c - (fi.diameter_mm + fj.diameter_mm) / 2
      minWeb=Math.min(minWeb,web)
      if(!compact)siblings.push({
        feature_id: fj.feature_id,
        center_distance_mm: r3(c2c),
        web_clearance_mm: r3(web)
      })
    }
    if(!compact)fi.sibling_clearances = siblings
    fi.min_sibling_web_mm = Number.isFinite(minWeb)?r3(minWeb):null
  }

  return features
}

export function extractAllFeaturesByPart(candidate, compiledGraph = null, partIds=null, compact=Boolean(partIds)) {
  const compiled = compiledGraph ?? (candidate ? compileDesign(candidate.parameters) : null)
  if (!compiled) return {}
  const out = {}
  for (const part of compiled.parts_manifest ?? []) {
    if(partIds&&!partIds.has(part.id))continue
    const feats = extractPartFeatures(part, null, compact)
    const axes = resolveAxesForPart(part)
    out[part.id] = {
      part_id: part.id,
      role: part.role ?? 'PART',
      origin_mm: part.origin_mm,
      size_mm: part.size_mm,
      axes,
      face_frame: { origin_mm: part.origin_mm, u_x: axes[0], u_y: axes[1], u_n: axes[2] },
      features: feats
    }
  }
  return out
}

/**
 * Build a compact, low-token neighborhood summary for P0-01:
 * sends ONLY focus part, adjacent/connected neighbors, active MUST constraints,
 * pinned parameters, recent edit log, and allowed declarative local operations.
 */
export function localPartScope(compiled,focus_part_id,focus_feature_id){
  const all=compiled?.parts_manifest??[]
  if(focus_feature_id){
    const matches=all.filter(p=>(!focus_part_id||focus_part_id===p.id) &&
      p.holes?.some(h=>h.id===focus_feature_id||p.id+'::'+h.id===focus_feature_id))
    if(matches.length!==1)throw Error(matches.length?'AMBIGUOUS_FEATURE_ID':'FEATURE_NOT_FOUND')
    focus_part_id=matches[0].id
  }
  const ids=new Set()
  if(focus_part_id){
    if(!all.some(p=>p.id===focus_part_id))throw Error('PART_NOT_FOUND')
    ids.add(focus_part_id)
    for(const iface of [...(compiled?.interfaces??[]),...Object.values(compiled?.inputs.connections??{})]){
      const parts=iface.parts??[]
      if(parts.includes(focus_part_id))for(const part of parts)ids.add(part)
    }
  }else for(const p of all)ids.add(p.id)
  return new Set([...ids].slice(0,6))
}

export function buildCompactLocalSummary(fullState, fullCandidate, { focus_part_id = null, focus_feature_id = null } = {}, compiled = fullCandidate ? compileDesign(fullCandidate.parameters) : null) {
  const allParts=compiled?.parts_manifest??[]
  const neighborIds=localPartScope(compiled,focus_part_id,focus_feature_id)
  const featuresByPart=fullState.features_by_part??extractAllFeaturesByPart(fullCandidate,compiled,neighborIds)
  if(focus_feature_id)focus_part_id=neighborIds.values().next().value
  const target=featuresByPart[focus_part_id]?.features.find(f=>f.feature_id===focus_feature_id||f.global_id===focus_feature_id)
  const distance=f=>Math.hypot(...f.world_center_mm.map((x,i)=>x-target.world_center_mm[i]))
  const partsCompact = [...neighborIds].map(id=>{
    const p=allParts.find(p=>p.id===id)
    const features=featuresByPart[id]?.features??[]
    const nearest=target?features.toSorted((a,b)=>a===target?-1:b===target?1:distance(a)-distance(b)):features
    return {
      part_id: p.id,
      role: p.role,
      material_id: p.material,
      color_hex: fullState.cmf_by_part?.[p.id]?.color_hex ?? null,
      origin_mm: p.origin_mm,
      size_mm: p.size_mm,
      face_frame: featuresByPart[p.id]?.face_frame ?? null,
      feature_count: features.length,
      features: nearest.slice(0,5).map(f => ({
        feature_id: f.feature_id,
        kind: f.kind,
        local_xy_mm: f.local_xy_mm,
        world_center_mm: f.world_center_mm,
        diameter_mm: f.diameter_mm,
        face:f.face,
        through:f.through,
        depth_mm:f.depth_mm,
        min_edge_margin_mm: f.min_edge_margin_mm,
        min_sibling_web_mm: f.min_sibling_web_mm
      }))
    }
  })

  const editLog = Array.isArray(fullCandidate?.edit_log) ? fullCandidate.edit_log : []
  const check=fullCandidate?.geometry_check
  const measured=check?.bounds_source==='occt_step_brep' && check.bounds_mm
  return {
    schema: 'i2p-compact-local-context/1.0',
    project_id: fullState.product_id,
    candidate_id: fullCandidate?.candidate_id ?? null,
    expected_revision: fullState.current_revision?.revision ?? 0,
    expected_revision_sha256: fullState.current_revision?.revision_sha256 ?? '',
    draft_seq: Number(fullCandidate?.draft_seq ?? 0),
    draft_digest: computeDraftDigest(fullCandidate),
    envelope_mm: measured || compiled?.envelope_mm || null,
    bounds_source: measured ? check.bounds_source : 'profile_projection',
    body_envelope_mm: compiled?.body_envelope_mm ?? null,
    workspace_messages: (fullState.workspace_messages??[]).slice(-5),
    workspace_message_count:fullState.workspace_messages?.length??0,
    must_constraints: fullState.confirmed_requirements ?? [],
    dimension_limits:fullCandidate?.dimension_limits??{},
    parameter_limits:Object.fromEntries(Object.entries(fullCandidate?.parameters??{}).filter(([k,v])=>k.startsWith('max_overall_')&&v!=null)),
    pinned_parameters: fullCandidate?.pinned_parameters ?? {},
    notes: (fullCandidate?.notes ?? []).slice(-5),
    focus: {
      part_id: focus_part_id,
      feature_id: target?.feature_id??focus_feature_id
    },
    part_count_total: allParts.length,
    focused_parts: partsCompact,
    recent_edits: editLog.slice(-5).map(e => ({
      op_id: e.op_id,
      seq: e.seq,
      op: e.op,
      target: e.target,
      summary: e.summary,
      undone: Boolean(e.undone)
    })),
    allowed_ops: ['move_feature', 'set_appearance', 'pin_parameter', 'unpin_parameter', 'add_note', 'selective_undo']
  }
}

function featureSource(part,id){
  const hole=part?.holes?.find((h,i)=>String(h.id??'H'+(i+1))===id)
  const array=part?.hole_arrays?.find(a=>a.id===id.replace(/_\d+_\d+$/,''))
  return canonicalStringify([hole,array,part?.hole_positions?.[id]])
}

function localDepth(parts,id){
  const depth=parts[id]?.size_mm?.[2]
  if(!Number.isFinite(depth)||depth<=0)throw Error('INVALID_PART_GEOMETRY '+id)
  return depth
}

// Apply the same stock constraint to ordinary material changes and inverses.
export function assertStockThickness(graph,id,parts=effectiveParts(graph.inputs)){
  const depth=localDepth(parts,id)
  const nominal=graph.cmf_by_part[id].thickness_mm
  if(nominal!=null&&Math.abs(nominal-depth)>1e-6)
    throw Error('MATERIAL_THICKNESS_MISMATCH '+id)
}

export function assertAllStockThickness(graph,previous){
  const parts=effectiveParts(graph.inputs)
  const prior=previous&&effectiveParts(previous.inputs)
  for(const {id} of graph.parts_manifest){
    if(previous&&previous.cmf_by_part[id]?.material_id===graph.cmf_by_part[id].material_id&&
       localDepth(prior,id)===localDepth(parts,id))continue
    assertStockThickness(graph,id,parts)
  }
}

// Check conflicts both when listing inverses and under the writer lock.
// Comparing the current value alone misses a replacement followed by a restore.
function prepareUndo(candidate,entry,current) {
  if(entry.undone)return {error:'ALREADY_UNDONE'}
  if(!['move_feature','set_appearance'].includes(entry.op)&&!(entry.op==='assign_material'&&entry.target?.part_id))return {error:'UNSUPPORTED_SELECTIVE_UNDO_OP '+entry.op}
  const later=candidate.edit_log.filter(e=>!e.undone&&e.seq>entry.seq)
  if(entry.op==='move_feature'){
    const {part_id,feature_id}=entry.target??{}
    const {previous}=entry.before_slice??{}
    const current=candidate.parameters.part_patches?.[part_id]?.hole_positions?.[feature_id]
    if(!part_id||!feature_id||entry.before_slice?.part_id!==part_id||entry.before_slice?.feature_id!==feature_id||
       previous!==null&&![previous?.x,previous?.y].every(Number.isFinite)||
       !current||current.x!==entry.after_slice?.x||current.y!==entry.after_slice?.y)return {error:'UNDO_TARGET_CHANGED'}
    for(const e of later){
      if(e.op==='move_feature'&&e.target?.part_id===part_id&&e.target.feature_id===feature_id)return {error:'UNDO_TARGET_CHANGED'}
      for(const {path,before,after} of e.writes??[]){
        if(path[0]!=='parameters')continue
        if(path[1]==='parts_spec'){
          const source=cell=>{
            const part=cell.value?.find(p=>p.id===part_id)
            return featureSource(part,feature_id)
          }
          if(source(before)!==source(after))return {error:'UNDO_TARGET_CHANGED'}
        }
        if(path[1]==='part_patches'&&path[2]===part_id&&
           (!path[3]||['_remove','holes','hole_arrays'].includes(path[3])||
           path[3]==='hole_positions'&&(!path[4]||path[4]===feature_id)))return {error:'UNDO_TARGET_CHANGED'}
      }
    }
    // Build the inverse on a private patch. An unrelated later move may
    // have occupied the old position without touching this feature's fields.
    const part_patches={...candidate.parameters.part_patches}
    const patch=part_patches[part_id]=structuredClone(part_patches[part_id])
    if(previous)patch.hole_positions[feature_id]=previous
    else delete patch.hole_positions[feature_id]
    if(!Object.keys(patch.hole_positions).length)delete patch.hole_positions
    if(!Object.keys(patch).length)delete part_patches[part_id]
    const parameters={...candidate.parameters,part_patches}
    let graph
    try{graph=compileDesign(parameters)}
    catch(error){return {error:error.message}}
    const part=graph.parts_manifest.find(p=>p.id===part_id)
    const restored=part&&extractPartFeatures(part,null,true).find(f=>f.feature_id===feature_id)
    if(!restored||restored.min_edge_margin_mm==null||restored.min_edge_margin_mm<0||restored.min_sibling_web_mm<0)
      return {error:'UNDO_GEOMETRY_CONFLICT'}
    return validatePins(candidate,graph)??{fields:{parameters},graph,affectedParts:[part_id]}
  }else{
    const ids=entry.target?.part_ids??[entry.target?.part_id]
    const conflict=path=>({error:'UNDO_APPEARANCE_CONFLICT',path})
    if(!entry.writes?.length||!entry.before_slice)return conflict([ids[0]])
    for(const e of later)for(const {path,before,after} of e.writes??[]){
      // A replacement array is a single write. Compare by part ID to keep
      // unrelated reordering safe and detect a change followed by a restore.
      if(path[0]==='parameters'&&path[1]==='parts_spec'){
        for(const id of ids){
          const source=cell=>cell.value?.find(part=>part.id===id)?.material_id
          if(source(before)!==source(after))return conflict([...path,id])
        }
      }
      if(path[0]==='parameters'&&path[1]==='material_id'||
        path[0]==='part_manufacturing_overrides'&&[...ids,'__DEFAULT__'].includes(path[1])&&
        !['color_hex','finish','roughness','metalness'].includes(path[2])||
        path[1]==='part_patches'&&ids.includes(path[2])&&['_remove','material_id'].includes(path[3]))return conflict(path)
    }
    for(const {path,after} of entry.writes){
      const value=path.reduce((v,k)=>v?.[k],candidate)
      if(canonicalStringify(value)!==canonicalStringify(after.value)||
        later.some(e=>e.writes?.some(w=>w.path.every((k,i)=>i>=path.length||k===path[i]))))return conflict(path)
    }
    // Reconstruct only the editable fields. Never apply a partial inverse to
    // the live candidate or rely on a previously advertised undo_available.
    const fields=structuredClone(editFields(candidate))
    for(const {path,before} of entry.writes){
      if(!Object.hasOwn(fields,path[0])||path.some(k=>Object.hasOwn(Object.prototype,k)))return conflict(path)
      const parents=[fields]
      for(const k of path.slice(0,-1))parents.push(parents.at(-1)[k]??={})
      if(before.present)parents.at(-1)[path.at(-1)]=structuredClone(before.value)
      else{
        delete parents.at(-1)[path.at(-1)]
        for(let i=parents.length-1;i>1&&!Object.keys(parents[i]).length;i--)delete parents[i-1][path[i-1]]
      }
    }
    const affectedParts=[]
    let graph
    try{
      graph=compileDesign(fields.parameters)
      for(const id of ids){
        const prior=entry.before_slice[id]??entry.before_slice
        const restored=graph.cmf_by_part[id],existing=current.cmf_by_part[id]
        if(!restored||!existing||prior.material_id&&restored.material_id!==prior.material_id)return conflict([id])
        const changed=restored.material_id!==existing.material_id
        if(changed)assertStockThickness(graph,id)
        if(changed||entry.op==='assign_material')affectedParts.push(id)
      }
    }catch(error){return {error:error.message}}
    return validatePins(candidate,graph)??{fields,graph,affectedParts}
  }
}

function validHistory(candidate) {
  const ids=new Set()
  let previous=0
  for(const entry of candidate.edit_log??[]){
    if(typeof entry?.op_id!=='string'||!entry.op_id.trim()||ids.has(entry.op_id)||
       !Number.isSafeInteger(entry.seq)||entry.seq<=previous||entry.seq>candidate.draft_seq)return false
    previous=entry.seq
    ids.add(entry.op_id)
  }
  return true
}

// This view never exposes before/after slices, write payloads, messages or actor IDs.
export function editHistoryPage(doc,candidate,{focus_part_id,focus_feature_id,edit_op,edit_cursor,page_size=25},active=candidate.candidate_id){
  if(!Number.isInteger(page_size)||page_size<1||page_size>100)throw Error('INVALID_PAGE')
  const basis={project_id:doc.project_id,candidate_id:candidate.candidate_id,active:candidate.candidate_id===active,
    expected_revision:doc.revision,expected_revision_sha256:doc.head??'',
    draft_seq:candidate.draft_seq??0,draft_digest:computeDraftDigest(candidate)}
  const log=candidate.edit_log??[]
  if(!Array.isArray(log)||!validHistory(candidate)||(!log.length&&basis.draft_seq))
    return {...basis,match:'HISTORY_UNAVAILABLE',items:[],next_cursor:null}
  const matches=log.filter(({op,target})=>
    (edit_op===undefined||op===edit_op)&&
    (focus_part_id===undefined||target?.part_id===focus_part_id||target?.part_ids?.includes(focus_part_id))&&
    (focus_feature_id===undefined||target?.feature_id===focus_feature_id))
  const cursor=offset=>offset+'.'+createHash('sha256')
    .update(JSON.stringify([basis,focus_part_id,focus_feature_id,edit_op,offset,log])).digest('hex')
  const start=edit_cursor===undefined?0:Number(edit_cursor.split('.')[0])
  if(edit_cursor!==undefined&&(!Number.isSafeInteger(start)||start<1||start>=matches.length||edit_cursor!==cursor(start)))
    throw Error('STALE_EDIT_CURSOR')
  const page=matches.slice(start,start+page_size)
  const current=basis.active&&page.some(e=>['set_appearance','assign_material'].includes(e.op))?compileDesign(candidate.parameters):null
  const items=page.map(entry=>{
    const {op,seq,op_id,target,summary,undone}=entry
    const blocker=basis.active?prepareUndo(candidate,entry,current).error:'STALE_CANDIDATE'
    const scope=target?.part_ids?{part_ids:target.part_ids.slice(0,64),part_count:target.part_ids.length}:
      target?.part_id?{part_id:target.part_id,feature_id:target.feature_id??null}:
      target?.undone_op_id?{undone_op_id:target.undone_op_id}:null
    return {op,seq,op_id,target:scope,summary:(summary??op).slice(0,320),undone:Boolean(undone),
      undo_available:!blocker,undo_blocker:blocker??null}
  })
  return {...basis,items,match:matches.length>1?'AMBIGUOUS':matches.length?'UNIQUE':'NO_MATCH',
    next_cursor:start+items.length<matches.length?cursor(start+items.length):null}
}

/**
 * Evaluate feasibility of moving a hole feature by delta_mm along face_local or world coordinates.
 * Report conflicts to the host without changing the candidate.
 */
export function evaluateHoleMoveFeasibility(partSpec, compiledPart, featureId, {
  frame = 'face_local',
  delta_mm = [0, 0],
  min_edge_margin_mm = 0,
  min_web_mm = 0
} = {}) {
  const feats = extractPartFeatures(partSpec, compiledPart, true)
  const target = feats.find(f => f.feature_id === featureId || f.global_id === featureId)
  if (!target) {
    return {
      ok: false,
      error: 'FEATURE_NOT_FOUND',
      part_id: partSpec.id,
      feature_id: featureId,
      available_features: feats.map(f => f.feature_id)
    }
  }
  const axes = target.face_frame
  const size = (compiledPart?.size_mm ?? partSpec.size_mm).map(Number)
  if (!Array.isArray(delta_mm)||![2,3].includes(delta_mm.length)||!delta_mm.every(Number.isFinite)||
      !['face_local','world'].includes(frame))return {ok:false,error:'INVALID_MOVE'}
  const [a,b,c=0]=delta_mm
  const project=u=>a*u[0]+b*u[1]+c*u[2]
  const [dx,dy,dn]=frame==='world'?[axes.u_x,axes.u_y,axes.u_n].map(project):[a,b,c]
  if(Math.abs(dn)>1e-9)return {ok:false,error:'MOVE_OUT_OF_PLANE'}
  const curX = target.local_xy_mm[0]
  const curY = target.local_xy_mm[1]
  const newX = r3(curX + dx)
  const newY = r3(curY + dy)
  if(newX===curX && newY===curY)return {ok:false,error:'NO_OP_MOVE'}
  const r = target.diameter_mm / 2

  const edgeMargins = target.edge_margins_mm ? {
    left_mm: r3(newX - r),
    right_mm: r3(size[0] - (newX + r)),
    bottom_mm: r3(newY - r),
    top_mm: r3(size[1] - (newY + r))
  } : null
  if (![newX,newY,min_edge_margin_mm,min_web_mm].every(Number.isFinite) || min_edge_margin_mm<0 || min_web_mm<0)
    return {ok:false,error:'INVALID_MOVE_LIMIT'}
  const minEdge=edgeClearance(compiledPart?.profile,size,newX,newY,r)
  if (minEdge==null) return {ok:false,error:'EDGE_MARGIN_UNVERIFIED'}

  const conflicts = []
  if (minEdge < min_edge_margin_mm) {
    conflicts.push({
      kind: 'EDGE_MARGIN_VIOLATION',
      min_edge_margin_mm: minEdge==null?null:r3(minEdge),
      required_mm: min_edge_margin_mm,
      edge_margins_mm: edgeMargins
    })
  }

  const siblingResults = []
  for (const other of feats) {
    if (other.feature_id === target.feature_id) continue
    const c2c = Math.hypot(newX - other.local_xy_mm[0], newY - other.local_xy_mm[1])
    const web = c2c - (target.diameter_mm + other.diameter_mm) / 2
    siblingResults.push({
      feature_id: other.feature_id,
      center_distance_mm: r3(c2c),
      web_clearance_mm: r3(web)
    })
    if (web < min_web_mm) {
      conflicts.push({
        kind: 'SIBLING_HOLE_COLLISION_OR_THIN_WEB',
        sibling_feature_id: other.feature_id,
        web_clearance_mm: r3(web),
        required_mm: min_web_mm
      })
    }
  }

  const worldDelta = [
    r3(axes.u_x[0] * dx + axes.u_y[0] * dy),
    r3(axes.u_x[1] * dx + axes.u_y[1] * dy),
    r3(axes.u_x[2] * dx + axes.u_y[2] * dy)
  ]


  return {
    ok: conflicts.length === 0,
    error: conflicts.length ? 'FEATURE_COLLISION_OR_MARGIN_VIOLATION' : null,
    part_id: partSpec.id,
    feature_id: target.feature_id,
    hole_index: target.hole_index,
    before_local_xy_mm: target.local_xy_mm,
    after_local_xy_mm: [newX, newY],
    face_local_delta_mm: [r3(dx), r3(dy)],
    world_delta_mm: worldDelta,
    before_world_center_mm: target.world_center_mm,
    after_world_center_mm: [
      r3(target.world_center_mm[0] + worldDelta[0]),
      r3(target.world_center_mm[1] + worldDelta[1]),
      r3(target.world_center_mm[2] + worldDelta[2])
    ],
    edge_margins_mm: edgeMargins,
    min_edge_margin_mm: minEdge==null?null:r3(minEdge),
    sibling_clearances: siblingResults,
    conflicts,
    constraints: {min_edge_margin_mm,min_web_mm}
  }
}

/**
 * Find the mutable merged part spec for a part_id without altering parts_spec order.
 */
function mergedPartSpec(candidate, partId) {
  const raw = (candidate.parameters?.parts_spec ?? []).find(p => p.id === partId)
  const patch = candidate.parameters?.part_patches?.[partId]
  if (!raw && !patch) return null
  if (patch?._remove) return null
  return { ...raw, ...patch, id:partId }
}

/**
 * Execute a declarative local operation on a candidate draft (mutating a cloned copy first
 * so failures NEVER corrupt the stored candidate!).
 */
export function applyLocalEditOnCandidate(candidateIn, operation, {
  expected_draft_seq = null,
  expected_draft_digest = null,
  actor = 'user'
} = {}) {
  const curSeq = Number(candidateIn.draft_seq ?? 0)
  const curDigest = candidateIn.draft_digest ?? computeDraftDigest(candidateIn)

  if (expected_draft_seq !== null && expected_draft_seq !== undefined && Number(expected_draft_seq) !== curSeq) {
    return {
      ok: false,
      error: 'STALE_DRAFT_CONFLICT',
      reason: `Expected draft_seq=${expected_draft_seq} but current draft_seq=${curSeq}. Late/stale response rejected to protect newer edits.`,
      current_draft_seq: curSeq,
      current_draft_digest: curDigest
    }
  }
  if (expected_draft_digest && expected_draft_digest !== curDigest) {
    return {
      ok: false,
      error: 'STALE_DRAFT_CONFLICT',
      reason: `Expected draft_digest=${expected_draft_digest} but current draft_digest=${curDigest}.`,
      current_draft_seq: curSeq,
      current_draft_digest: curDigest
    }
  }

  const cand = structuredClone(candidateIn)
  cand.pinned_parameters = cand.pinned_parameters ?? {}
  cand.notes = cand.notes ?? []
  cand.edit_log = cand.edit_log ?? []
  cand.part_manufacturing_overrides = cand.part_manufacturing_overrides ?? {}

  const op = operation?.op
  const opId = operation?.op_id ?? `op-${curSeq + 1}-${randomUUID().slice(0, 6)}`
  if(typeof opId!=='string'||!opId.trim())return {ok:false,error:'INVALID_OPERATION_ID'}
  if(cand.edit_log.some(e=>e.op_id===opId))return {ok:false,error:'OPERATION_ID_CONFLICT'}
  const compiledBefore = compileDesign(cand.parameters)

  const checkPinnedGuards = graph => validatePins(cand, graph)

  if (op === 'pin_parameter' || op === 'unpin_parameter') {
    const key = operation.key
    if (!['overall_width_mm','overall_depth_mm','overall_height_mm'].includes(key)) return { ok: false, error: 'PIN_KEY_REQUIRED' }
    if (cand.pinned_parameters[key]?.source==='intent') return {ok:false,error:'USER_CONSTRAINT_LOCKED'}
    if (op==='pin_parameter') {
      if (cand.pinned_parameters[key]?.locked) return {ok:false,error:'UNPIN_BEFORE_REPLACING_LIMIT'}
      if (![operation.min,operation.max,operation.value].some(v=>v!==undefined)) return { ok: false, error: 'PIN_LIMIT_REQUIRED' }
      cand.pinned_parameters[key] = {
        locked: true,
        ...(operation.value !== undefined ? { value: operation.value } : {}),
        ...(operation.max !== undefined ? { max: operation.max } : {}),
        ...(operation.min !== undefined ? { min: operation.min } : {}),
        actor,
        pinned_at: new Date().toISOString()
      }
    } else {
      if (cand.pinned_parameters[key]) cand.pinned_parameters[key].locked = false
    }
    const invalid = validatePins(cand,compiledBefore) ??
      (cand.geometry_check?.status==='PASS' && validatePins(cand,{envelope_mm:cand.geometry_check.bounds_mm}))
    if (invalid) return invalid
    advanceDraft(cand)
    return {
      ok: true,
      op,
      op_id: opId,
      candidate: cand,
      rebuild_required: false,
      affected_parts: [],
      diff: { pinned_parameters: cand.pinned_parameters },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  if (op === 'add_note') {
    cand.notes.push({ text: String(operation.text ?? ''), actor, at: new Date().toISOString() })
    advanceDraft(cand)
    return {
      ok: true,
      op,
      op_id: opId,
      candidate: cand,
      rebuild_required: false,
      affected_parts: [],
      diff: { note_added: operation.text },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  if (op === 'move_feature') {
    const partId = operation.target?.part_id
    const featureId = operation.target?.feature_id
    if (!partId || !featureId) {
      return { ok: false, error: 'TARGET_PART_AND_FEATURE_REQUIRED', available_parts: (compiledBefore.parts_manifest ?? []).map(p => p.id) }
    }
    const partSpec = mergedPartSpec(cand, partId)
    const compiledPart = (compiledBefore.parts_manifest ?? []).find(p => p.id === partId)
    if (!partSpec || !compiledPart) {
      return {
        ok: false,
        error: 'PART_NOT_FOUND',
        part_id: partId,
        available_parts: (compiledBefore.parts_manifest ?? []).map(p => p.id)
      }
    }
    const feas = evaluateHoleMoveFeasibility(partSpec, compiledPart, featureId, {
      frame: operation.frame ?? 'face_local',
      delta_mm: operation.delta_mm ?? [0, 0],
      min_edge_margin_mm: operation.min_edge_margin_mm ?? 0,
      min_web_mm: operation.min_web_mm ?? 0
    })
    if (!feas.ok) {
      return {
        ...feas,
        model_preserved: true,
        current_draft_seq: curSeq,
        current_draft_digest: curDigest
      }
    }
    // Store only the exception in unscaled coordinates. Arrays remain parametric.
    const patch=(cand.parameters.part_patches ??= {})[partId] ??= {}
    const positions=patch.hole_positions ??= {...partSpec.hole_positions}
    const previous=positions[feas.feature_id]
    const [sx,sy]=compiledPart.size_mm.map((x,i)=>x/partSpec.size_mm[i])
    const position={x:feas.after_local_xy_mm[0]/sx,y:feas.after_local_xy_mm[1]/sy}
    positions[feas.feature_id]=position
    let compiledAfter
    try { compiledAfter=compileDesign(cand.parameters) }
    catch(e) {
      if (!/^HOLE_ARRAY_(MARGIN|WEB)/.test(e.message)) throw e
      return {ok:false,error:e.message.split(' ')[0],reason:e.message,model_preserved:true}
    }
    const guard = checkPinnedGuards(compiledAfter)
    if (guard) return { ...guard, model_preserved: true }

    cand.compiled_summary = compiledAfter.summary
    cand.checks_stale = true
    advanceDraft(cand)
    const logEntry = {
      op_id: opId,
      seq: cand.draft_seq,
      op: 'move_feature',
      target: { part_id: partId, feature_id: feas.feature_id, hole_index: feas.hole_index },
      actor,
      before_slice:{part_id:partId,feature_id:feas.feature_id,previous:previous??null},
      after_slice:{part_id:partId,...position},
      summary: `Moved ${partId}::${feas.feature_id} by face_local [${feas.face_local_delta_mm.join(', ')}] mm (world [${feas.world_delta_mm.join(', ')}] mm)`,
      applied_at: new Date().toISOString(),
      undone: false
    }
    cand.edit_log.push(logEntry)

    return {
      ok: true,
      op: 'move_feature',
      op_id: opId,
      candidate: cand,
      rebuild_required: true,
      affected_parts: [partId],
      reused_parts: (compiledAfter.parts_manifest ?? []).map(p => p.id).filter(id => id !== partId),
      measurement: feas,
      diff: {
        part_id: partId,
        feature_id: feas.feature_id,
        before_local_xy_mm: feas.before_local_xy_mm,
        after_local_xy_mm: feas.after_local_xy_mm,
        world_delta_mm: feas.world_delta_mm,
        overall_bounds_mm: compiledAfter.envelope_mm,
        overall_height_preserved: compiledAfter.envelope_mm[2] === compiledBefore.envelope_mm[2]
      },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  if (op === 'set_appearance') {
    const ids=operation.target?.part_ids??[operation.target?.part_id]
    if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length||
       operation.target?.part_ids&&operation.target.part_id)throw Error('TARGET_PART_REQUIRED')
    if(['source','density_kg_m3','process_id','temper','coating_thickness_um','surface_treatment','specification'].some(k=>Object.hasOwn(operation,k)))throw Error('USE_ASSIGN_MATERIAL')
    const requested=visualFields(operation.cmf,{reset:true})
    for(const k of ['color_hex','finish','roughness','metalness','surface_pattern','clearcoat','clearcoat_roughness','grain_seed','grain_angle_deg','grain_scale_mm'])
      if(Object.hasOwn(operation,k))requested[k]=operation[k]
    if(operation.cmf_color_hex!=null)requested.color_hex=operation.cmf_color_hex
    const changes=visualFields(requested,{reset:true})
    if(!Object.keys(changes).length&&!operation.material_id)throw Error('MATERIAL_CHANGES_REQUIRED')
    const before=structuredClone(editFields(cand)),previous={},p=cand.parameters
    let physical=false
    for(const id of ids){
      if(!Object.hasOwn(compiledBefore.cmf_by_part,id)||!p.parts_spec.some(s=>s.id===id)&&!p.part_patches?.[id]?.shape)throw Error('PART_NOT_FOUND '+id)
      const current=compiledBefore.cmf_by_part[id]
      previous[id]={color_hex:current.color_hex,material_id:current.material_id}
      const patch=structuredClone(p.part_patches?.[id]??{})
      const replacing=operation.material_id!=null&&current.material_id!==operation.material_id
      if(replacing){
        const mat=resolveAnyMaterial(operation.material_id)
        patch.material_id=mat.id
        delete patch.cmf
        // Retain declared constraints and processes so material changes cannot bypass DFM.
        const override=cand.part_manufacturing_overrides[id]
        if(override?.material_id)override.material_id=mat.id
        physical=true
      }
      const cmf={...patch.cmf}
      for(const [k,v] of Object.entries(changes)){
        if(v===null)delete cmf[k]
        else if(replacing||v!==current[k])cmf[k]=v
      }
      if(Object.keys(cmf).length)patch.cmf=cmf
      else delete patch.cmf
      if(Object.keys(patch).length)(p.part_patches??={})[id]=patch
      else if(p.part_patches)delete p.part_patches[id]
    }
    const compiledAfter=compileDesign(p)
    if(physical)for(const id of ids)
      if(compiledAfter.cmf_by_part[id].material_id!==compiledBefore.cmf_by_part[id].material_id)assertStockThickness(compiledAfter,id)
    const writes=fieldWrites(before,editFields(cand))
    if(!writes.length)return operation.require_distinct?{ok:false,error:'NO_OP_APPEARANCE_CHANGE'}:{ok:true,unchanged:true}
    const violation=checkPinnedGuards(compiledAfter)
    if(violation)return {ok:false,...violation}
    const id=ids[0],next=compiledAfter.cmf_by_part[id]
    cand.compiled_summary=compiledAfter.summary
    if(physical)cand.checks_stale=true
    advanceDraft(cand)
    cand.edit_log.push({op_id:opId,seq:cand.draft_seq,op,actor,target:structuredClone(operation.target),
      writes,base_digest:curDigest,before_slice:previous,after_slice:changes,
      summary:'Updated '+ids.join(', ')+' · '+Object.keys(changes).join(', ')+(physical?' · material':''),
      applied_at:new Date().toISOString(),undone:false})
    return {ok:true,op,op_id:opId,candidate:cand,appearance_only:!physical,rebuild_required:physical,
      affected_parts:physical?ids:[],reused_parts:compiledAfter.parts_manifest.map(p=>p.id),
      diff:{target:id,part_ids:ids,material_id:next.material_id,before_color_hex:previous[id].color_hex,
        after_color_hex:next.color_hex,color_delta_rgb:r3(colorRgbDelta(previous[id].color_hex,next.color_hex)),physical_checks_invalidated:physical},
      draft_seq:cand.draft_seq,draft_digest:cand.draft_digest}
  }

  if (op === 'selective_undo') {
    const {target_op_id,target_op_type}=operation
    if(typeof target_op_id!=='string'||!target_op_id.trim())return {ok:false,error:'TARGET_OP_ID_REQUIRED'}
    if(!validHistory(cand))return {ok:false,error:'HISTORY_UNAVAILABLE'}
    const targetEntry=cand.edit_log.find(e=>e.op_id===target_op_id)
    if(!targetEntry||target_op_type&&targetEntry.op!==target_op_type)return {ok:false,error:'NO_MATCHING_OPERATION_TO_UNDO'}
    const inverse=prepareUndo(cand,targetEntry,compiledBefore)
    if(inverse.error)return {ok:false,...inverse}

    const {fields,affectedParts,graph:compiledAfter}=inverse
    Object.assign(cand,fields)
    const rebuildRequired=affectedParts.length>0
    if(rebuildRequired)cand.checks_stale=true
    targetEntry.undone = true
    targetEntry.undone_at = new Date().toISOString()
    cand.compiled_summary = compiledAfter.summary
    advanceDraft(cand)
    cand.edit_log.push({
      op_id: opId,
      seq: cand.draft_seq,
      op: 'selective_undo',
      target: { undone_op_id: targetEntry.op_id, undone_op: targetEntry.op },
      actor,
      summary: `Selectively undid ${targetEntry.op} (${targetEntry.op_id}) while preserving orthogonal edits`,
      applied_at: new Date().toISOString(),
      undone: false
    })

    const preservedOps = cand.edit_log
      .filter(e => !e.undone && e.op !== 'selective_undo' && e.seq > targetEntry.seq)
      .map(e => ({ op_id: e.op_id, op: e.op, summary: e.summary }))

    return {
      ok: true,
      op: 'selective_undo',
      op_id: opId,
      candidate: cand,
      appearance_only: targetEntry.op==='set_appearance'&&!rebuildRequired,
      undone_op: { op_id: targetEntry.op_id, op: targetEntry.op, summary: targetEntry.summary },
      preserved_subsequent_ops: preservedOps,
      rebuild_required: rebuildRequired,
      affected_parts: affectedParts,
      reused_parts: (compiledAfter.parts_manifest ?? []).map(p => p.id).filter(id => !affectedParts.includes(id)),
      diff: {
        undone_op_id: targetEntry.op_id,
        restored_slice: targetEntry.before_slice,
        overall_bounds_mm: compiledAfter.envelope_mm
      },
      draft_seq: cand.draft_seq,
      draft_digest: cand.draft_digest
    }
  }

  return { ok: false, error: `UNSUPPORTED_LOCAL_OP ${op}` }
}

export function validatePins(candidate,graph){
  for(const [i,key] of ['overall_width_mm','overall_depth_mm','overall_height_mm'].entries()){
    const name=['width','depth','height'][i]
    const limits=[candidate.dimension_limits?.['max_'+name+'_mm']?.value,candidate.parameters?.['max_overall_'+name+'_mm']].filter(v=>v!=null)
    if (limits.some(limit=>!Number.isFinite(limit)||!Number.isFinite(graph.envelope_mm?.[i])||graph.envelope_mm[i]>limit+0.001))
      return {ok:false,error:'PINNED_PARAMETER_VIOLATION',key,actual:graph.envelope_mm?.[i]}
    const pin=candidate.pinned_parameters?.[key]
    if(!pin?.locked) continue
    const values=[pin.value,pin.min,pin.max].filter(v=>v!==undefined)
    if(!values.length || values.some(v=>!Number.isFinite(v)||v<0) || pin.value===0 || pin.max===0 ||
       pin.min>pin.max || pin.value<pin.min || pin.value>pin.max)
      return {ok:false,error:'INVALID_PIN_LIMIT',key}
    const actual=graph.envelope_mm?.[i]
    if(!Number.isFinite(actual) || (pin.max!=null && !(actual<=pin.max+0.001)) ||
      (pin.min!=null && !(actual>=pin.min-0.001)) ||
      (pin.value!=null && !(Math.abs(actual-pin.value)<=0.001)))
      return {ok:false,error:'PINNED_PARAMETER_VIOLATION',key,actual,reason:'Locked dimension '+key+' violated'}
  }
  return null
}
