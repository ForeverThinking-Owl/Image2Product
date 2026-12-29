import {reviewState,reviewTarget} from './visual-review.mjs'
import { compileDesign, implicitArrayDepth, extractPartManufacturingSpecs, checkSheetDeclarations, checkStoredFloor } from './compile.mjs'
// Derived Product Working State (LivingProductState) backed by immutable DesignRevision
// records (store.mjs / journal.mjs) plus non-invasive exploration sidecar (.imagine2product/ai-native/).
import { advanceDraft,assertAllStockThickness,computeDraftDigest,validatePins } from './local-edit.mjs'
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile, appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readHistory } from './store.mjs'
import { describe, locked, digest, implementation, bytesAt, markStale } from './journal.mjs'
import {
  dimensionLimits, extractConfirmedRequirements,
  extractProposedParameters,
  extractUnknowns,
  nowIso,
  stableHash
} from './intent.mjs'
import { loadAllDfmEvidence, evaluateSelectiveEvidenceValidity, dfmMethodVersion } from '../engineering/dfm-evidence.mjs'

export const LIVING_PRODUCT_SCHEMA = 'i2p-living-product/2'

async function readJsonOr(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return fallback
    throw e
  }
}

async function atomicJson(file, value) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  const payload = JSON.stringify(value, null, 2) + '\n'
  await writeFile(tmp, payload, 'utf8')
  try {
    await rename(tmp, file)
  } catch (e) {
    await unlink(tmp).catch(() => {})
    throw e
  }
}

export function aiNativeDir(head) {
  return join(head.base, 'ai-native')
}

export async function ensureAiNativeStore(head) {
  const dir = aiNativeDir(head)
  await mkdir(join(dir, 'candidates'), { recursive: true })
  return dir
}

export async function loadIntent(head) {
  return readJsonOr(join(aiNativeDir(head), 'intent.json'), null)
}

export async function saveIntent(head, intent) {
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'intent.json'), intent)
  return intent
}

function checkStoredDepth(candidate){
  const issue=storedDepthIssue(candidate)
  if(issue)throw Error(issue)
}

export function effectiveGeometry(candidate){
  const geometry=candidate.geometry_check
  const violation=geometry?.bounds_mm&&validatePins(candidate,{envelope_mm:geometry.bounds_mm})
  return violation?{...geometry,status:'FAIL',violation}:geometry
}

function storedDepthIssue(candidate){
  const p=candidate?.parameters
  for(const part of [...(p?.parts_spec??[]),...Object.values(p?.part_patches??{})]){
    const i=part?.hole_arrays?.findIndex(implicitArrayDepth)
    if(i>=0)return 'HOLE_DEPTH_DECISION_REQUIRED '+part.id+'.hole_arrays['+i+']: previously through, now blind. Choose an explicit declaration in a new candidate.'
  }
}

