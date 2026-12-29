import {axisPlan} from './axis-layout.mjs'
import { isDeepStrictEqual } from 'node:util'
import {validateOptions} from './cmf-options.mjs'
import { reviewTarget, checkMapping, registerView, recordReview, referenceBytes, reviewState } from './visual-review.mjs'
import {prepareWorkspace} from './storage.mjs'
import { recordStep, verifyStep, inspectDraftPart } from './geometry-evidence.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readHead, readHistory, startProject } from './store.mjs'
import {formats} from '../delivery/availability.mjs'
import { locked, mutateLocked, pinned, bytesAt, recent, digest as journalDigest } from './journal.mjs'
import { meshes } from '../engineering/mesh.mjs'
import { artifacts as buildCadArtifacts } from '../engineering/cad.mjs'
import { implemented } from '../engineering/dispatch.mjs'
import { listAllMaterials, resolveAnyMaterial,visualFields } from '../engineering/materials.mjs'
import {
  compileDesign,
  evaluateCompletionState,
  runGenericEngineeringChecks, bindFloorInputs
} from './compile.mjs'
import {
  createPartManufacturingSpec,
  discoverApplicableDfmChecks,
  listMaterialProcessability,
  listProcessProfiles,
  getProcessProfile
} from '../engineering/processes.mjs'
import {
  buildAndInspectManufacturingSolid,
  inspectStepForManufacturing,
  probeOcctManufacturingApi
} from '../engineering/occt-manufacturing.mjs'
import { evaluatePartDfm } from '../engineering/dfm-engine.mjs'
import {
  dfmRiskDecisions, dfmInputFingerprint,
  buildDfmRiskSummary,
  compareDfmReports,
  evaluateSelectiveEvidenceValidity,
  loadAllDfmEvidence,
  savePartDfmEvidence
} from '../engineering/dfm-evidence.mjs'
import {
  ingestMultimodalCreativeInput
} from './references.mjs'
import {
  captureDelivery, manufacturingSnapshot, saveVisualState, checkDraftVersion, assertExpectedRevision, appendWorkLoopEntry,
  checkOrRecordIdempotency, readIdempotentResult, deriveLivingProductState, currentDelivery, reconcileCommit, reconcileRequests, writeEvidence,
  proposalMatches, listCandidates, loadCandidate, loadDecisions, loadIntent, loadMeta, saveCandidate, saveDraft,
  saveDecisions, saveIntent, saveMeta
} from './state.mjs'
import { nowIso, dimensionLimits, checkDimensions } from './intent.mjs'
import {
  applyLocalEditOnCandidate, editHistoryPage, validatePins, assertStockThickness, assertAllStockThickness, editFields, recordFields, fieldWrites,
  buildCompactLocalSummary,
  canonicalStringify,computeDraftDigest,
  extractAllFeaturesByPart
} from './local-edit.mjs'
import {
  assertAssemblySupported,
  measuredBounds,
  buildAssemblyIncremental,
  checkIncrementalPairwiseBounds
} from '../engineering/part-cache.mjs'

import {assertWorkspaceAccess} from '../agent/workspace-binding.mjs'

const sha256 = buf => createHash('sha256').update(buf).digest('hex')

export const commitKey=(id,revision,request)=>'commit-'+journalDigest([id,revision,request])

function materialSummary(mat,parameters) {
  return {default_material_id:mat.id,name:mat.name,density_kg_m3:mat.density_kg_m3,
    color_hex:mat.color_hex,finish:mat.finish,roughness:mat.roughness,metalness:mat.metalness,
    source:mat.source,...parameters.default_cmf}
}

// Called only under the project writer lock. Store the proof with the affected
// candidate so a crash before a receipt cannot cause the edit to run twice.
async function guardedWrite(head,tool,id,input,execute){
  const {request_owner,claim_generation,...operation}=input
  const meta=await loadMeta(head)
  const item=meta.workspace_messages?.find(m=>m.request_id===id)
  assertWorkspaceAccess(head,meta,item,input)
  if(['CONSULTATION','CMF'].includes(item?.purpose))throw Error('READ_ONLY_CONSULTATION')
  if(!item){
    if(request_owner!=null||claim_generation!=null)throw Error('UNKNOWN_WORKSPACE_REQUEST')
    return checkOrRecordIdempotency(head,tool,id,operation,()=>execute())
  }
  const lease=meta.claims?.[id]
  if(!lease||!request_owner||lease.owner!==journalDigest(request_owner)||
     (lease.generation??1)!==(claim_generation??1))throw Error('REQUEST_LEASE_REQUIRED')
  const selection=item.selection_context
  if(!selection?.candidate_id||selection.candidate_id!==input.candidate_id)throw Error('STALE_SELECTION')
  const original=await loadCandidate(head,selection.candidate_id)
  const hash=sha256(canonicalStringify([tool,operation]))
  const prior=writeEvidence(item,original)
  if(prior){
    if(prior.hash!==hash)throw Error('REQUEST_ID_CONFLICT')
    return {...prior,ok:true,replayed:true,candidate_id:selection.candidate_id}
  }
  if(!['RECEIVED','PROCESSING'].includes(item.status))throw Error('REQUEST_CLOSED')
  if(lease.until<=Date.now())throw Error('REQUEST_LEASE_REQUIRED')
  if(meta.active_candidate_id!==selection.candidate_id||selection.draft_seq!==original.draft_seq||
     selection.draft_digest!==computeDraftDigest(original)||selection.revision!==head.doc.revision||
     (selection.revision_sha256??'')!==(head.doc.head??''))throw Error('STALE_SELECTION')
  const ids=selection.part_ids??(selection.part_id?[selection.part_id]:[])
  const local=input.local_op
  const actual=local?(local.target?.part_ids??[local.target?.part_id]):
    input.changes?Object.keys(input.changes.part_patches??{}):[input.part_id]
  if(ids.length===0||!Array.isArray(actual)||!isDeepStrictEqual([...ids].sort(),[...actual].sort())||
     input.changes&&Object.keys(input.changes).some(k=>k!=='part_patches')||
     local&&!['move_feature','set_appearance'].includes(local.op)||
     (selection.feature_id||local?.op==='move_feature')&&
       (local?.op!=='move_feature'||selection.status!=='RESOLVED'||selection.feature_id!==local.target?.feature_id))
    throw Error('STALE_OR_UNRESOLVED_SELECTION')
  const recheck=()=>{
    assertWorkspaceAccess(head,meta,item,input)
    if(Date.now()>=lease.until)throw Error('REQUEST_LEASE_REQUIRED')
  }
  const record=(candidate,unchanged=false)=>{
    const before=compileDesign(original.parameters),after=compileDesign(candidate.parameters)
    for(const key of new Set([...Object.keys(before.inputs.parts),...Object.keys(after.inputs.parts)])){
      if(!ids.includes(key)&&(!isDeepStrictEqual(before.inputs.parts[key],after.inputs.parts[key])||
         !isDeepStrictEqual(before.cmf_by_part[key],after.cmf_by_part[key])||
         !isDeepStrictEqual(original.part_manufacturing_overrides?.[key],candidate.part_manufacturing_overrides?.[key])))
        throw Error('OUTSIDE_SELECTION')
    }
    recheck()
    const op_id=candidate.edit_log?.find(e=>e.request_id===id)?.op_id
    if(!unchanged&&!op_id)throw Error('NO_RECORDED_EDIT')
    const results=candidate.request_results??={}
    results[id]={hash,tool,op_id:op_id??null,unchanged,draft_seq:candidate.draft_seq,
      draft_digest:computeDraftDigest(candidate),outcome:unchanged?'SATISFIED':'DRAFT_WRITTEN'}
  }
  const result=await execute(record,recheck)
  if(result.ok&&result.unchanged){record(original,true);await saveCandidate(head,original)}
  return result
}

async function receipt(head,{request_id,owner,status,claim_generation,decision_id,preview_sha256,answer_text,progress_text,clarification_options}){
  if(progress_text!==undefined&&(status!=='PROCESSING'||typeof progress_text!=='string'||
     !progress_text.trim()||progress_text.length>500))throw Error('INVALID_PROGRESS')
  if(clarification_options!==undefined&&(!answer_text||!Array.isArray(clarification_options)||
     !clarification_options.length||clarification_options.length>8||
     clarification_options.some(s=>typeof s!=='string'||!s.trim()||s.length>240)))throw Error('INVALID_OPTIONS')
  if(answer_text!==undefined&&(!['ANSWERED','DONE'].includes(status)||typeof answer_text!=='string'||
    !answer_text.trim()||answer_text.length>4000))throw Error('INVALID_ANSWER')
  const meta=await loadMeta(head),item=meta.workspace_messages?.find(m=>m.request_id===request_id)
  if(!item||typeof owner!=='string'||owner.length<8||owner.length>128||
    !['RECEIVED','PROCESSING','AWAITING_CONFIRMATION','ANSWERED','DONE','FAILED'].includes(status))throw Error('INVALID_RECEIPT')
  assertWorkspaceAccess(head,meta,item)
  if((item.bound||item.paired)&&status!=='RECEIVED'&&!Number.isSafeInteger(claim_generation))throw Error('CLAIM_REQUIRED')
  const key=journalDigest(owner),claims=meta.claims??={},lease=claims[request_id],now=Date.now()
  const ctx=item.selection_context
  const consultation=item.purpose==='CMF'&&!item.bound||item.purpose==='CONSULTATION'&&(ctx?.intent==='consultation'||ctx?.scope==='product'&&status==='ANSWERED'&&!ctx.part_id&&!ctx.part_ids&&!ctx.feature_id)
  if((item.bound||item.paired)&&item.purpose==='CONSULTATION'&&
     (status==='DONE'||status==='ANSWERED'&&!answer_text))throw Error('INVALID_ANSWER')
  if(status==='ANSWERED'){
    if(!consultation)throw Error('INVALID_RECEIPT')
    status='DONE'
  }
  if(consultation&&status==='DONE'&&!answer_text?.trim()&&item.status!=='DONE')throw Error('INVALID_ANSWER')
  if(!consultation&&answer_text!==undefined)throw Error('INVALID_RECEIPT')
  const active=lease?.until>now
  let generation=lease?.generation??(lease?1:0)
  // Old clients could have closed a written draft before reporting a decision.
  // Only the original claimant can explicitly request a verified late receipt.
  if(status==='AWAITING_CONFIRMATION'&&item.status==='DONE'&&!item.decision_id&&!item.decision_status&&
      (!item.preview_sha256||item.preview_sha256===preview_sha256)&&
      decision_id&&preview_sha256&&lease?.owner===key&&generation===(claim_generation??1)){
    const copy={...item,decision_id,preview_sha256}
    const pending={...meta,workspace_messages:meta.workspace_messages.map(m=>m===item?copy:m)}
    await reconcileRequests(head,pending,await loadDecisions(head),await readHistory(head),[await loadCandidate(head,ctx.candidate_id)],copy)
    if(!copy.decision_status)throw Error('PREVIEW_REQUIRED: verify request and decision evidence manually')
    return {ok:true,item:copy}
  }
  await reconcileRequests(head,meta)
  if(['DONE','FAILED','AWAITING_CONFIRMATION'].includes(item.status)){
    if(status==='RECEIVED'&&item.status==='AWAITING_CONFIRMATION')throw Error('AWAITING_USER')
    if(lease?.owner!==key||generation!==(claim_generation??1))throw Error('CLAIM_REQUIRED')
    if(status==='AWAITING_CONFIRMATION'){
      if(!decision_id||decision_id!==item.decision_id||preview_sha256!==item.preview_sha256)throw Error('PREVIEW_REQUIRED')
    }else if(status!==item.status)throw Error(item.decision_id?'AWAITING_USER':'REQUEST_CLOSED')
    if(answer_text!==undefined&&(item.answer_text!==answer_text||!isDeepStrictEqual(item.clarification_options,clarification_options)))throw Error('REQUEST_ID_CONFLICT')
    return {ok:true,item}
  }
  if(item.next_action==='REVIEW_REQUEST_EVIDENCE_MANUALLY')throw Error('PREVIEW_REQUIRED: verify request and decision evidence manually')
  const candidate=ctx.candidate_id?await loadCandidate(head,ctx.candidate_id):null
  const proof=writeEvidence(item,candidate)
  if(active&&lease.owner!==key)throw Error('ALREADY_CLAIMED')
  if(active&&claim_generation!=null&&generation!==claim_generation)throw Error('CLAIM_REQUIRED')
  if(status==='RECEIVED'){
    if(!active&&proof)throw Error('REQUEST_ALREADY_APPLIED')
    if(!active)generation++
    else if(item.status==='PROCESSING')status='PROCESSING'
  }else if(!active||generation!==(claim_generation??1))throw Error('CLAIM_REQUIRED')
  if((item.bound||item.paired)&&!proof&&status!=='FAILED'&&(
     ctx.revision!==head.doc.revision||(ctx.revision_sha256??'')!==(head.doc.head??'')||
     (ctx.candidate_id??null)!==(meta.active_candidate_id??null)||
     candidate&&(ctx.draft_seq!==(candidate.draft_seq??0)||ctx.draft_digest!==computeDraftDigest(candidate))))
    throw Error('STALE_SELECTION')
  if(status==='FAILED'&&proof)throw Error('REQUEST_ALREADY_APPLIED')
  if(status==='AWAITING_CONFIRMATION')throw Error('PREVIEW_REQUIRED: verify request and decision evidence manually')
  if(status==='DONE'&&!proof&&!consultation)throw Error('NO_RECORDED_EDIT')
  const until=now+120000
  assertWorkspaceAccess(head,meta,item)
  if(active&&lease.until<=Date.now())throw Error('CLAIM_REQUIRED')
  claims[request_id]={owner:key,until,generation}
  if(item.next_action==='RECONCILE'){
    delete item.next_action
    delete item.delivery_reason
  }
  if(progress_text!==undefined)item.progress_text=progress_text
  if(clarification_options!==undefined)item.clarification_options=clarification_options
  if(answer_text!==undefined)Object.assign(item,{answer_text,answer_version:1})
  Object.assign(item,{status,claim_generation:generation,op_id:proof?.op_id??null,outcome:consultation&&status==='DONE'?'CONSULTATION_ANSWERED':proof?.outcome,
    received_at:item.received_at??nowIso(),lease_until:until})
  await saveMeta(head,meta)
  return {ok:true,item}
}