export async function listCandidates(head) {
  const dir = join(aiNativeDir(head), 'candidates')
  let entries = []
  try {
    entries = await readdir(dir)
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  const list = []
  for (const name of entries.filter(f => f.endsWith('.json')).sort()) {
    const item = await readJsonOr(join(dir, name), null)
    if (item) { checkStoredFloor(item); list.push(item) }
  }
  list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  return list
}

export async function loadCandidate(head, candidateId) {
  if (!candidateId || !/^[A-Za-z0-9_-]{2,64}$/.test(candidateId)) {
    throw new Error('INVALID_CANDIDATE_ID')
  }
  const data = await readJsonOr(join(aiNativeDir(head), 'candidates', `${candidateId}.json`), null)
  if (!data) throw new Error(`CANDIDATE_NOT_FOUND ${candidateId}`)
  checkStoredDepth(data)
  checkStoredFloor(data)
  return data
}

// Called inside the project write lock, after replay detection.
export async function checkDraftVersion(head, candidate, seq, digest) {
  if (!Number.isSafeInteger(seq) || !digest) throw Error('DRAFT_VERSION_REQUIRED')
  if ((await loadMeta(head)).active_candidate_id !== candidate.candidate_id) throw new Error('STALE_CANDIDATE')
  if (seq!==(candidate.draft_seq??0) || digest!==computeDraftDigest(candidate))
    throw Error('STALE_DRAFT_CONFLICT')
}
export function assertExpectedRevision(head, expected_revision, expected_revision_sha256) {
  if (expected_revision !== undefined && expected_revision !== head.doc.revision) {
    throw new Error(`STALE_REVISION expected=${expected_revision} actual=${head.doc.revision}`)
  }
  if (expected_revision_sha256 !== undefined && expected_revision_sha256 !== (head.doc.head ?? '')) {
    throw new Error('STALE_REVISION_SHA256')
  }
}

export async function saveDraft(head,candidate,{invalidateGeometry=false,invalidateEngineering=true,record}={}){
  if (invalidateGeometry) candidate.geometry_check=null
  if (invalidateEngineering) {
    candidate.engineering_checks=[]
    candidate.checks_stale=true
  }
  advanceDraft(candidate)
  record?.(candidate)
  candidate.updated_at=nowIso()
  return saveCandidate(head,candidate)
}

export async function currentDelivery(head,candidate,latest){
  const binding=candidate.pending_proposal?.binding
  if(!binding||binding.implementation!==implementation)return false
  const capture=captureDelivery(candidate.candidate_id)
  return binding.delivery===digest(await capture(head,binding,latest,binding.step))
}

export function proposalMatches(head,c,d) {
  const p=c?.pending_proposal
  return Boolean(p && d?.kind==='COMMIT_REVISION_APPROVAL' && d.status==='OPEN' &&
    d.candidate_id===c.candidate_id && p.decision_id===d.decision_id &&
    d.draft_seq===p.draft_seq&&d.draft_digest===p.draft_digest&&
    d.expected_revision===p.expected_revision&&d.expected_revision_sha256===p.expected_revision_sha256&&
    p.preview_sha256===d.preview_sha256 && p.expected_revision===head.doc.revision &&
    p.expected_revision_sha256===(head.doc.head??'') && !c.failed_edits?.length &&
    p.draft_seq===(c.draft_seq??0) && p.draft_digest===computeDraftDigest(c))
}

function feedback(ledger) {
  return ledger.pending.filter(d=>d.kind==='COMMIT_REVISION_APPROVAL'&&d.status==='REJECTED')
    .map(({question,...d})=>({...d,reason:d.reason??null,reason_provided:Boolean(d.reason)}))
}

// The published journal wins over sidecars. Repair interrupted proposal writes
// only after reconciling the current formal approval under the writer lock.
async function repairProposals(head,candidates,ledger) {
  let dirty=false
  for (const d of ledger.pending) {
    if(d.kind!=='COMMIT_REVISION_APPROVAL'||d.status!=='OPEN')continue
    if(!proposalMatches(head,candidates.find(c=>c.candidate_id===d.candidate_id),d)){
      d.status='SUPERSEDED';dirty=true
    }
  }
  if(dirty)await saveDecisions(head,ledger)
  for(const c of candidates)if(c.pending_proposal&&!ledger.pending.some(d=>proposalMatches(head,c,d))){
    c.pending_proposal=null
    if(c.status==='PROPOSED_REVISION')c.status='EXPLORING'
    await saveCandidate(head,c)
  }
}

// The caller holds the project lock. A digest alone is insufficient: a
// no-op request can share another edit's digest, but never its operation.
function matchingWrite(head,item,candidate,d){
  const ctx=item.selection_context
  if(!d||candidate?.request_results?.[item.request_id]?.draft_seq!==d.draft_seq)return false
  let proof
  try{proof=writeEvidence(item,candidate)}catch{return false}
  return d?.kind==='COMMIT_REVISION_APPROVAL'&&d.preview_sha256&&d.decision_id&&
    (!ctx?.project_id||ctx.project_id===head.doc.project_id)&&ctx?.candidate_id===d.candidate_id&&
    ctx.revision===d.expected_revision&&(ctx.revision_sha256??'')===d.expected_revision_sha256&&
    proof?.outcome==='DRAFT_WRITTEN'&&proof.draft_digest===d.draft_digest
}

// Separate persisted transport facts from the business outcome. A completed
// write may survive its sender. Neither a timeout nor a transport ACK proves it.
export function writeEvidence(item,candidate){
  const proof=candidate?.request_results?.[item.request_id]
  const ops=candidate?.edit_log?.filter(e=>e.request_id===item.request_id)??[]
  if(!proof&&!ops.length)return
  const ctx=item.selection_context
  if(proof?.hash&&proof.draft_digest&&Number.isSafeInteger(proof.draft_seq)&&
     proof.draft_seq<=candidate.draft_seq&&ctx.candidate_id===candidate.candidate_id&&
     (proof.draft_seq!==candidate.draft_seq||proof.draft_digest===computeDraftDigest(candidate))){
    if(proof.outcome==='SATISFIED'&&proof.unchanged&&!ops.length&&!proof.op_id&&
       proof.draft_seq===ctx.draft_seq&&proof.draft_digest===ctx.draft_digest)return proof
    if(proof.outcome==='DRAFT_WRITTEN'&&!proof.unchanged&&proof.op_id&&ops.length===1&&
       ops[0].op_id===proof.op_id&&ops[0].seq===proof.draft_seq&&proof.draft_seq===ctx.draft_seq+1)return proof
  }
  throw Error('REVIEW_REQUEST_EVIDENCE_MANUALLY')
}

// Call after decision reconciliation under the same project lock. Report
// changed rows only, otherwise reading /state would itself trigger a new event.
export function recoverDelivery(meta,item,record,candidate,action){
  if(!['SAVED','RECEIVED','PROCESSING'].includes(item.status)||
     item.next_action==='REVIEW_REQUEST_EVIDENCE_MANUALLY')return false
  const now=Date.now(),lease=meta.claims?.[item.request_id]
  const expired=lease&&lease.until<=now
  const set=fields=>{
    if(Object.keys(fields).every(k=>item[k]===fields[k]))return false
    Object.assign(item,fields)
    return true
  }
  if(action||expired){
    let proof
    try{proof=writeEvidence(item,candidate)}
    catch{return set({next_action:'REVIEW_REQUEST_EVIDENCE_MANUALLY'})}
    if(proof){
      if(!lease?.owner||lease.generation!==item.claim_generation||item.decision_id||
         item.op_id&&item.op_id!==proof.op_id||item.outcome&&item.outcome!==proof.outcome)
        return set({next_action:'REVIEW_REQUEST_EVIDENCE_MANUALLY'})
      return set({op_id:proof.op_id,outcome:proof.outcome,status:'DONE',delivery_reason:undefined,next_action:undefined})
    }
    if(action==='cancel')return set({status:'FAILED',outcome:'CANCELLED',delivery:'CANCELLED',
      next_action:undefined,delivery_reason:undefined})
  }
  if(item.delivery==='REVOKED')return false
  if(item.delivery==='SENDING'&&record.deadline<=now)
    return set({delivery:'UNKNOWN',delivery_reason:'SEND_TIMEOUT',next_action:'RECONCILE'})
  if(expired)return set({delivery_reason:'CLAIM_EXPIRED',next_action:'RECONCILE'})
  if(!lease&&record.expires<=now&&(['ACCEPTED','SUBMITTED','RESERVED'].includes(item.delivery)||
      item.next_action==='WAIT_FOR_IDLE'))
    return set({delivery:item.delivery==='RESERVED'?'BLOCKED':item.delivery,
      delivery_reason:'REFERENCE_EXPIRED',next_action:'RECONCILE'})
  return false
}

async function recoverDeliveries(head,meta,candidates){
  if(!meta.workspace_delivery)return
  const messages=new Map(meta.workspace_messages?.map(m=>[m.request_id,m]))
  const byId=new Map(candidates.map(c=>[c.candidate_id,c]))
  let dirty=false
  for(const record of Object.values(meta.workspace_delivery)){
    const item=messages.get(record.id)
    if((item?.bound||item?.paired)&&recoverDelivery(meta,item,record,byId.get(item.selection_context?.candidate_id)))
      dirty=true
  }
  if(dirty)await saveMeta(head,meta)
}

// Also recover a crash between saving a preview and saving its receipt.
export async function reconcileRequests(head,meta,ledger,history,candidates,late){
  // A transport may have completed or recovered the write before the human
  // opened its preview. Keep the explicit claimant path for legacy manual edits.
  const requests=meta.workspace_messages?.filter(m=>m===late||['AWAITING_CONFIRMATION','PROCESSING','RECEIVED'].includes(m.status)||
    (m.bound||m.paired)&&m.purpose==='TARGETED'&&m.status==='DONE'&&m.outcome==='DRAFT_WRITTEN'&&
    m.op_id&&!m.decision_id&&!m.decision_status)
  if(!requests?.length)return
  ledger??=await loadDecisions(head)
  if(!ledger.pending.length)return
  candidates??=await listCandidates(head)
  let changed=false
  for(const item of requests){
    const ctx=item.selection_context
    const candidate=candidates.find(c=>c.candidate_id===ctx?.candidate_id)
    const proof=candidate?.request_results?.[item.request_id]
    if(!proof)continue
    if(item.status!=='AWAITING_CONFIRMATION'){
      if(proof.outcome!=='DRAFT_WRITTEN')continue
      const related=ledger.pending.filter(d=>d.kind==='COMMIT_REVISION_APPROVAL'&&
        d.candidate_id===candidate.candidate_id&&d.draft_seq===proof.draft_seq&&d.draft_digest===proof.draft_digest)
      if(!related.length)continue
      item.next_action='REVIEW_REQUEST_EVIDENCE_MANUALLY'
      const lease=meta.claims?.[item.request_id]
      if(!lease||!lease.owner||(lease.generation??1)!==(item.claim_generation??1))continue
      if(related.length!==1||!matchingWrite(head,item,candidate,related[0]))continue
      if(item===late&&(!['ANSWERED','REJECTED','SUPERSEDED'].includes(related[0].status)||
        item.op_id!==proof.op_id||item.outcome!==proof.outcome))continue
      const [d]=related
      if(!['OPEN','ANSWERED','REJECTED','SUPERSEDED'].includes(d.status)||
         d.status==='OPEN'&&!proposalMatches(head,candidate,d)||
         ledger.pending.some(other=>other!==d&&other.decision_id===d.decision_id))continue
      if(meta.workspace_messages.some(other=>other!==item&&matchingWrite(head,other,candidate,d)))continue
      const binding={decision_id:d.decision_id,preview_sha256:d.preview_sha256,project_id:head.doc.project_id,
        proof_hash:proof.hash,op_id:proof.op_id,outcome:proof.outcome}
      if(Object.entries(binding).some(([key,value])=>item[key]!=null&&item[key]!==value))continue
      delete item.next_action
      Object.assign(item,binding,{status:'AWAITING_CONFIRMATION'})
      changed=true
    }
    const matches=ledger.pending.filter(d=>d.decision_id===item.decision_id)
    const d=matches.length===1&&matches[0]
    if(!matchingWrite(head,item,candidate,d)||item.preview_sha256!==d.preview_sha256||
      item.proof_hash!==proof.hash||item.project_id!==head.doc.project_id||
      item.op_id!==proof.op_id||item.outcome!==proof.outcome||d.status==='OPEN')continue
    history??=await readHistory(head)
    const rows=history.filter(h=>h.row.approval?.decision_ref===d.decision_id)
    const records=ledger.records.filter(v=>v.decision_ref===d.decision_id)
    if((d.status==='SUPERSEDED'||d.status==='REJECTED'&&d.actor==='workspace_user'&&d.answered_at)&&!rows.length&&!records.length){
      item.status='FAILED'
    }else if(d.status==='ANSWERED'&&rows.length===1&&records.length===1){
      const {row,pin}=rows[0],a=row.approval,rec=records[0]
      if(row.project_id!==head.doc.project_id||row.revision!==d.expected_revision+1||
        (row.previous??'')!==d.expected_revision_sha256||row.preview_sha256!==d.preview_sha256||
        a.approved!==true||a.actor!=='workspace_user'||a.candidate_id!==d.candidate_id||
        a.draft_seq!==d.draft_seq||a.draft_digest!==d.draft_digest||
        rec.revision_sha256!==pin||rec.revision!==row.revision||rec.approved!==true||
        rec.actor!==a.actor||rec.preview_sha256!==d.preview_sha256)continue
      Object.assign(item,{status:'DONE',revision:row.revision,revision_sha256:pin})
    }else continue
    item.decision_status=d.status
    changed=true
  }
  if(changed&&(!late||late.decision_status))await saveMeta(head,meta)
}

export async function saveCandidate(head, candidate) {
  if (!candidate?.candidate_id || !/^[A-Za-z0-9_-]{2,64}$/.test(candidate.candidate_id)) {
    throw new Error('INVALID_CANDIDATE_ID')
  }
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'candidates', `${candidate.candidate_id}.json`), candidate)
  if(!candidate.pending_proposal && candidate.status!=='COMMITTED'){
    const ledger=await loadDecisions(head)
    let changed=false
    for(const d of ledger.pending)if(d.kind==='COMMIT_REVISION_APPROVAL'&&d.status==='OPEN'&&d.candidate_id===candidate.candidate_id){
      d.status='SUPERSEDED';changed=true
    }
    if(changed)await saveDecisions(head,ledger)
  }
  return candidate
}