export function createProductAgentRuntime({runsRoot,version,openWorkspace,render,visualState,exportPdfProductPackage}){
  const helpers = {
    async inspect_product_capabilities() {
      return {ok:true,tool:'inspect_product_capabilities',runtime_version:version,environment:{ok:true,node:process.version,storage:'not_probed'},
        local_methods_count:implemented.length}
    },

    async inspect_part(args) {
      const {project_id,part_id}=args
      if(typeof part_id!=='string'||!part_id.trim())throw Error('PART_ID_REQUIRED')
      return locked(runsRoot,project_id,async head=>{
        assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
        const active=(await loadMeta(head)).active_candidate_id
        const id=args.candidate_id??(!head.doc.head?active:null)
        if(id){
          const candidate=await loadCandidate(head,id),graph=compileDesign(candidate.parameters)
          const part=graph.parts_manifest.find(p=>p.id===part_id)
          if(!part)throw Error('PART_NOT_FOUND '+part_id)
          return {ok:true,tool:'inspect_part',source:id===active?'active_candidate':'inactive_candidate',candidate_id:id,
            draft_digest:computeDraftDigest(candidate),part,cmf:graph.cmf_by_part[part_id]}
        }
        const {item,data}=await pinned(head,{project_id,expected_revision:head.doc.revision,expected_revision_sha256:head.doc.head??''})
        if(!Object.hasOwn(data.parts,part_id))throw Error('UNKNOWN_PART')
        const frozen=JSON.parse(await bytesAt(item,'design/delivery.json'))
        return {ok:true,tool:'inspect_part',source:'committed_revision',revision:head.doc.revision,revision_sha256:head.doc.head,
          manufacturing_spec:frozen.manufacturing_specs[part_id]??null,dfm_evidence:frozen.dfm.filter(r=>r.part_id===part_id),
          part:{id:part_id,part:data.parts[part_id],measurements:data.measurements[part_id],
            operations:data.operations.filter(op=>op.part_ids.includes(part_id))}}
      })
    },

  }

  let livingServer = null
  let livingUrl = null, opening

  const manualMessage=m=>!m.bound&&!m.paired
  async function readProductState(projectId,args={},manual=false) {
    const {detail_level}=args
    const {binding,state:base,candidate:fullCand,pendingLimits,history} = await deriveLivingProductState(runsRoot,projectId,args)
    if(manual)base.workspace_messages=base.workspace_messages.filter(manualMessage)
    let compiled = null
    let features = {}, projectionError = null
    try {
      if (fullCand) {
        compiled = compileDesign(fullCand.parameters)
        if(!['summary','local_compact','workspace'].includes(detail_level))features=extractAllFeaturesByPart(fullCand,compiled)
      }
    } catch (error) {
      projectionError = error.message
    }
    const evidence=base.dfm_evidence_records
    const studies=evidence.filter(r=>r.product_id===projectId && r.revision_id?.startsWith('study:'))
    const {specs,validity:dfmValidity,cmf}=await manufacturingSnapshot(projectId,fullCand,compiled,history[0],evidence)
    const risks=dfmRiskDecisions(dfmValidity.records)
    if(risks.length)base.verification_status.active_candidate_engineering='FAIL'
    if(detail_level==='local_compact'){
      const state=buildCompactLocalSummary({...base,cmf_by_part:cmf},fullCand,args,compiled)
      return {state:{...state,state_digest:base.state_digest,verification_status:base.verification_status,
        dfm_summary:dfmSummary(dfmValidity.records),decision_feedback:base.decision_feedback.slice(-5),
        visual_review:base.visual_review,last_local_failure:fullCand?.failed_edits?.at(-1)??null}}
    }
    return {binding,candidate:fullCand,compiled,pendingLimits,history,state:{
      ...base,
      features_by_part: features,
      projection_error: projectionError,
      part_manufacturing_specs:specs,
      dfm_evidence_validity: dfmValidity,
      independent_study_records: studies,
      completion_state: evaluateCompletionState(base),
      pending_decisions:[...base.pending_decisions,...risks],
      cmf_by_part: cmf,
    }}
  }
  async function enrichState(projectId){return (await readProductState(projectId)).state}

  async function startProduct({brief,source_type='project',request_id=`start-${randomUUID().slice(0,8)}`}) {
    await prepareWorkspace({runs:runsRoot})
    const started=await startProject(runsRoot,{brief,source_type,request_id})
    return {ok:true,tool:'start_product',project_id:started.project_id,assets_dir:started.assets}
  }

  async function ingestMultimodal({project_id, request_id, ...input}) {
    const {natural_language, images, visual_observations, sketch_notes, requirements} = input
    return locked(runsRoot, project_id, async head => {
      const record = async () => {
      assertExpectedRevision(head,input.expected_revision,input.expected_revision_sha256)
      if(input.cmf_options){
        if(!request_id||Object.keys(input).length!==1)throw Error('SEPARATE_CMF_OPTIONS_REQUIRED')
        const {basis,options}=input.cmf_options
        const meta=await loadMeta(head),intent=await loadIntent(head)
        const c=await loadCandidate(head,meta.active_candidate_id)
        if(!isDeepStrictEqual(basis,reviewTarget(project_id,c,intent)))throw Error('STALE_CMF_OPTIONS')
        const g=compileDesign(c.parameters)
        const checked=validateOptions(options,g,intent)
        if(meta.cmf_options?.proposal_id)(meta.cmf_history??=[]).push(meta.cmf_options)
        await saveMeta(head,{...meta,cmf_options:{basis,options:checked,request_id}})
        return {ok:true,tool:'ingest_multimodal_intent',count:checked.length,design_changed:false}
      }
      if (input.visual_review) {
        if (!request_id || Object.keys(input).length!==1) throw Error('SEPARATE_VISUAL_REVIEW_REQUIRED')
        const candidate=await loadCandidate(head,input.visual_review.candidate_id)
        const intent=await loadIntent(head)
        const review=await recordReview(head,candidate,intent,input.visual_review,compileDesign(candidate.parameters))
        candidate.visual_review=review
        await saveCandidate(head,candidate)
        await appendWorkLoopEntry(head,{tool:'ingest_multimodal_intent',stage:'Compare',request_id,
          ...review.target,status:review.status,open:review.open,view_ids:input.visual_review.view_ids})
        return {ok:true,tool:'ingest_multimodal_intent',visual_review:review}
      }
      const result = await ingestMultimodalCreativeInput({
        projectAssetsDir: join(head.folder, 'assets'), existing_intent: await loadIntent(head),
        natural_language, images, visual_observations, sketch_notes, requirements
      })
      const old=dimensionLimits(await loadIntent(head))
      const limits=dimensionLimits(result.intent)
      const changes=Object.keys(limits).filter(k=>old[k]?.value!==limits[k].value)
        .map(key=>({key,previous_mm:old[key]?.value??null,proposed_mm:limits[key].value,quote:limits[key].source}))
      const candidates=await listCandidates(head)
      const meta=await loadMeta(head)
      if (meta.pending_limits) throw Error('PENDING_LIMIT_REVIEW')
      if (changes.length && (candidates.length || changes.some(c=>c.previous_mm!=null))) {
        const review={id:randomUUID(),changes,revision:head.doc.revision,
          affected:candidates.map(c=>({id:c.candidate_id,seq:c.draft_seq??0,digest:computeDraftDigest(c),
            dimensions_mm:c.geometry_check?.bounds_mm??c.compiled_summary.envelope_mm,
            exceeds_limit:!!validatePins({...c,dimension_limits:limits},{envelope_mm:c.geometry_check?.bounds_mm??c.compiled_summary.envelope_mm})}))}
        await saveMeta(head,{...meta,pending_limits:{review,intent:result.intent}})
        return {ok:true,tool:'ingest_multimodal_intent',pending_review:review,applied:false}
      }
      await saveIntent(head, result.intent)
      await appendWorkLoopEntry(head, { tool: 'ingest_multimodal_intent', vision_status: result.vision_status })
      return { ok: true, tool: 'ingest_multimodal_intent', needs_clarification: result.vision_status === 'HOST_OBSERVATIONS_REQUIRED', ...result }
      }
      const result=await (request_id == null ? record() : checkOrRecordIdempotency(head,'ingest_multimodal_intent',request_id,input,record))
      if(result.replayed&&input.cmf_options){
        const meta=await loadMeta(head)
        if(meta.cmf_options?.request_id!==request_id||!isDeepStrictEqual(input.cmf_options.basis,
          reviewTarget(project_id,await loadCandidate(head,meta.active_candidate_id),await loadIntent(head))))throw Error('STALE_CMF_OPTIONS')
      }
      if (result.replayed && input.visual_review) {
        const candidate=await loadCandidate(head,input.visual_review.candidate_id)
        const current=reviewState(project_id,candidate,await loadIntent(head))
        if (current.recorded_at!==result.visual_review.recorded_at) throw Error('STALE_VISUAL_REVIEW')
      }
      return result
    })
  }

  async function createCandidate(args) {
    const { project_id, request_id, candidate_id = null, label, summary = '', tradeoffs = [], parameters = {}, activate = true } = args
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'create_candidate', request_id, args, async () => {
        assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
        const id = candidate_id ?? `cand-${randomUUID().slice(0, 8)}`
        if ((await listCandidates(head)).some(c => c.candidate_id === id)) throw new Error('CANDIDATE_ALREADY_EXISTS')
        const compiled = compileDesign(parameters)
        assertAllStockThickness(compiled)
        const pinned_parameters = {}
        const intent = await loadIntent(head)
        checkMapping(compiled,intent)
        const dimension_limits=dimensionLimits(intent)
        checkDimensions(dimension_limits,compiled.envelope_mm)
        const mat = resolveAnyMaterial(compiled.default_material_id)
        const ts = nowIso()
        const candidate = {
          candidate_id: id,
          label: label.trim(),
          summary,
          tradeoffs,
          pinned_parameters,dimension_limits,
          status: 'EXPLORING',
          base_revision: head.doc.revision,
          base_revision_sha256: head.doc.head,
          parameters: compiled.parameters,
          material_assignments: materialSummary(mat,compiled.parameters),
          compiled_summary: compiled.summary,
          checks_stale: true,
          geometry_check: null,
          engineering_checks: [],
          pending_proposal: null,
          created_at: ts,
          updated_at: ts
        }
        bindFloorInputs(candidate,compiled)
        candidate.draft_seq=0
        candidate.draft_digest=computeDraftDigest(candidate)
        await saveCandidate(head, candidate)
        if (activate) {
          const meta = await loadMeta(head)
          await saveMeta(head, { ...meta, active_candidate_id: id })
        }
        await appendWorkLoopEntry(head, {
          stage: 'Explore',
          tool: 'create_candidate',
          request_id,
          candidate_id: id,
          outcome: 'CANDIDATE_CREATED'
        })
        return { ok: true, tool: 'create_candidate', candidate, head_revision: head.doc.revision }
      })
    })
  }

  async function constructGeometry(args) {
    const { project_id, candidate_id, request_id } = args
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'construct_geometry', request_id, args, async () => {
        assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
        const candidate = await loadCandidate(head, candidate_id)
        if (candidate.pending_proposal||args.expected_draft_digest!=null||args.expected_draft_seq!=null) await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
        const compiled = compileDesign(candidate.parameters)
        assertAssemblySupported(compiled)
        const cad = await buildCadArtifacts('profile.design', compiled.inputs, null, false)
        const stepSha = sha256(cad.files['assembly.step'])
        const glbSha = sha256(cad.files['model.glb'])
        const ids=compiled.parts_manifest.map(p=>p.id)
        const bounds=measuredBounds(cad.result.measurements,ids)
        const violation=validatePins(candidate,{envelope_mm:bounds})
        if (violation) throw Error(violation.error+' '+violation.key)
        const parsedMeshes = meshes(cad.files['model.glb'])
        if (cad.result.report.step_solids!==ids.length || Object.keys(parsedMeshes).length!==ids.length ||
            ids.some(id=>!Object.hasOwn(parsedMeshes,id)||!Object.hasOwn(cad.result.measurements,id)))
          throw Error('ASSEMBLY_PART_MISMATCH')
        const triangleCount = Object.values(parsedMeshes).reduce((acc, arr) => acc + arr.length / 9, 0)
        const geomSummary = {
          status: cad.result.report.collisions.length || cad.result.failed_connections?.length ? 'FAIL' : 'PASS',
          method: 'profile.design',
          engine: cad.result.report.engine,
          step_solids: cad.result.report.step_solids,
          static_pairs: cad.result.report.static_pairs,
          expected_parts: ids.length,
          assembly: {
            declared_interfaces:compiled.interfaces.length,
            declared_connections:Object.keys(compiled.inputs.connections).length,
            checked_connections:cad.result.interfaces.length,
            failed_connections:cad.result.failed_connections,
            fits:cad.result.interfaces,
            relations:cad.result.report.relations,
            unchecked_interfaces:compiled.interfaces.length-cad.result.report.relations.filter(r=>r.status!=='UNVERIFIED').length,
            status:cad.result.failed_connections.length?'FAIL':
              compiled.interfaces.length!==cad.result.report.relations.filter(r=>r.status!=='UNVERIFIED').length ||
              !cad.result.interfaces.length&&!compiled.interfaces.length?'UNVERIFIED':'CHECKED_WITHIN_SCOPE'
          },
          step_sha256: stepSha,
          glb_sha256: glbSha,
          triangle_count: triangleCount,
          bounds_mm: bounds,
          declared_bounds_mm: compiled.envelope_mm,
          bounds_source: 'occt_step_brep',
          design_sha256: cad.result.design_sha256 ?? null,
          blockers: [...cad.result.report.collisions,...cad.result.failed_connections],
          verified_at: nowIso()
        }
        const sameStep=candidate.geometry_check?.step_sha256===stepSha&&
          candidate.geometry_check?.status===geomSummary.status&&isDeepStrictEqual(candidate.geometry_check?.assembly,geomSummary.assembly)
        candidate.compiled_summary = compiled.summary
        candidate.status = sameStep&&candidate.pending_proposal?'PROPOSED_REVISION':candidate.status === 'COMMITTED' ? 'COMMITTED' : 'CONSTRUCTED'
        await recordStep(head, candidate, cad, geomSummary)
        candidate.geometry_check = geomSummary
        if(!sameStep){
          candidate.engineering_checks = []
          candidate.checks_stale = false
          candidate.pending_proposal = null
        }
        candidate.updated_at = nowIso()
        await saveCandidate(head, candidate)
        await appendWorkLoopEntry(head, {
          stage: 'Construct',
          tool: 'construct_geometry',
          request_id,
          candidate_id,
          step_solids: geomSummary.step_solids,
          step_sha256: stepSha,
          glb_sha256: glbSha,
          outcome: geomSummary.status
        })
        return { ok: true, tool: 'construct_geometry', candidate_id, geometry: geomSummary, draft_seq:candidate.draft_seq??0,draft_digest:computeDraftDigest(candidate),head_revision: head.doc.revision }
      })
    })
  }

  async function applyLocalEdit({
    project_id,
    candidate_id = null,
    request_id = `loc-${randomUUID().slice(0, 8)}`,
    local_op,
    expected_draft_seq = null,
    expected_draft_digest = null,
    expected_revision,expected_revision_sha256,
    actor = 'agent',request_owner,claim_generation,
    incremental_rebuild = true,
    bypass_cache = false
  }) {
    const t0 = performance.now()
    if(local_op?.op==='selective_undo'){
      if(!candidate_id)throw Error('MISSING_INPUT candidate_id')
      if(!Number.isSafeInteger(expected_revision)||typeof expected_revision_sha256!=='string')throw Error('UNDO_REVISION_REQUIRED')
    }
    return locked(runsRoot, project_id, async head => {
      const targetCandId = candidate_id ?? (await loadMeta(head)).active_candidate_id
      if (!targetCandId) throw Error('NO_ACTIVE_CANDIDATE')
      return guardedWrite(
        head,
        'apply_local_edit',
        request_id,
        { project_id, candidate_id: targetCandId, local_op, expected_draft_seq, expected_draft_digest, expected_revision, expected_revision_sha256,request_owner,claim_generation },
        async (record,recheck) => {
          assertExpectedRevision(head,expected_revision,expected_revision_sha256)
          const cand = await loadCandidate(head, targetCandId)
          await checkDraftVersion(head,cand,expected_draft_seq,expected_draft_digest)
          const {op,target,key,target_op_id,target_op_type}=local_op
          const sameTarget=f=>f.op===op && isDeepStrictEqual(f.target?.part_ids,target?.part_ids)&&f.target?.part_id===target?.part_id &&
            f.target?.feature_id===target?.feature_id && f.key===key &&
            f.target_op_id===target_op_id && f.target_op_type===target_op_type
          const remaining=(cand.failed_edits??[]).filter(f=>!sameTarget(f))
          const fail=async result=>{
            recheck?.()
            cand.pending_proposal=null
            if(cand.status==='PROPOSED_REVISION')cand.status='EXPLORING'
            cand.failed_edits=[...remaining,{op,target,key,target_op_id,target_op_type,request_id,
              error:result.error,reason:result.reason??result.error,blocking:true,at:nowIso()}]
            await saveCandidate(head,cand)
            return {...result,ok:false,tool:'apply_local_edit',candidate_id:targetCandId,
              model_preserved:true,draft_seq:cand.draft_seq??0,draft_digest:computeDraftDigest(cand),
              elapsed_ms:+(performance.now()-t0).toFixed(2)}
          }
          if(actor==='workspace_user'&&op==='move_feature'){
            const selection=local_op.selection_context
            if(!selection||selection.candidate_id!==targetCandId||selection.draft_seq!==cand.draft_seq||
              selection.draft_digest!==computeDraftDigest(cand)||selection.revision!==head.doc.revision||
              (selection.revision_sha256??'')!==(head.doc.head??'')||
              (selection.part_ids?op!=='set_appearance'||!isDeepStrictEqual(selection.part_ids,target?.part_ids):
                !selection.part_id||selection.part_id!==target?.part_id||target?.part_ids!=null)||op==='move_feature'&&
              (selection.status!=='RESOLVED'||!selection.feature_id||selection.feature_id!==target.feature_id))
              return fail({error:'STALE_OR_UNRESOLVED_SELECTION'})
          }
          if(local_op.cmf_basis){
            const offer=(await loadMeta(head)).cmf_options
            const ids=target?.part_ids??[target?.part_id]
            if(!offer||!isDeepStrictEqual(local_op.cmf_basis,reviewTarget(project_id,cand,await loadIntent(head)))||
               !isDeepStrictEqual(local_op.cmf_basis,offer.basis)||local_op.cmf_request_id!==offer.request_id||
               !offer.options.some(o=>o.part_ids.length===ids.length&&ids.every(id=>o.part_ids.includes(id))))
              throw Error('STALE_CMF_OPTIONS')
          }
          let applied
          try { applied=applyLocalEditOnCandidate(cand,local_op,{actor}) }
          catch(error){return fail({error:error.message})}
          if(!applied.ok)return fail(applied)
          if(applied.unchanged)return {ok:true,unchanged:true,candidate_id:targetCandId,op,draft_seq:cand.draft_seq??0,draft_digest:computeDraftDigest(cand)}
          const nextCand = applied.candidate
          if(applied.appearance_only){
            const oldGraph=compileDesign(cand.parameters),nextGraph=compileDesign(nextCand.parameters)
            applied.appearance_only=isDeepStrictEqual(oldGraph.inputs,nextGraph.inputs)
            if(!applied.appearance_only)applied.rebuild_required=true
          }
          nextCand.failed_edits=remaining
          const last=nextCand.edit_log.at(-1)
          if(last?.op_id===applied.op_id)last.request_id=request_id
          else nextCand.edit_log.push({op,op_id:applied.op_id,request_id,actor,seq:nextCand.draft_seq,
            writes:fieldWrites(cand.pinned_parameters,nextCand.pinned_parameters,['pinned_parameters']),applied_at:nowIso()})
          if (applied.rebuild_required) {
            nextCand.geometry_check = null
            nextCand.engineering_checks = []
            nextCand.checks_stale = true
          }
          nextCand.updated_at = nowIso()

          let rebuildInfo = {
            mode: 'skipped_appearance_only',
            rebuilt_parts: [],
            reused_parts: applied.reused_parts ?? [],
            invalidated_parts: [],
            elapsed_ms: 0,
            pairwise_check: null
          }

          if (incremental_rebuild && applied.rebuild_required) {
            const compiled = compileDesign(nextCand.parameters)
            try {
              const inc = await buildAssemblyIncremental(compiled, { bypassCache: bypass_cache })
              const pairwise = checkIncrementalPairwiseBounds(inc.measurements, inc.rebuilt_parts, Object.keys(compiled.inputs.parts))
              rebuildInfo = {
                mode: inc.mode,
                rebuilt_parts: inc.rebuilt_parts,
                reused_parts: inc.reused_parts,
                invalidated_parts: inc.invalidated_parts,
                bounds_mm: inc.bounds_mm,
                elapsed_ms: inc.elapsed_ms,
                pairwise_check: pairwise
              }
              nextCand.geometry_check = {
                ...(nextCand.geometry_check ?? {}),
                status: 'INCOMPLETE',
                scope: 'AABB_PREVIEW_ONLY', bounds_source:inc.cad?'occt_step_brep':'occt_preview_brep',
                step_sha256: null, glb_sha256: null,
                pairwise_status: pairwise.status,
                bounds_mm: inc.bounds_mm,
                incremental_mode: inc.mode,
                rebuilt_parts: inc.rebuilt_parts,
                reused_parts: inc.reused_parts,
                updated_at: nowIso()
              }
            } catch (occtErr) {
              return fail({error:'OCCT_REBUILD_FAILED',reason:occtErr.message})
            }
          }

          const violation=validatePins(nextCand,{envelope_mm:nextCand.geometry_check?.bounds_mm??nextCand.compiled_summary.envelope_mm})
          if (violation) return fail(violation)
          record?.(nextCand)
          await saveCandidate(head, nextCand)
          await appendWorkLoopEntry(head, {
            stage: 'Evolve',
            tool: 'apply_local_edit',
            request_id,
            op: local_op?.op,
            op_id: applied.op_id,
            draft_seq: applied.draft_seq,
            rebuild_mode: rebuildInfo.mode,
            outcome: 'APPLIED'
          })

          return {
            ok: true,
            tool: 'apply_local_edit',
            candidate_id: targetCandId,
            op: applied.op,
            op_id: applied.op_id,
            appearance_only: Boolean(applied.appearance_only),
            rebuild_required: Boolean(applied.rebuild_required),
            undone_op: applied.undone_op ?? null,
            preserved_subsequent_ops: applied.preserved_subsequent_ops ?? null,
            measurement: applied.measurement ?? null,
            diff: applied.diff,
            draft_seq: applied.draft_seq,
            draft_digest: applied.draft_digest,
            rebuild: rebuildInfo,
            elapsed_ms: +(performance.now() - t0).toFixed(2)
          }
        }
      )
    })

  }

  async function updateParameter(args) {
    const { project_id, candidate_id, request_id, local_op = null, expected_draft_seq = null, expected_draft_digest = null } = args
    let {changes}=args
    if(changes&&Object.hasOwn(changes,'axis_layout'))throw Error('AXIS_PREVIEW_REQUIRED')
    if(args.axis_apply!==undefined&&(changes||local_op||args.request_owner!=null))throw Error('FULL_SESSION_REQUIRED')
    if (local_op && changes) throw Error('USE_CHANGES_OR_LOCAL_OP')
    if (args.axis_apply===undefined && !local_op && (!changes || typeof changes!=='object' || Array.isArray(changes) || !Object.keys(changes).length))
      throw Error('PARAMETER_CHANGES_REQUIRED')
    if (local_op) {
      return applyLocalEdit({
        project_id,
        candidate_id,
        request_id,
        local_op,request_owner:args.request_owner,claim_generation:args.claim_generation,
        expected_draft_seq,
        expected_draft_digest,
        expected_revision:args.expected_revision, expected_revision_sha256:args.expected_revision_sha256
      })
    }
    return locked(runsRoot, project_id, async head => {
      return guardedWrite(head, 'update_parameter', request_id, args, async record => {
        assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
        const candidate = await loadCandidate(head, candidate_id)
        await checkDraftVersion(head, candidate, expected_draft_seq, expected_draft_digest)
        if(record&&args.axis_apply!==undefined)throw Error('FULL_SESSION_REQUIRED')
        const plan=args.axis_apply===undefined?null:await axisPlan(head,args,true)
        if(plan)changes=plan.changes
        const before = structuredClone(candidate.parameters)
        const nextParams = { ...before, ...changes }
        if(changes.part_patches){
          nextParams.part_patches={...before.part_patches}
          for(const [id,patch] of Object.entries(changes.part_patches)){
            const prev=before.part_patches?.[id]
            nextParams.part_patches[id]=patch?{...prev,...patch}:patch
            if(patch?.material_id&&patch.material_id!==prev?.material_id){
              if(!patch.cmf)delete nextParams.part_patches[id].cmf
            }else if(prev?.cmf&&patch?.cmf)nextParams.part_patches[id].cmf={...prev.cmf,...patch.cmf}
          }
        }
        if(changes.material_id&&changes.material_id!==before.material_id&&!Object.hasOwn(changes,'default_cmf'))nextParams.default_cmf=null
        const compiled = compileDesign(nextParams)
        checkMapping(compiled,await loadIntent(head))
        const priorGraph=compileDesign(before)
        assertAllStockThickness(compiled,priorGraph)
        const violation = validatePins({...candidate,parameters:compiled.parameters}, compiled)
        if (violation) throw Error(violation.error + ' ' + violation.key)
        if(isDeepStrictEqual(before,compiled.parameters))
          return {ok:true,tool:'update_parameter',candidate_id,unchanged:true,draft_seq:candidate.draft_seq??0,draft_digest:computeDraftDigest(candidate)}
        const fields=structuredClone(editFields(candidate))
        candidate.parameters = compiled.parameters
        // Keep manufacturing overrides aligned with later explicit part patches.
        candidate.material_assignments = materialSummary(resolveAnyMaterial(compiled.default_material_id),compiled.parameters)
        {
          const ids=new Set(compiled.parts_manifest.map(p=>p.id))
          for(const [id,override] of Object.entries(candidate.part_manufacturing_overrides??{})){
            if(id==='__DEFAULT__')continue
            if(!ids.has(id)){delete candidate.part_manufacturing_overrides[id];continue}
            const patch=changes.part_patches?.[id]
            for(const key of ['material_id','finish','color_hex'])if(Object.hasOwn(override,key)&&(patch?.[key]!=null||patch?.cmf?.[key]!=null))
              override[key]=compiled.cmf_by_part[id][key]
          }
        }
        if(Object.hasOwn(changes,'floor_check_inputs'))bindFloorInputs(candidate,compiled)
        candidate.compiled_summary = compiled.summary
        recordFields(candidate,fields,'update_parameter',request_id)
        const cosmetic=isDeepStrictEqual(priorGraph.inputs,compiled.inputs)&&Object.keys(changes).every(k=>['part_patches','default_cmf'].includes(k))
        await saveDraft(head,candidate,{record,invalidateGeometry:!cosmetic,invalidateEngineering:!cosmetic})
        return {
          ok: true,
          tool: 'update_parameter',
          candidate_id,
          ...(plan?{axis_preview:plan.preview,op_id:candidate.edit_log.at(-1).op_id}:{}),
          changed_keys:Object.keys(changes),detail_level:'full',appearance_only:cosmetic,
          compiled_summary: compiled.summary,
          draft_seq: candidate.draft_seq,
          draft_digest: candidate.draft_digest,
          checks_stale: candidate.checks_stale
        }
      })
    })
  }

  async function assignMaterial(args) {
    const {
      project_id,
      candidate_id,
      request_id,
      material_id = null,
      finish = null,
      cmf_color_hex = null,
      part_id = null,
      process_id = null,
      temper = null,
      surface_treatment = null,
      coating_thickness_um = null,
      manufacturing_constraints = null
    } = args
    if(part_id!=null&&[material_id,process_id,temper,surface_treatment,coating_thickness_um,manufacturing_constraints].every(v=>v==null)){
      const result=await applyLocalEdit({project_id,candidate_id,request_id,request_owner:args.request_owner,claim_generation:args.claim_generation,expected_revision:args.expected_revision,
        expected_revision_sha256:args.expected_revision_sha256,expected_draft_digest:args.expected_draft_digest,
        expected_draft_seq:args.expected_draft_seq,local_op:{op:'set_appearance',target:{part_id},
          ...(cmf_color_hex!=null?{color_hex:cmf_color_hex}:{}),...(finish!=null?{finish}:{})}})
      return {...result,tool:'assign_material',part_id}
    }
    return locked(runsRoot, project_id, head => guardedWrite(head,'assign_material',request_id,args,async record=>{
      assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
      const candidate=await loadCandidate(head,candidate_id)
      await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
      if (material_id!=null) resolveAnyMaterial(material_id)
      if (process_id!=null && !getProcessProfile(process_id)) throw Error('UNKNOWN_PROCESS '+process_id)
      if (coating_thickness_um!=null && (!Number.isFinite(coating_thickness_um)||coating_thickness_um<0)) throw Error('INVALID_COATING')
      const initial=compileDesign(candidate.parameters)
      if (part_id!=null && !Object.hasOwn(initial.inputs.parts,part_id))
        throw Error('PART_NOT_FOUND '+part_id)
      const key=part_id ?? '__DEFAULT__'
      const overrides=candidate.part_manufacturing_overrides ??= {}
      const fields=structuredClone(editFields(candidate))
      const prior=overrides[key] ?? {}
      const cmf=visualFields({...(cmf_color_hex!=null?{color_hex:cmf_color_hex}:{}),...(finish!=null?{finish}:{})})
      const physical=Object.fromEntries(Object.entries({material_id,process_id,temper,surface_treatment,coating_thickness_um})
        .filter(([,v])=>v!=null))
      if (manufacturing_constraints) physical.manufacturing_constraints={...prior.manufacturing_constraints,...manufacturing_constraints}
      if (!Object.keys(physical).length && !Object.keys(cmf).length) throw Error('MATERIAL_CHANGES_REQUIRED')
      const original=part_id?initial.cmf_by_part[key]:resolveAnyMaterial(initial.default_material_id)
      if(material_id===(original.material_id??original.id))delete physical.material_id
      for(const k of Object.keys(cmf))if(!physical.material_id&&cmf[k]===original[k])delete cmf[k]
      if(!Object.keys(physical).length&&!Object.keys(cmf).length)
        return {ok:true,tool:'assign_material',candidate_id,unchanged:true,draft_seq:candidate.draft_seq,draft_digest:computeDraftDigest(candidate)}
      if(Object.keys(physical).length)overrides[key]={...prior,...physical}
      const p=candidate.parameters
      if (part_id) {
        const patch=(p.part_patches ??= {})[key] ??= {}
        if(physical.material_id){
          patch.material_id=material_id
          delete patch.cmf
        }
        if (Object.keys(cmf).length) patch.cmf={...patch.cmf,...cmf}
      } else {
        if(physical.material_id){p.material_id=material_id;p.default_cmf=null}
        if (Object.keys(cmf).length) p.default_cmf={...p.default_cmf,...cmf}
      }
      const compiled=compileDesign(p)
      if(material_id){
        for(const row of compiled.parts_manifest)if(row.material===material_id&&(!part_id||row.id===part_id))
          assertStockThickness(compiled,row.id)
      }
      const violation=validatePins(candidate,compiled)
      if (violation) throw Error(violation.error+' '+violation.key)
      candidate.material_assignments=materialSummary(resolveAnyMaterial(compiled.default_material_id),p)
      candidate.compiled_summary=compiled.summary
      if(!recordFields(candidate,fields,'assign_material',request_id))
        return {ok:true,tool:'assign_material',candidate_id,unchanged:true,draft_seq:candidate.draft_seq,draft_digest:computeDraftDigest(candidate)}
      const appearanceOnly=!Object.keys(physical).length
      if(part_id)Object.assign(candidate.edit_log.at(-1),{target:{part_id},before_slice:{[part_id]:original},
        actor:args.actor==='workspace_user'?'workspace_user':'agent'})
      await saveDraft(head,candidate,{record,invalidateGeometry:!appearanceOnly,invalidateEngineering:!appearanceOnly})
      return {ok:true,tool:'assign_material',candidate_id,part_id:key,appearance_only:appearanceOnly,
        rebuild_required:!appearanceOnly,checks_stale:candidate.checks_stale,part_override:overrides[key],
        material_assignments:candidate.material_assignments,draft_seq:candidate.draft_seq,draft_digest:candidate.draft_digest}
    }))
  }

  async function runManufacturingDfmCheck(args) {
    const {
      project_id, candidate_id, request_id = `dfm-${randomUUID().slice(0, 8)}`,
      part_id: targetPartId, process_id, material_id, pull_direction, manufacturing_constraints,
      expected_draft_seq, expected_draft_digest, geometry_spec, only_stale = false
    } = args
    const state = await enrichState(project_id)
    if ((expected_draft_seq!=null||expected_draft_digest!=null) &&
        (expected_draft_seq!==state.active_candidate?.draft_seq || expected_draft_digest!==state.active_candidate?.draft_digest))
      throw Error('STALE_DRAFT_CONFLICT')
    const targetCandidateId = candidate_id ?? state.active_candidate?.candidate_id ?? null
    if (targetCandidateId && targetCandidateId!==state.active_candidate?.candidate_id) throw Error('STALE_CANDIDATE')
    if (!targetPartId) throw Error('DFM_PART_ID_REQUIRED')
    const declared = Object.hasOwn(state.part_manufacturing_specs,targetPartId)
    if (!geometry_spec && !declared) throw Error('PART_NOT_FOUND '+targetPartId)
    const basePartSpec = declared ? state.part_manufacturing_specs[targetPartId] : createPartManufacturingSpec({
      part_id: targetPartId,
      product_id: project_id,
      revision_id: targetCandidateId ? `cand:${targetCandidateId}` : 'uncommitted'
    })

    const mergedConstraints = {
      ...(basePartSpec.manufacturing_constraints ?? {}),
      ...(manufacturing_constraints ?? {}),
      ...(pull_direction ? { pull_direction } : {})
    }
    let inspection = null
    const committed=basePartSpec.revision_id===state.current_revision?.revision_sha256
    const current=async head=>{
      const c=await loadCandidate(head,targetCandidateId)
      await checkDraftVersion(head,c,state.active_candidate.draft_seq,state.active_candidate.draft_digest)
      if ((head.doc.head??null)!==(state.current_revision?.revision_sha256??null) ||
          (!geometry_spec && !committed && (c.geometry_check?.step_sha256??null)!==basePartSpec.geometry_ref)) throw Error('STALE_DRAFT_CONFLICT')
      return c
    }
    let geometryRef = basePartSpec.geometry_ref

    // Run real OCCT inspection (either from explicit manufacturing geometry_spec or committed revision STEP)
    const resolvedProcessId = process_id ?? basePartSpec.process_id
    if (geometry_spec) {
      const sectionPlanes = resolvedProcessId === 'aluminum_extrusion' && mergedConstraints.extrusion_axis
        ? buildExtrusionSectionPlanes(geometry_spec, mergedConstraints.extrusion_axis)
        : []
      inspection = await buildAndInspectManufacturingSolid(geometry_spec, { sectionPlanes })
      geometryRef = inspection.geometry_sha256
    } else if (resolvedProcessId && !['woodworking_panel','die_casting'].includes(resolvedProcessId) && !committed) {
      inspection=await locked(runsRoot,project_id,async head=>inspectDraftPart(head,await current(head),targetPartId))
    } else if (resolvedProcessId && !['woodworking_panel','die_casting'].includes(resolvedProcessId)) {
      const head = await readHead(runsRoot, project_id)
      const { item } = await pinned(head, {
        project_id,
        expected_revision: head.doc.revision,
        expected_revision_sha256: head.doc.head
      })
      const stepBytes = await bytesAt(item, 'outputs/assembly.step')
      if (head.doc.head !== state.current_revision.revision_sha256) throw new Error('STALE_REVISION')
      // report.members is emitted in transfer order after OCCT has reread and
      // intersected every STEP root with its source solid. Object keys can reorder.
      const evidence = JSON.parse(await bytesAt(item, 'outputs/geometry.json'))
      const members = evidence.report?.members ?? []
      const solidIdx = members.findIndex(m => m.id === targetPartId)
      if (solidIdx < 0) throw new Error('PART_NOT_FOUND ' + targetPartId)
      const stepInfo = await inspectStepForManufacturing(stepBytes, { solidIndex: solidIdx })
      inspection = stepInfo.solids[0]
      const expected = members[solidIdx].read_mm3
      if (stepInfo.step_sha256 !== evidence.artifacts?.['assembly.step']?.sha256 ||
          stepInfo.roots !== members.length || new Set(members.map(m => m.id)).size !== members.length ||
          inspection?.solid_index !== solidIdx || !Number.isFinite(expected) || !Number.isFinite(inspection.volume_mm3) ||
          Math.abs(inspection.volume_mm3 - expected) > Math.max(0.001, expected * 1e-6))
        throw new Error('STEP_PART_MAPPING_UNVERIFIED')
      geometryRef = stepInfo.step_sha256 + ':solid' + solidIdx
    }

    const partSpec = createPartManufacturingSpec({
      ...basePartSpec,
      material_id: material_id ?? basePartSpec.material_id,
      process_id: resolvedProcessId,
      geometry_ref: geometryRef,
      manufacturing_constraints: mergedConstraints
    })
    // A what-if check cannot replace evidence for the declared design.
    const input = dfmInputFingerprint(partSpec)
    const study = !!geometry_spec || input !== dfmInputFingerprint(basePartSpec)
    const studyPrefix = `study:${basePartSpec.revision_id}:${geometry_spec ? 'geometry' : 'settings'}:`
    if (study) partSpec.revision_id = studyPrefix + input
    const fingerprint = study ? dfmInputFingerprint(partSpec) : input
    const discovery = discoverApplicableDfmChecks(partSpec)

    return locked(runsRoot,project_id,head=>checkOrRecordIdempotency(head,'run_engineering_check',request_id,args,async()=>{
      assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
      const candidate = !geometry_spec || args.scope==='all' ? await current(head) : null
      // Compare with the immediately preceding run, even when revisiting a prior design.
      const scoped = (await loadAllDfmEvidence(head.base)).filter(r =>
        r.product_id === project_id && r.part_id === targetPartId && r.process_id === partSpec.process_id &&
        (study ? r.revision_id?.startsWith(studyPrefix) : r.revision_id === partSpec.revision_id))
      const latest = scoped.sort((a,b) => b.recorded_at.localeCompare(a.recorded_at) || a.report_index - b.report_index)[0]
      const prior = scoped.filter(r => r.input_fingerprint === latest.input_fingerprint)
      const priorValidity = evaluateSelectiveEvidenceValidity(prior, { [targetPartId]: partSpec })
      const beforeReport = latest && prior.length === latest.report_size
        ? { ...latest.report_summary, checks: prior.map(r => r.result) } : null
      const cached = only_stale && beforeReport && !priorValidity.stale_count && latest.input_fingerprint === fingerprint
      const dfmReport = cached ? beforeReport : evaluatePartDfm({ partSpec, inspection })
      if (cached && dfmReport.canonical_material) dfmReport.canonical_material = partSpec.canonical_material
      const reexecutedCheckIds = cached ? [] : dfmReport.checks.map(c => c.check_id)
      const beforeAfter = beforeReport ? compareDfmReports(beforeReport, dfmReport) : null
      const riskSummary = buildDfmRiskSummary(dfmReport)
      const saved = cached ? [] : await savePartDfmEvidence(head.base, partSpec, dfmReport, fingerprint)
      const decisionId = !study && riskSummary.requires_human_confirmation ? 'DEC_DFM_' + fingerprint : null

      await appendWorkLoopEntry(head, {
        stage: 'Evaluate',
        tool: 'run_engineering_check',
        scope: 'dfm',
        request_id,
        part_id: targetPartId,
        process_id: partSpec.process_id,
        overall_status: dfmReport.overall_status,
        reexecuted_checks: reexecutedCheckIds.length,
        decision_id: decisionId,
        outcome: dfmReport.overall_status
      })
      const dfm = {
        ok: true,
        tool: 'run_engineering_check',
        scope: 'dfm',
        independent_study: study,
        part_spec: partSpec,
        discovery,
        dfm_report: dfmReport,
        risk_summary: riskSummary,
        before_after_comparison: beforeAfter,
        selective_invalidation: {
          prior_valid_checks: priorValidity.valid_check_ids,
          prior_stale_checks: priorValidity.stale_check_ids,
          reexecuted_check_ids: reexecutedCheckIds
        },
        decision_id: decisionId,
        saved_evidence_count: saved.length
      }
      if(args.scope!=='all')return dfm
      const eng=await engineeringChecks(head,candidate)
      const statuses=[eng.overall_status,dfmReport.overall_status]
      return {...eng,overall_status:statuses.includes('FAIL')?'FAIL':statuses.every(s=>s==='PASS')?'PASS':'INCOMPLETE',dfm}
    }))
  }

  function buildExtrusionSectionPlanes(geometrySpec, axis) {
    const o = geometrySpec?.base?.origin ?? [0, 0, 0]
    const sz = geometrySpec?.base?.size ?? [40, 40, geometrySpec?.base?.height ?? 100]
    const axIdx = Math.abs(axis[0]) > 0.8 ? 0 : Math.abs(axis[1]) > 0.8 ? 1 : 2
    const len = sz[axIdx] ?? 100
    return [0.15, 0.5, 0.85].map((frac, idx) => {
      const pt = [...o]
      pt[axIdx] = o[axIdx] + len * frac
      return { label: `station_${idx + 1}`, origin: pt, normal: axis }
    })
  }

  async function engineeringChecks(head,candidate) {
    const compiled=compileDesign(candidate.parameters)
    const checks=runGenericEngineeringChecks(compiled,candidate.geometry_check?.assembly,candidate)
    candidate.engineering_checks=checks
    candidate.checks_stale=checks.some(c=>c.reason==='FLOOR_INPUTS_REQUIRE_REVIEW')
    candidate.updated_at=nowIso()
    await saveCandidate(head,candidate)
    const statuses=checks.map(c=>c.status)
    const overall=statuses.includes('FAIL')?'FAIL':statuses.every(s=>s==='PASS')?'PASS':'INCOMPLETE'
    return {ok:true,tool:'run_engineering_check',candidate_id:candidate.candidate_id,overall_status:overall,checks}
  }
  async function runEngineeringCheck(args) {
    const {project_id,candidate_id,request_id,scope='engineering'}=args
    if(!['engineering','all','dfm'].includes(scope))throw Error('INVALID_SCOPE')
    if(scope!=='engineering'){
      const replay=await locked(runsRoot,project_id,head=>readIdempotentResult(head,'run_engineering_check',request_id,args))
      if(replay)return replay
      return runManufacturingDfmCheck(args)
    }
    return locked(runsRoot,project_id,head=>checkOrRecordIdempotency(head,'run_engineering_check',request_id,args,async()=>{
      assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
      const active=(await loadMeta(head)).active_candidate_id
      if(!active)throw Error('NO_CANDIDATE_FOR_ENGINEERING_CHECK')
      if(candidate_id && candidate_id!==active)throw Error('STALE_CANDIDATE')
      const candidate=await loadCandidate(head,active)
      if(args.expected_draft_seq!=null||args.expected_draft_digest!=null)
        await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
      return engineeringChecks(head,candidate)
    }))
  }

  // Carry the same design inputs and fabrication settings through both journal phases.
  function revisionInputs(candidate) {
    const graph = compileDesign(candidate.parameters)
    assertAssemblySupported(graph)
    return {method:graph.method,inputs:graph.inputs}
  }

  async function proposeRevision(args) {
    const { project_id, candidate_id, request_id } = args
    return locked(runsRoot,project_id,async head=>{
      assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
      const candidate=await loadCandidate(head,candidate_id)
      const seq=candidate.draft_seq??0, digest=computeDraftDigest(candidate)
      const stamped=args.expected_draft_seq!=null || args.expected_draft_digest!=null
      await checkDraftVersion(head,candidate,stamped?args.expected_draft_seq:seq,stamped?args.expected_draft_digest:digest)
      if(candidate.failed_edits?.length)throw Error('UNRESOLVED_LOCAL_EDIT')
      const rev=head.doc.revision, sha=head.doc.head??''
      const result=await checkOrRecordIdempotency(head,'propose_revision',request_id,args,async()=>{
        const existing=(await loadDecisions(head)).pending.find(d=>proposalMatches(head,candidate,d))
        const p=candidate.pending_proposal
        // Re-read constraints, references and DFM receipts even on identical geometry.
        if(existing&&await currentDelivery(head,candidate,(await readHistory(head))[0])){
          return {ok:true,tool:'propose_revision',candidate_id,preview_sha256:p.preview_sha256,
            decision_id:p.decision_id,changes:p.changes,blockers:p.blockers,part_ids:p.part_ids,
            dfm_failures:p.dfm_failures,head_revision:rev,reused:true}
        }
        const commitId=commitKey(candidate_id,rev+1,request_id)
        const preview=await mutateLocked(runsRoot,head,{
          request_id:commitId,project_id,expected_revision:rev,expected_revision_sha256:sha,
          rebuild:revisionInputs(candidate)
        },null,{preview:true,captureDelivery:captureDelivery(candidate_id)})
        if(!preview.ok)return preview
        const {preview_sha256,changes,blockers,part_ids,dfm_failures}=preview
        const decision_id=`DEC_COMMIT_${candidate_id}_${randomUUID()}`
        candidate.pending_proposal={binding:preview.binding,decision_id,part_ids,dfm_failures,draft_seq:seq,draft_digest:digest,preview_sha256,
          commit_request_id:commitId,source_request_id:request_id,expected_revision:rev,expected_revision_sha256:sha,
          changes,blockers,proposed_at:nowIso()}
        candidate.status='PROPOSED_REVISION'
        candidate.updated_at=nowIso()
        await saveCandidate(head,candidate)
        const decisions=await loadDecisions(head)
        for(const d of decisions.pending){
          if(d.kind==='COMMIT_REVISION_APPROVAL' && d.candidate_id===candidate_id && d.status==='OPEN')
            d.status='SUPERSEDED'
        }
        decisions.pending.push({
          decision_id,kind:'COMMIT_REVISION_APPROVAL',status:'OPEN',
          question:`Approve committing "${candidate.label}" as formal DesignRevision R${rev+1}?`,
          candidate_id,preview_sha256,draft_seq:seq,draft_digest:digest,expected_revision:rev,expected_revision_sha256:sha,created_at:nowIso()
        })
        await saveDecisions(head,decisions)
        return {ok:true,tool:'propose_revision',candidate_id,preview_sha256,decision_id,
          changes,blockers,part_ids,dfm_failures,head_revision:rev}
      })
      if(result.replayed && result.ok && (result.head_revision!==rev ||
        candidate.pending_proposal?.decision_id!==result.decision_id || candidate.pending_proposal?.preview_sha256!==result.preview_sha256))
        throw Error('STALE_OR_MISSING_PROPOSAL')
      // A cached preview bypasses delivery capture and may predate the stock guard.
      if(result.replayed && result.ok)assertAllStockThickness(compileDesign(candidate.parameters))
      if(result.ok)await reconcileRequests(head,await loadMeta(head),undefined,undefined,[candidate])
      return result
    })
  }

  async function finishCommit(head,item,replayed) {
    const {row,pin}=item,approval=row.approval
    await reconcileCommit(head,item,await loadCandidate(head,approval.candidate_id),await loadDecisions(head))
    return {ok:true,tool:'commit_revision',candidate_id:approval.candidate_id,
      revision:row.revision,revision_sha256:pin,dimensions_mm:row.observed.dimensions_mm,
      replayed,invalidated:['evidence','picks','drawings','approval'],production_release:'NONE'}
  }

  async function commitRevision({project_id,candidate_id,request_id,preview_sha256,authorization,
    expected_revision,expected_revision_sha256,expected_draft_seq,expected_draft_digest}) {
    if(authorization?.approved!==true||authorization?.actor!=='workspace_user'||!authorization.decision_ref)
      throw Error('HUMAN_APPROVAL_REQUIRED commit_revision')
    return locked(runsRoot,project_id,async head=>{
      const prior=(await readHistory(head)).find(r=>r.row.approval?.decision_ref===authorization.decision_ref)
      if(prior){
        const {row}=prior,a=row.approval
        if(row.preview_sha256!==preview_sha256||a.candidate_id!==candidate_id||
            a.draft_seq!==expected_draft_seq||a.draft_digest!==expected_draft_digest||
            row.revision-1!==expected_revision||(row.previous??'')!==expected_revision_sha256)
          throw Error('APPROVAL_REPLAY_CONFLICT')
        return finishCommit(head,prior,true)
      }
      assertExpectedRevision(head,expected_revision,expected_revision_sha256)
      const candidate=await loadCandidate(head,candidate_id)
      await checkDraftVersion(head,candidate,expected_draft_seq,expected_draft_digest)
      const prop=candidate.pending_proposal
      if(!prop||prop.preview_sha256!==preview_sha256||prop.draft_digest!==computeDraftDigest(candidate))
        throw Error('STALE_OR_MISSING_PROPOSAL')
      assertExpectedRevision(head,prop.expected_revision,prop.expected_revision_sha256)
      const approval={actor:authorization.actor,approved:true,decision_ref:authorization.decision_ref,
        candidate_id,draft_seq:expected_draft_seq,draft_digest:expected_draft_digest}
      const item=await mutateLocked(runsRoot,head,{
        request_id:prop.commit_request_id,project_id,expected_revision:prop.expected_revision,
        expected_revision_sha256:prop.expected_revision_sha256,rebuild:revisionInputs(candidate)
      },null,{previewHash:preview_sha256,captureDelivery:captureDelivery(candidate_id,authorization,preview_sha256),approval})
      return finishCommit(await readHead(runsRoot,project_id),item,false)
    })
  }

  async function renderProductView(args) {
    const {project_id,candidate_id,view_preset='iso',part_id}=args
    if (!['iso','front','side','top','bottom'].includes(view_preset)) throw Error('INVALID_VIEW')
    return locked(runsRoot,project_id,async head=>{
      assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
      if (candidate_id==='') throw Error('INVALID_CANDIDATE_ID')
      const id=candidate_id??(!head.doc.head?(await loadMeta(head)).active_candidate_id:null)
      let glb,cmf,bounds,bodyBounds,candidate,intent,refs,frozen,preview
      if(id){
        candidate=await loadCandidate(head,id)
        intent=await loadIntent(head)
        refs=intent?.media_attachments??[]
        const compiled=compileDesign(candidate.parameters)
        preview=await buildAssemblyIncremental(compiled)
        cmf=compiled.cmf_by_part
        bounds=preview.bounds_mm
        bodyBounds=compiled.body_envelope_mm
      }else{
        const {item,data}=await pinned(head,{project_id,expected_revision:head.doc.revision,expected_revision_sha256:head.doc.head??''})
        glb=await bytesAt(item,'outputs/model.glb')
        frozen=JSON.parse(await bytesAt(item,'design/delivery.json'))
        refs=frozen.references??[]
        cmf=frozen.cmf
        bounds=data.dimensions_mm
        bodyBounds=frozen.declaration.body_envelope_mm
      }
      const all=preview?.triangles_by_part??meshes(glb)
      if(part_id!=null && !Object.hasOwn(all,part_id)) throw Error('PART_NOT_FOUND '+part_id)
      const tris=part_id?{[part_id]:all[part_id]}:all
      const png=await render(tris,cmf,view_preset)
      const renderDir=join(head.folder,'assets','renders')
      await mkdir(renderDir,{recursive:true})
      const image_sha256=sha256(png)
      const image_path=join(renderDir,image_sha256+'.png')
      await writeFile(image_path,png)
      const result={ok:true,tool:'render_view',source:id?'candidate:'+id:'revision:'+head.doc.head,
        candidate_id:id,...(part_id==null?{}:{part_id}),view_preset,image_path,image_sha256,image_bytes:png.length,
        bounds_mm:bounds,body_envelope_mm:bodyBounds,part_count:Object.keys(tris).length}
      result.revision=head.doc.revision
      result.revision_sha256=head.doc.head??''
      const images=[]
      if (args.reference_sha256!=null) {
        const ref=refs.find(r=>r.sha256===args.reference_sha256)
        const bytes=await referenceBytes(head,ref)
        result.reference_sha256=ref.sha256
        result.reference_path=join(head.folder,'assets',ref.stored_name)
        if (args.include_images) images.push({kind:'REFERENCE',mimeType:bytes[0]===137?'image/png':'image/jpeg',sha256:ref.sha256,bytes})
      }
      if (args.include_images) {
        images.push({kind:part_id?'ISOLATED_MESH':'MODEL',mimeType:'image/png',sha256:image_sha256,bytes:png})
        result.images=images.map(({bytes,...item})=>item)
        result.image_data=images.map(({bytes})=>bytes.toString('base64'))
      }
      if(id){
        result.preview={scope:'VISUAL_ONLY',mode:preview.mode,unique_shapes:preview.unique_shapes,
          rebuilt:preview.rebuilt_parts.length,reused:preview.reused_parts.length}
        const target=reviewTarget(project_id,candidate,intent)
        Object.assign(result,target)
        if(part_id==null && refs.length) {
          result.view_id=registerView(candidate,target,view_preset,image_sha256)
          await saveCandidate(head,candidate)
        }
        result.visual_review=reviewState(project_id,candidate,intent)
      }else{
        result.draft_seq=frozen.draft_seq
        result.draft_digest=frozen.draft_digest
        result.visual_review=frozen.visual_review??null
        result.visual_interface=visualState(head.doc,result,sha256(glb),cmf[part_id]?.material_id)
        await saveVisualState(head,result.visual_interface)
      }
      await appendWorkLoopEntry(head,{tool:'render_view',source:result.source,view_preset,part_id,image_sha256,view_id:result.view_id,draft_seq:result.draft_seq,draft_digest:result.draft_digest})
      return result
    })
  }

  async function openLivingWorkspace({ project_id = null } = {}) {
    if (!livingServer?.listening) {
      opening??=openWorkspace({agentRuntime:api,runsRoot,commit:commitRevision})
      try{
        const started=await opening
        livingServer=started.server
        livingUrl=started.url
      }finally{opening=null}
    }
    return {
      ok: true,
      tool: 'open_living_workspace',
      workspace_url: project_id ? livingUrl + '?project=' + encodeURIComponent(project_id) : livingUrl,
      project_id
    }
  }

  function dfmSummary(dfmRecs){
    return {
        total_records: dfmRecs.length,
        valid_count: dfmRecs.filter(r => r.validity === 'VALID').length,
        stale_count: dfmRecs.filter(r => r.validity === 'STALE').length,
        failure_count:dfmRecs.filter(r=>r.validity==='VALID'&&r.result.status==='FAIL').length,
        stale_failure_count:dfmRecs.filter(r=>r.validity==='STALE'&&r.result.status==='FAIL').length,
        statuses: dfmRecs.filter(r=>r.validity==='VALID'&&r.result.status==='FAIL').slice(0,10).map(r => ({
          part_id: r.part_id,
          check_id: r.check_id,
          process_id: r.process_id,
          status: r.result.status,
          validity: r.validity
        }))
      }
  }

  function summarizeState(fullState, activeFullCand = null) {
    const dfmRecs = fullState.dfm_evidence_validity?.records ?? []
    return {
      schema_version: fullState.schema_version,
      detail_level: 'summary',
      product_id: fullState.product_id,
      state_digest: fullState.state_digest,
      current_revision: fullState.current_revision,
      completion_state: fullState.completion_state,
      visual_review: fullState.visual_review,
      active_candidate: fullState.active_candidate
        ? {
            ...fullState.active_candidate,
            compiled_summary: activeFullCand?.compiled_summary ?? null,
            geometry_check: activeFullCand?.geometry_check
              ? {
                  status: activeFullCand.geometry_check.status,
                  step_solids: activeFullCand.geometry_check.step_solids,
                  assembly:activeFullCand.geometry_check.assembly,
                  bounds_mm: activeFullCand.geometry_check.bounds_mm,
                  bounds_source:activeFullCand.geometry_check.bounds_source,
                  step_sha256: activeFullCand.geometry_check.step_sha256,
                  glb_sha256: activeFullCand.geometry_check.glb_sha256
                }
              : null
          }
        : null,
      candidate_count: fullState.candidate_count,
      candidates_summary: (fullState.candidates_summary ?? []).map(c => ({
        candidate_id: c.candidate_id,
        label: c.label,
        status: c.status,
        checks_stale: c.checks_stale
      })),
      material_assignments: fullState.material_assignments,
      part_count:Object.keys(fullState.cmf_by_part??{}).length,
      workspace_messages:(fullState.workspace_messages??[]).slice(-3),
      detail_path:'get_product_state detail_level=full',
      decision_feedback:(fullState.decision_feedback??[]).slice(-5),
      confirmed_requirements: fullState.confirmed_requirements,
      unknowns: (fullState.unknowns ?? []).map(u => ({
        field: u.field,
        blocking: Boolean(u.blocking),
        why_it_matters: u.why_it_matters ?? null
      })),
      known_issues: fullState.known_issues,
      verification_status: fullState.verification_status,
      dfm_summary:dfmSummary(dfmRecs),
      pending_decisions: (fullState.pending_decisions ?? [])
        .filter(d => d.status === 'OPEN')
        .map(d => ({ decision_id: d.decision_id, kind: d.kind, status: d.status })),
      recent_operations: (fullState.recent_operations ?? []).slice(-5)
    }
  }

  async function callTool(name, args = {}) {
    if (Object.hasOwn(args, 'user_confirmed') || Object.hasOwn(args, 'approve_commit')) throw new Error('HUMAN_APPROVAL_REQUIRED')
    switch (name) {
      case 'start_product': return startProduct(args)
      case 'ingest_multimodal_intent': return ingestMultimodal(args)
      case 'workspace_receipt': return locked(runsRoot,args.project_id,head=>receipt(head,args))
      case 'get_product_state': {
        if(args.axis_preview!==undefined)return locked(runsRoot,args.project_id,async head=>({
          ok:true,tool:'get_product_state',axis_preview:(await axisPlan(head,args,false)).preview
        }))
        if(args.detail_level==='edit_history')return locked(runsRoot,args.project_id,async head=>{
          const active=(await loadMeta(head)).active_candidate_id,id=args.candidate_id??active
          if(!id)throw Error('NO_ACTIVE_CANDIDATE')
          return {ok:true,tool:'get_product_state',state:editHistoryPage(head.doc,await loadCandidate(head,id),args,active)}
        })
        if(args.detail_level==='inbox')return locked(runsRoot,args.project_id,async head=>{
          const meta=await loadMeta(head),all=(meta.workspace_messages??[]).filter(manualMessage)
          await reconcileRequests(head,meta)
          const start=args.after_request_id===undefined?0:all.findIndex(m=>m.request_id===args.after_request_id)+1
          const size=args.page_size??25
          if((args.after_request_id!==undefined&&!start)||!Number.isInteger(size)||size<1||size>100)throw Error('INVALID_PAGE')
          const items=all.slice(start).filter(m=>!['DONE','FAILED'].includes(m.status))
          const page=items.slice(0,size),candidates=new Map()
          for(const item of page){
            const id=item.selection_context?.candidate_id
            if(!id||item.status==='SAVED')continue
            if(!candidates.has(id)){
              try{candidates.set(id,await loadCandidate(head,id))}
              catch(error){
                if(!/^(HOLE_DEPTH_DECISION_REQUIRED|CANDIDATE_NOT_FOUND) /.test(error.message))throw error
                item.next_action='REVIEW_REQUEST_EVIDENCE_MANUALLY'
                continue
              }
            }
            const proof=candidates.get(id).request_results?.[item.request_id]
            if(proof)item.result=proof
            if(item.status==='AWAITING_CONFIRMATION')item.next_action='CHECK_USER_DECISION_OR_REVIEW_MANUALLY'
          }
          return {ok:true,items:page,next_cursor:items.length>size?page.at(-1).request_id:null}
        })
        if(args.project_id==='recent') return {ok:true,projects:await recent(runsRoot)}
        const {state:full,candidate} = await readProductState(args.project_id,args,true)
        if (args.detail_level === 'summary')
          return {ok:true,tool:'get_product_state',state:summarizeState(full,candidate)}
        return { ok: true, tool: 'get_product_state', state: full }
      }
      case 'inspect_product_capabilities': {
        const base = await helpers.inspect_product_capabilities()
        const occtProbe = args.probe_occt_manufacturing ? await probeOcctManufacturingApi() : null
        return {
          ...base,
          general_construction_capabilities: {
            connections: ['mortise_tenon','dowel'],
            primitives: ['box', 'rounded_box', 'cylinder', 'polygon', 'bezier', 'revolve'],
            orientations: ['Z', 'Y_NEG', 'Y_POS', 'X_POS', 'X_NEG', 'TILT_XZ:<deg>', 'TILT_YZ:<deg>'],
            assembly_limits: 'Input bytes, mesh coordinates, worker memory and runtime. No fixed part count.',
            revolve:'Closed profile.section_mm [radius,z] pairs around local Z through (D/2,D/2), size_mm [D,D,H]. Optional controls_mm maps zero-based segment to two cubic controls.',
            exports:[...formats],
            supports_feature_mapping: true,
            supports_part_patches: true,
            subassemblies: 'Disjoint groups of part_ids with an id and translation_mm [x,y,z] before scaling',
            supports_max_overall_height_mm: true,
            accepts: 'parameters.parts_spec[] with id, size_mm, shape, origin_mm, material_id, process, holes and hole_arrays'
          },
          materials: listAllMaterials().map(({id,name})=>({id,name})),
          manufacturing_process_profiles: listProcessProfiles().map(p => ({
            process_id: p.process_id,
            display_name: p.display_name,
            status: p.status,
            deterministic_checks: p.deterministic_checks,
            empirical_risk_checks: p.empirical_risk_checks,
            simulation_only_candidates: p.simulation_only_candidates
          })),
          material_processability_count: listMaterialProcessability().length,
          ...(occtProbe ? { occt_manufacturing_api: occtProbe } : {}),
          revision_approval: 'WORKSPACE_USER_ONLY'
        }
      }
      case 'create_candidate': return createCandidate(args)
      case 'construct_geometry': return constructGeometry(args)
      case 'update_parameter': return updateParameter(args)
      case 'assign_material': return assignMaterial(args)
      case 'inspect_part': return helpers.inspect_part(args)
      case 'render_view': return renderProductView(args)
      case 'run_geometry_check': return locked(runsRoot,args.project_id,async head=>{
        assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
        const candidate=await loadCandidate(head,args.candidate_id)
        if(args.expected_draft_seq!=null||args.expected_draft_digest!=null)
          await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
        const result=await verifyStep(head,candidate)
        const violation=validatePins(candidate,{envelope_mm:result.bounds_mm})
        return {...result,ok:result.ok&&!violation,status:violation?'FAIL':result.status,
          ...(violation?{violation}:{})}
      })
      case 'run_engineering_check': return runEngineeringCheck(args)
      case 'propose_revision': return proposeRevision(args)
      case 'commit_revision': throw Error('HUMAN_APPROVAL_REQUIRED')
      case 'export_pdf_package': {
        if (!args.allow_previous_valid_revision && !args.export_revision_sha256) {
          const blocked=await locked(runsRoot,args.project_id,async head=>{
            const id=(await loadMeta(head)).active_candidate_id
            const failure=id && (await loadCandidate(head,id)).failed_edits?.at(-1)
            if(failure)return {ok:false,tool:name,error:'INCOMPLETE_DRAFT_BLOCKS_FORMAL_EXPORT',
              last_local_failure:failure,last_valid_revision:head.doc.revision}
          })
          if(blocked)return blocked
        }
        return exportPdfProductPackage({ ...args, runsRoot })
      }
      case 'open_living_workspace': return openLivingWorkspace(args)
      default: throw new Error(`UNKNOWN_TOOL ${name}`)
    }
  }

  const api = {
    runsRoot,
    enrichState,
    readProductState,
    applyLocalEdit,
    callTool,
    async close() {
      if (livingServer) {
        await new Promise(resolve => livingServer.close(resolve))
        livingServer = null
        livingUrl = null
      }
    }
  }
  return api
}