export async function loadMeta(head) {
  return (await readJsonOr(join(aiNativeDir(head), 'meta.json'), null)) ?? {
    active_candidate_id: null,
    updated_at: null
  }
}

export async function saveMeta(head, meta) {
  await ensureAiNativeStore(head)
  const next = { ...meta, updated_at: nowIso() }
  await atomicJson(join(aiNativeDir(head), 'meta.json'), next)
  return next
}

export async function loadDecisions(head) {
  return (await readJsonOr(join(aiNativeDir(head), 'decisions.json'), null)) ?? {
    pending: [],
    records: []
  }
}

export async function saveDecisions(head, decisions) {
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'decisions.json'), decisions)
  return decisions
}

// Idempotent repair of sidecar metadata from an already published human-approved
// immutable revision. Caller holds the project writer lock; never advances HEAD.
export async function reconcileCommit(head,item,candidate,decisions) {
  const {row,pin}=item,approval=row.approval
  if(!approval?.approved||approval.actor!=='workspace_user')return
  if(head.doc.head===pin&&candidate?.candidate_id===approval.candidate_id&&
      candidate.pending_proposal?.preview_sha256===row.preview_sha256&&
      candidate.draft_seq===approval.draft_seq&&computeDraftDigest(candidate)===approval.draft_digest){
    candidate.status='COMMITTED'
    candidate.committed_revision=row.revision
    candidate.committed_revision_sha256=pin
    candidate.pending_proposal=null
    candidate.updated_at=nowIso()
    await saveCandidate(head,candidate)
  }
  if(decisions.records.some(r=>r.revision_sha256===pin&&r.decision_ref===approval.decision_ref))return
  for(const d of decisions.pending){
    if(d.decision_id===approval.decision_ref&&d.preview_sha256===row.preview_sha256){
      d.status='ANSWERED';d.answered_at=nowIso()
    }
  }
  decisions.records.push({record_id:'APR-'+pin,kind:'APPROVAL_RECORD',decision_ref:approval.decision_ref,
    actor:approval.actor,approved:true,revision:row.revision,revision_sha256:pin,
    preview_sha256:row.preview_sha256,recorded_at:row.created})
  await saveDecisions(head,decisions)
  await appendWorkLoopEntry(head,{stage:'Execute',tool:'commit_revision',request_id:row.request_id,
    candidate_id:approval.candidate_id,new_revision:row.revision,new_revision_sha256:pin,outcome:'REVISION_COMMITTED'})
}

export async function loadVisualState(head) {
  return readJsonOr(join(aiNativeDir(head), 'visual-state.json'), null)
}

export async function saveVisualState(head, visualState) {
  await ensureAiNativeStore(head)
  await atomicJson(join(aiNativeDir(head), 'visual-state.json'), visualState)
  return visualState
}

export async function loadIdempotency(head) {
  return (await readJsonOr(join(aiNativeDir(head), 'idempotency.json'), null)) ?? {}
}

export async function readIdempotentResult(head,toolName,requestId,inputPayload,table) {
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{3,96}$/.test(requestId))
    throw Error('VALID_REQUEST_ID_REQUIRED')
  const key=`${toolName}:${requestId}`
  const prior=(table??await loadIdempotency(head))[key]
  if(!prior)return null
  if(prior.input_sha256!==stableHash(inputPayload))throw Error('IDEMPOTENCY_CONFLICT '+key)
  return {...prior.result,replayed:true}
}
export async function checkOrRecordIdempotency(head, toolName, requestId, inputPayload, executor) {
  const table=await loadIdempotency(head)
  // Both routes are exposed through update_parameter. Switching payload
  // shape cannot turn a replay into a second edit.
  const sibling=toolName==='update_parameter'?'apply_local_edit':
    toolName==='apply_local_edit'?'update_parameter':null
  if(sibling&&table[sibling+':'+requestId])throw Error('IDEMPOTENCY_CONFLICT '+toolName+':'+requestId)
  const replay=await readIdempotentResult(head,toolName,requestId,inputPayload,table)
  if(replay)return replay
  const key=`${toolName}:${requestId}`, inputSha=stableHash(inputPayload)
  const result = await executor()
  await ensureAiNativeStore(head)
  table[key] = {
    tool: toolName,
    request_id: requestId,
    input_sha256: inputSha,
    recorded_at: nowIso(),
    result
  }
  await atomicJson(join(aiNativeDir(head), 'idempotency.json'), table)
  return { ...result, replayed: false }
}

export async function appendWorkLoopEntry(head, entry) {
  await ensureAiNativeStore(head)
  const line = JSON.stringify({ ...entry, recorded_at: entry.recorded_at ?? nowIso() }) + '\n'
  await appendFile(join(aiNativeDir(head), 'workloop.jsonl'), line, 'utf8')
}

export async function readRecentWorkLoopEntries(head, limit = 25) {
  try {
    const raw = await readFile(join(aiNativeDir(head), 'workloop.jsonl'), 'utf8')
    const lines = raw.trim().split(/\r?\n/).filter(Boolean)
    return lines.slice(-limit).map(l => JSON.parse(l))
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
}

export async function listRevisionEvidenceSlots(head, revisionSha) {
  if (!revisionSha) return []
  const dir = join(head.base, `evidence-${revisionSha}`)
  let entries = []
  try {
    entries = await readdir(dir)
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  const slots = []
  for (const name of entries.filter(f => f.endsWith('.json')).sort()) {
    const rec = await readJsonOr(join(dir, name), null)
    const {id,...body}=rec??{}
    if(body.revision_sha256!==revisionSha||digest(body)!==id)throw Error('INVALID_EVIDENCE')
    {
      slots.push({
        dependencies:rec.dependencies,
        slot: rec.slot,
        id: rec.id,
        algorithm: rec.receipt?.algorithm ?? null,
        revision_sha256: rec.revision_sha256,
        assessment: rec.assessment ?? null
      })
    }
  }
  return markStale(slots)
}

/**
 * Derives LivingProductState from (reconciling published approval receipts if needed):
 *   1. Formal immutable DesignRevision store (store.mjs / journal.mjs / evidence)
 *   2. Active exploration candidates (candidates/*.json)
 *   3. Structured ProductIntent, decisions, visual interface state, and recent workloop entries.
 * Never mutates HEAD or treats temporary exploration as an official DesignRevision.
 */
export async function deriveLivingProductState(runsRoot, projectId, args={}) {
  return locked(runsRoot, projectId, async head => {
    assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
    const history = await readHistory(head)
    const formal = await describe(head, false, history)
    const currentRevSha = head.doc.head
    const currentRevNum = head.doc.revision

    const [intent, candidates, meta, decisions, visualState, recentOps, currentEvidence, dfmEvidenceRecords] = await Promise.all([
      loadIntent(head),
      listCandidates(head),
      loadMeta(head),
      loadDecisions(head),
      loadVisualState(head),
      readRecentWorkLoopEntries(head, 20),
      listRevisionEvidenceSlots(head, currentRevSha),
      loadAllDfmEvidence(head.base)
    ])

    checkStoredDepth(candidates.find(c=>c.candidate_id===meta.active_candidate_id))
    if(history[0]?.row.approval)
      await reconcileCommit(head,history[0],candidates.find(c=>c.candidate_id===history[0].row.approval.candidate_id),decisions)

    await repairProposals(head,candidates,decisions)
    await reconcileRequests(head,meta,decisions,history,candidates)
    await recoverDeliveries(head,meta,candidates)

    // Also inspect prior revision evidence to explicitly surface evidence invalidation on revision changes
    const priorRow = history[1] ?? null
    const priorEvidence = priorRow ? await listRevisionEvidenceSlots(head, priorRow.pin) : []

    const activeCandidate =
      candidates.find(c => c.candidate_id === meta.active_candidate_id) ??
      null

    if(activeCandidate){
      activeCandidate.last_local_failure=activeCandidate.failed_edits?.at(-1)??null
      const geometry=activeCandidate.geometry_check=effectiveGeometry(activeCandidate)
      if(geometry?.bounds_mm)activeCandidate.compiled_summary.envelope_mm=geometry.bounds_mm
    }
    const confirmed_requirements = extractConfirmedRequirements(intent)
    const proposed_parameters = extractProposedParameters(intent, activeCandidate)
    const unknowns = extractUnknowns(intent)

    // Structure view prefers committed revision when active candidate matches it, else shows active exploration structure clearly tagged
    const committedStructure = formal.model
      ? {
          source: 'committed_revision',
          revision: currentRevNum,
          revision_sha256: currentRevSha,
          method: formal.method,
          envelope_mm: formal.observed?.dimensions_mm ?? null,
          part_ids: formal.parts ?? [],
          joint_count: Object.keys(formal.inputs?.connections ?? {}).length
        }
      : null

    const candidateStructure = activeCandidate?.compiled_summary
      ? {
          source: 'active_candidate_exploration',
          candidate_id: activeCandidate.candidate_id,
          status: activeCandidate.status,
          ...activeCandidate.compiled_summary
        }
      : null

    const product_structure = {
      committed: committedStructure,
      exploration: candidateStructure
    }

    const material_assignments = activeCandidate?.material_assignments ?? {}

    // Collect real known_issues from blockers, failed checks, and requirement conflicts
    const known_issues = []
    for (const b of formal.blockers ?? []) {
      known_issues.push({
        issue_id: `REV_BLOCKER_${b.metric ?? b.code ?? 'UNKNOWN'}_${b.target ?? 'MODEL'}`,
        source: 'committed_revision',
        severity: b.status === 'FAIL' ? 'BLOCKER' : 'MAJOR',
        status: b.status ?? 'OPEN',
        metric: b.metric ?? b.code ?? 'BLOCKER',
        target: b.target ?? 'model',
        detail: b
      })
    }
    if (activeCandidate?.geometry_check && activeCandidate.geometry_check.status !== 'PASS') {
      known_issues.push({
        issue_id: `CAND_GEOM_${activeCandidate.candidate_id}`,
        source: 'active_candidate',
        severity: 'BLOCKER',
        status: activeCandidate.geometry_check.status,
        metric: 'GEOMETRY_CHECK',
        target: activeCandidate.candidate_id,
        detail: activeCandidate.geometry_check
      })
    }
    for (const chk of activeCandidate?.engineering_checks ?? []) {
      if (chk.status === 'FAIL' || chk.status === 'INCOMPLETE') {
        known_issues.push({
          issue_id: `CAND_ENG_${chk.check_id}`,
          source: 'active_candidate',
          severity: chk.status === 'FAIL' ? 'BLOCKER' : 'MAJOR',
          status: chk.status,
          metric: chk.algorithm,
          target: chk.target ?? activeCandidate.candidate_id,
          detail: chk
        })
      }
    }
    // Track invalidated prior-revision evidence explicitly
    const invalidatedPriorEvidence =
      currentRevNum > 1 && priorRow
        ? {
            prior_revision: priorRow.row.revision,
            prior_revision_sha256: priorRow.pin,
            invalidated_categories: history[0]?.row?.changes?.invalidated ?? ['evidence', 'picks', 'drawings', 'approval'],
            prior_evidence_slots: priorEvidence.map(e => ({ ...e, validity: 'INVALIDATED_BY_NEW_REVISION' })),
            current_revision_evidence_slots: currentEvidence
          }
        : {
            prior_revision: null,
            prior_revision_sha256: null,
            invalidated_categories: [],
            prior_evidence_slots: [],
            current_revision_evidence_slots: currentEvidence
          }

    const verification_status = {
      committed_revision_status: formal.engineering_status ?? (currentRevNum === 0 ? 'NO_COMMITTED_REVISION' : 'UNVERIFIED'),
      active_candidate_geometry: activeCandidate?.geometry_check?.status ?? 'NOT_RUN',
      active_candidate_engineering: (activeCandidate?.engineering_checks ?? []).length
        ? activeCandidate.engineering_checks.some(c => c.status === 'FAIL')
          ? 'FAIL'
          : activeCandidate.engineering_checks.some(c => c.status === 'INCOMPLETE')
            ? 'INCOMPLETE'
            : 'PASS_WITHIN_ASSUMPTIONS'
        : 'NOT_RUN',
      active_candidate_stale: Boolean(activeCandidate?.checks_stale),
      evidence_lifecycle: invalidatedPriorEvidence,
      formal_review_blockers: formal.blockers ?? [],
      production_release: 'NONE'
    }

    const pending_decisions = (decisions.pending ?? []).filter(d => d.status === 'OPEN' && d.kind!=='DFM_RISK_MITIGATION_APPROVAL' &&
      (d.kind!=='COMMIT_REVISION_APPROVAL' || candidates.some(c=>c.candidate_id===meta.active_candidate_id&&proposalMatches(head,c,d))))

    const core = {
      schema_version: LIVING_PRODUCT_SCHEMA,
      product_id: projectId,
      current_revision: {
        revision: currentRevNum,
        revision_sha256: currentRevSha,
        method: formal.method ?? null,
        dimensions_mm: formal.observed?.dimensions_mm ?? null,
        engineering_status: formal.engineering_status ?? null,
        history_count: history.length
      },
      active_candidate: activeCandidate
        ? {
            candidate_id: activeCandidate.candidate_id,
            label: activeCandidate.label,
            status: activeCandidate.status,
            base_revision: activeCandidate.base_revision,
            base_revision_sha256: activeCandidate.base_revision_sha256,
            checks_stale: Boolean(activeCandidate.checks_stale),
            pending_preview_sha256: activeCandidate.pending_proposal?.expected_revision===currentRevNum
              ? activeCandidate.pending_proposal.preview_sha256 : null,
            last_local_failure: activeCandidate.last_local_failure,
            dimension_limits:activeCandidate.dimension_limits,
            pinned_parameters:activeCandidate.pinned_parameters,
            draft_seq: activeCandidate.draft_seq ?? 0,
            draft_digest: computeDraftDigest(activeCandidate),
            committed_revision_sha256: activeCandidate.committed_revision_sha256 ?? null,
            committed_revision: activeCandidate.committed_revision ?? null,
            updated_at: activeCandidate.updated_at
          }
        : null,
      candidate_count: candidates.length,
      candidates_summary: candidates.map(c => ({
        preview_blocked:storedDepthIssue(c),
        candidate_id: c.candidate_id,
        label: c.label,
        status: c.status,
        tradeoffs: c.tradeoffs ?? [],
        parameters: c.parameters,
        visual_review:reviewState(head.doc.project_id,c,intent)
      })),
      visual_review: reviewState(head.doc.project_id,activeCandidate,intent),
      user_intent: intent,
      confirmed_requirements,
      proposed_parameters,
      product_structure,
      material_assignments,
      known_issues,
      unknowns,
      verification_status,
      pending_decisions,
      decision_feedback: feedback(decisions),
      decision_records: decisions.records ?? [],
      history: history.map(({row,pin})=>({revision:row.revision,revision_sha256:pin})),
      visual_interface: visualState?.revision_id?.revision_sha256===currentRevSha ? visualState : null,
      recent_operations: recentOps,
    }

    const state_digest = createHash('sha256').update(JSON.stringify(core)).digest('hex')
    if(args.detail_level==='workspace'&&activeCandidate?.pending_proposal){
      activeCandidate.preview_current=await currentDelivery(head,activeCandidate,history[0]).catch(()=>false)
    }
    return { binding:meta.workspace_binding, candidate: activeCandidate, pendingLimits:meta.pending_limits?.review, history, state:{
      ...core,workspace_messages:meta.workspace_messages??[],
      cmf_basis:activeCandidate?reviewTarget(head.doc.project_id,activeCandidate,intent):null,
      cmf_options:meta.cmf_options&&activeCandidate?(stableHash(meta.cmf_options.basis)===stableHash(reviewTarget(head.doc.project_id,activeCandidate,intent))?
        meta.cmf_options:{stale:true}):null,
      dfm_evidence_records: dfmEvidenceRecords,
      snapshot_id: `lp-${state_digest.slice(0, 16)}`,
      state_digest,
      recovered_from: {
        formal_project_json: true,
        revision_head: currentRevSha,
        candidates_loaded: candidates.length,
        recent_operations_loaded: recentOps.length,
        dfm_evidence_loaded: dfmEvidenceRecords.length
      }
    }}
  })
}

// Approval binds the design, even when a new preview temporarily changes its status.
// Post-commit checks belong to that exact revision. Never rewrite its delivery snapshot.
export async function manufacturingSnapshot(projectId,candidate,graph,item,evidence) {
  const approval=item?.row.approval
  const sameRevision=approval && approval.candidate_id===candidate?.candidate_id &&
    approval.draft_seq===(candidate.draft_seq??0) && approval.draft_digest===computeDraftDigest(candidate)
  const revision_id=sameRevision?item.pin:'cand:'+candidate?.candidate_id
  const frozen=sameRevision?JSON.parse(await bytesAt(item,'design/delivery.json')):null
  const specs=frozen?.manufacturing_specs ?? (graph ? extractPartManufacturingSpecs(graph,{
    product_id:projectId,revision_id,geometry_ref:candidate.geometry_check?.step_sha256??null,
    part_overrides:candidate.part_manufacturing_overrides??{}
  }).parts : {})
  if(frozen){
    const geometry=JSON.parse(await bytesAt(item,'outputs/geometry.json'))
    for(const [i,member] of geometry.report.members.entries()){
      const spec=specs[member.id]
      spec.revision_id=revision_id
      spec.geometry_ref=item.row.files['outputs/assembly.step']+':solid'+i
    }
  }
  const records=evidence.filter(r=>r.product_id===projectId && r.revision_id===revision_id)
  const validity=evaluateSelectiveEvidenceValidity(records,specs)
  for(const rec of frozen?.dfm??[]){
    if(validity.records.some(r=>r.validity==='VALID' && r.part_id===rec.part_id &&
        r.process_id===rec.process_id && r.check_id===rec.check_id))continue
    validity.total++
    if (rec.bound_inputs?.dfm_method_version !== dfmMethodVersion(rec.process_id)) {
      validity.records.push({...rec,validity:'STALE',changed_keys:['dfm_method_version']})
      validity.stale_count++
      validity.stale_check_ids.push(rec.part_id+':'+rec.check_id)
      continue
    }
    validity.records.push(rec)
    validity.valid_count++
    validity.valid_check_ids.push(rec.part_id+':'+rec.check_id)
  }
  return {specs,validity,cmf:frozen?.cmf??graph?.cmf_by_part??{}}
}

// Only immutable, relevant facts may cross the preview/commit boundary.
// Session timestamps, mutable status and pending approvals must not affect it.
export function captureDelivery(candidateId, authorization, preview) {
  return async (head, model, item, stepSha) => {
    const c = await loadCandidate(head, candidateId)
    if(c.failed_edits?.length) throw Error('UNRESOLVED_LOCAL_EDIT')
    const graph = compileDesign(c.parameters)
    assertAllStockThickness(graph)
    const { assertAssemblySupported } = await import('../engineering/part-cache.mjs')
    assertAssemblySupported(graph)
    if (preview) {
      const decisions = await loadDecisions(head)
      const approved = decisions.pending.some(d => d.status === 'OPEN' &&
        d.kind === 'COMMIT_REVISION_APPROVAL' && d.candidate_id === candidateId &&
        d.decision_id === authorization?.decision_ref && d.preview_sha256 === preview)
      if (c.pending_proposal?.draft_digest!==computeDraftDigest(c) ||
          c.pending_proposal?.draft_seq!==(c.draft_seq??0) || (await loadMeta(head)).active_candidate_id!==candidateId)
        throw Error('STALE_DRAFT_CONFLICT')
      if (!approved || c.pending_proposal?.decision_id!==authorization?.decision_ref || !authorization?.approved || c.pending_proposal?.preview_sha256 !== preview)
        throw new Error('HUMAN_APPROVAL_REQUIRED for this preview')
    }
    const intent = await loadIntent(head)
    const limits=dimensionLimits(intent)
    const violation=validatePins({...c,dimension_limits:limits},{envelope_mm:model.dimensions_mm})
    if (violation) throw Error(violation.error+' '+violation.key)
    if(c.geometry_check?.step_sha256 && c.geometry_check.step_sha256!==stepSha)throw Error('STEP_HASH_MISMATCH')
    const {specs,validity}=await manufacturingSnapshot(head.doc.project_id,c,graph,item,await loadAllDfmEvidence(head.base))
    checkSheetDeclarations(graph,specs)
    const dfm=validity.records.filter(r=>r.validity==='VALID' && r.material_id===specs[r.part_id]?.material_id &&
      r.process_id===specs[r.part_id].process_id && r.result.geometry_ref?.split(':')[0]===stepSha)
      .sort((a,b)=>a.part_id.localeCompare(b.part_id)||a.check_id.localeCompare(b.check_id))
    const missing=validity.records.find(r=>r.validity==='VALID' && r.result.status==='FAIL' && !dfm.includes(r))
    if(missing)throw Error('DFM_RECHECK_REQUIRED '+missing.part_id)
    return {
      draft_seq:c.draft_seq??0,draft_digest:computeDraftDigest(c),
      candidate_id: candidateId,
      parameters: c.parameters, material_assignments: c.material_assignments ?? {},
      engineering_checks: c.engineering_checks ?? [], checks_stale: Boolean(c.checks_stale),
      visual_review:reviewState(head.doc.project_id,c,intent),geometry_status:c.geometry_check?.status,assembly:c.geometry_check?.assembly,
      references:(intent?.media_attachments??[]).map(({stored_name,sha256})=>({stored_name,sha256})),
      cmf: graph.cmf_by_part,
      declaration:{display_name:graph.display_name,body_envelope_mm:graph.body_envelope_mm,
        interfaces:graph.interfaces,datums:graph.datums,tolerances:graph.tolerances,extra_metrics:graph.extra_metrics},

      unknowns: extractUnknowns(intent), dimension_limits:limits, manufacturing_specs:specs, dfm
    }
  }
}
