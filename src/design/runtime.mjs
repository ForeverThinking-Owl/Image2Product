import {prepareWorkspace} from './storage.mjs'
import { recordStep, verifyStep, inspectDraftPart } from './geometry-evidence.mjs'
import { captureDelivery } from './state.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readHead, readHistory } from './store.mjs'
import { locked, mutate, pinned, bytesAt } from './journal.mjs'
import { meshes } from '../engineering/mesh.mjs'
import { artifacts as buildCadArtifacts } from '../engineering/cad.mjs'
import { startProject } from './store.mjs'
import { recent, detail } from './journal.mjs'
import { implemented } from '../engineering/dispatch.mjs'
import { saveVisualState } from './state.mjs'
import { checkDraftVersion, assertExpectedRevision } from './guards.mjs'
import { listAllMaterials, resolveAnyMaterial } from '../engineering/materials.mjs'
import {
  compileDesign,
  evaluateCompletionState,
  extractPartManufacturingSpecs,
  runGenericEngineeringChecks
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
  buildDfmRiskSummary,
  compareDfmReports,
  evaluateSelectiveEvidenceValidity,
  loadAllDfmEvidence,
  savePartDfmEvidence
} from '../engineering/dfm-evidence.mjs'
import {
  ingestMultimodalCreativeInput
} from './references.mjs'
import { appendWorkLoopEntry, checkOrRecordIdempotency, readIdempotentResult, deriveLivingProductState, listCandidates, loadCandidate, loadDecisions, loadIntent, loadMeta, saveCandidate, saveDraft, saveDecisions, saveIntent, saveMeta } from './state.mjs'
import { nowIso, dimensionLimits, checkDimensions } from './intent.mjs'
import {
  applyLocalEditOnCandidate, validatePins,
  buildCompactLocalSummary,
  computeDraftDigest,
  extractAllFeaturesByPart
} from './local-edit.mjs'
import {
  assertAssemblySupported,
  measuredBounds,
  buildAssemblyIncremental,
  checkIncrementalPairwiseBounds
} from '../engineering/part-cache.mjs'

const sha256 = buf => createHash('sha256').update(buf).digest('hex')

function materialSummary(mat,parameters) {
  return {default_material_id:mat.id,name:mat.name,density_kg_m3:mat.density_kg_m3,
    color_hex:mat.color_hex,finish:mat.finish,roughness:mat.roughness,metalness:mat.metalness,
    source:mat.source,...parameters.default_cmf}
}

export function createProductAgentRuntime({runsRoot,version,openWorkspace,render,visualState,exportPdfProductPackage}){
  const helpers = {
    async inspect_product_capabilities() {
      return {ok:true,tool:'inspect_product_capabilities',runtime_version:version,environment:{ok:true,node:process.version,storage:'not_probed'},
        local_methods_count:implemented.length}
    },

    async inspect_part({ project_id, part_id, candidate_id = null }) {
      if (typeof part_id !== 'string' || !part_id.trim()) throw new Error('PART_ID_REQUIRED')
      return locked(runsRoot, project_id, async head => {
        const info = await detail(head, {
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head ?? '',
          reply: `part ${part_id}`
        })
        const {item}=await pinned(head,{project_id,expected_revision:head.doc.revision,expected_revision_sha256:head.doc.head})
        const frozen=JSON.parse(await bytesAt(item,'design/delivery.json'))
        return {
          manufacturing_spec:frozen.manufacturing_specs[part_id]??null,
          dfm_evidence:frozen.dfm.filter(r=>r.part_id===part_id),
          ok: true,
          tool: 'inspect_part',
          source: 'committed_revision',
          revision: head.doc.revision,
          revision_sha256: head.doc.head,
          part: info
        }
      })
    },

  }

  let livingServer = null
  let livingUrl = null

  async function readProductState(projectId) {
    const {state:base,candidate:fullCand,frozen,report,pendingLimits,history} = await deriveLivingProductState(runsRoot, projectId)
    let compiled = null
    const completion = evaluateCompletionState(base)
    let features = {}, projectionError = null
    let cmfByPart = {}
    let partManufacturing = { parts: {} }
    try {
      if (fullCand) {
        compiled = compileDesign(fullCand.parameters)
        features = extractAllFeaturesByPart(fullCand, compiled)
        cmfByPart = compiled.cmf_by_part ?? {}
        partManufacturing = extractPartManufacturingSpecs(compiled, {
          product_id: projectId,
          revision_id: frozen ? base.current_revision.revision_sha256 : `cand:${fullCand.candidate_id}`,
          geometry_ref: fullCand.geometry_check?.step_sha256 ?? null,
          part_overrides: fullCand.part_manufacturing_overrides ?? {}
        })
        if (frozen) {
          partManufacturing.parts=structuredClone(frozen.manufacturing_specs)
          cmfByPart=frozen.cmf
          for(const spec of Object.values(partManufacturing.parts)) spec.revision_id=base.current_revision.revision_sha256
          for(const [i,member] of (report.report?.members??[]).entries()){
            const spec=partManufacturing.parts[member.id]
            if(spec) spec.geometry_ref=report.artifacts['assembly.step'].sha256+':solid'+i
          }
        }
      }
    } catch (error) {
      projectionError = error.message
      cmfByPart = {}
    }
    const evidence = base.dfm_evidence_records ?? []
    const studies = evidence.filter(r=>r.revision_id?.startsWith('study:'))
    const records=fullCand?evidence.filter(r=>r.revision_id===(frozen?base.current_revision.revision_sha256:'cand:'+fullCand.candidate_id)):[]
    const dfmValidity = evaluateSelectiveEvidenceValidity(records, partManufacturing.parts)
    if(frozen){
      const retained=frozen.dfm.filter(r=>!records.some(x=>x.part_id===r.part_id&&x.process_id===r.process_id&&x.check_id===r.check_id))
      dfmValidity.records.push(...retained)
      dfmValidity.total+=retained.length
      dfmValidity.valid_count+=retained.length
      for(const r of retained) dfmValidity.valid_check_ids.push(r.part_id+':'+r.check_id)
    }
    return {candidate:fullCand,compiled,pendingLimits,history,state:{
      ...base,
      features_by_part: features,
      projection_error: projectionError,
      part_manufacturing_specs: partManufacturing.parts,
      dfm_evidence_validity: dfmValidity,
      independent_study_records: studies,
      completion_state: completion,
      cmf_by_part: cmfByPart,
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
            dimensions_mm:c.compiled_summary.envelope_mm,exceeds_limit:!!validatePins({...c,dimension_limits:limits},c.compiled_summary)}))}
        await saveMeta(head,{...meta,pending_limits:{review,intent:result.intent}})
        return {ok:true,tool:'ingest_multimodal_intent',pending_review:review,applied:false}
      }
      await saveIntent(head, result.intent)
      await appendWorkLoopEntry(head, { tool: 'ingest_multimodal_intent', vision_status: result.vision_status })
      return { ok: true, tool: 'ingest_multimodal_intent', needs_clarification: result.vision_status === 'HOST_OBSERVATIONS_REQUIRED', ...result }
      }
      return request_id == null ? record() : checkOrRecordIdempotency(head,'ingest_multimodal_intent',request_id,input,record)
    })
  }

  async function createCandidate(args) {
    const { project_id, request_id, candidate_id = null, label, summary = '', tradeoffs = [], parameters = {}, activate = true } = args
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'create_candidate', request_id, { project_id, candidate_id, label, parameters, activate }, async () => {
        const id = candidate_id ?? `cand-${randomUUID().slice(0, 8)}`
        if ((await listCandidates(head)).some(c => c.candidate_id === id)) throw new Error('CANDIDATE_ALREADY_EXISTS')
        const compiled = compileDesign(parameters)
        const pinned_parameters = {}
        const intent = await loadIntent(head)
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
        if (args.expected_draft_digest!=null||args.expected_draft_seq!=null) await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
        const compiled = compileDesign(candidate.parameters)
        assertAssemblySupported(compiled)
        const cad = await buildCadArtifacts('profile.design', compiled.inputs, null, false)
        const stepSha = sha256(cad.files['assembly.step'])
        const glbSha = sha256(cad.files['model.glb'])
        const bounds=measuredBounds(cad.result.measurements,Object.keys(compiled.inputs.parts))
        const violation=validatePins(candidate,{envelope_mm:bounds})
        if (violation) throw Error(violation.error+' '+violation.key)
        const parsedMeshes = meshes(cad.files['model.glb'])
        const ids=compiled.parts_manifest.map(p=>p.id)
        if (cad.result.report.step_solids!==ids.length || Object.keys(parsedMeshes).length!==ids.length ||
            ids.some(id=>!Object.hasOwn(parsedMeshes,id)||!Object.hasOwn(cad.result.measurements,id)))
          throw Error('ASSEMBLY_PART_MISMATCH')
        const triangleCount = Object.values(parsedMeshes).reduce((acc, arr) => acc + arr.length / 9, 0)
        const geomSummary = {
          status: cad.result.report.collisions.length || cad.result.failed_connections?.length ? 'FAIL' : 'PASS',
          method: 'profile.design',
          engine: cad.result.report.engine,
          step_solids: cad.result.report.step_solids,
          expected_parts: ids.length,
          assembly: {
            declared_interfaces:compiled.interfaces.length,
            declared_connections:Object.keys(compiled.inputs.connections).length,
            checked_connections:cad.result.interfaces.length,
            failed_connections:cad.result.failed_connections,
            fits:cad.result.interfaces,
            status:cad.result.failed_connections.length?'FAIL':
              compiled.interfaces.length || !cad.result.interfaces.length?'UNVERIFIED':'CHECKED_WITHIN_SCOPE'
          },
          step_sha256: stepSha,
          glb_sha256: glbSha,
          triangle_count: triangleCount,
          bounds_mm: bounds,
          declared_bounds_mm: compiled.envelope_mm,
          bounds_source: 'occt_mesh',
          design_sha256: cad.result.design_sha256 ?? null,
          blockers: [...cad.result.report.collisions,...cad.result.failed_connections],
          verified_at: nowIso()
        }
        candidate.compiled_summary = compiled.summary
        candidate.status = candidate.status === 'COMMITTED' ? 'COMMITTED' : 'CONSTRUCTED'
        await recordStep(head, candidate, cad, geomSummary)
        candidate.geometry_check = geomSummary
        candidate.engineering_checks = []
        candidate.checks_stale = false
        candidate.pending_proposal = null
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
    actor = 'agent',
    incremental_rebuild = true,
    bypass_cache = false
  }) {
    const t0 = performance.now()
    const stateBefore = await enrichState(project_id)
    const targetCandId = candidate_id ?? stateBefore.active_candidate?.candidate_id
    if (!targetCandId) throw new Error('NO_ACTIVE_CANDIDATE')

    const res = await locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(
        head,
        'apply_local_edit',
        request_id,
        { project_id, candidate_id: targetCandId, local_op, expected_draft_seq, expected_draft_digest },
        async () => {
          const meta = await loadMeta(head)
          if (meta.active_candidate_id && meta.active_candidate_id !== targetCandId) throw new Error('STALE_CANDIDATE')
          const cand = await loadCandidate(head, targetCandId)
          await checkDraftVersion(head,cand,expected_draft_seq,expected_draft_digest)
          const applied = applyLocalEditOnCandidate(cand, local_op, {
            expected_draft_seq,
            expected_draft_digest,
            actor
          })
          if (!applied.ok) {
            // Preserve last valid candidate geometry/parameters while recording observable local failure!
            if (applied.error !== 'STALE_DRAFT_CONFLICT') {
              cand.last_local_failure = {
                op: local_op?.op ?? 'unknown',
                target: local_op?.target ?? null,
                error: applied.error,
                reason: applied.reason ?? applied.error,
                conflicts: applied.conflicts ?? null,
                constraints: applied.constraints ?? null,
                available_features: applied.available_features ?? null,
                available_parts: applied.available_parts ?? null,
                blocking: true,
                at: nowIso()
              }
              await saveCandidate(head, cand)
            }
            return {
              ...applied,
              tool: 'apply_local_edit',
              candidate_id: targetCandId,
              elapsed_ms: +(performance.now() - t0).toFixed(2)
            }
          }

          const nextCand = applied.candidate
          nextCand.pending_proposal = null
          nextCand.status = 'EXPLORING'
          if (applied.rebuild_required) {
            nextCand.geometry_check = null
            nextCand.engineering_checks = []
            nextCand.checks_stale = true
          }
          if (nextCand.last_local_failure?.op===local_op?.op &&
              JSON.stringify(nextCand.last_local_failure.target)===JSON.stringify(local_op?.target??null))
            nextCand.last_local_failure=null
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
              const violation=validatePins(nextCand,{envelope_mm:measuredBounds(inc.measurements,Object.keys(compiled.inputs.parts))})
              if(violation)throw Error(violation.error+' '+violation.key)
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
                scope: 'AABB_PREVIEW_ONLY',
                step_sha256: null, glb_sha256: null,
                pairwise_status: pairwise.status,
                bounds_mm: inc.bounds_mm,
                incremental_mode: inc.mode,
                rebuilt_parts: inc.rebuilt_parts,
                reused_parts: inc.reused_parts,
                updated_at: nowIso()
              }
            } catch (occtErr) {
              // Real OCCT failure: do NOT overwrite valid parameters; record observable failure on original candidate!
              cand.last_local_failure = {
                op: local_op?.op ?? 'unknown',
                target: local_op?.target ?? null,
                error: 'OCCT_REBUILD_FAILED',
                reason: String(occtErr.message || occtErr),
                blocking: true,
                at: nowIso()
              }
              await saveCandidate(head, cand)
              return {
                ok: false,
                tool: 'apply_local_edit',
                candidate_id: targetCandId,
                error: 'OCCT_REBUILD_FAILED',
                reason: String(occtErr.message || occtErr),
                model_preserved: true,
                draft_seq: Number(cand.draft_seq ?? 0),
                draft_digest: cand.draft_digest ?? computeDraftDigest(cand),
                elapsed_ms: +(performance.now() - t0).toFixed(2)
              }
            }
          }

          const violation=validatePins(nextCand,compileDesign(nextCand.parameters))
          if (violation) throw Error(violation.error+' '+violation.key)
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

    return res
  }

  async function updateParameter(args) {
    const { project_id, candidate_id, request_id, changes, local_op = null, expected_draft_seq = null, expected_draft_digest = null } = args
    if (local_op && changes) throw Error('USE_CHANGES_OR_LOCAL_OP')
    if (!local_op && (!changes || typeof changes!=='object' || Array.isArray(changes) || !Object.keys(changes).length))
      throw Error('PARAMETER_CHANGES_REQUIRED')
    if (local_op) {
      return applyLocalEdit({
        project_id,
        candidate_id,
        request_id,
        local_op,
        expected_draft_seq,
        expected_draft_digest,
        actor: 'agent'
      })
    }
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'update_parameter', request_id, { project_id, candidate_id, changes, expected_draft_seq, expected_draft_digest }, async () => {
        const candidate = await loadCandidate(head, candidate_id)
        await checkDraftVersion(head, candidate, expected_draft_seq, expected_draft_digest)
        const before = structuredClone(candidate.parameters)
        const nextParams = { ...before, ...changes }
        const compiled = compileDesign(nextParams)
        const violation = validatePins({...candidate,parameters:compiled.parameters}, compiled)
        if (violation) throw Error(violation.error + ' ' + violation.key)
        candidate.parameters = compiled.parameters
        candidate.material_assignments = materialSummary(resolveAnyMaterial(compiled.default_material_id),compiled.parameters)
        {
          const ids=new Set(compiled.parts_manifest.map(p=>p.id))
          for(const id of Object.keys(candidate.part_manufacturing_overrides ?? {}))
            if(id!=='__DEFAULT__' && !ids.has(id))delete candidate.part_manufacturing_overrides[id]
        }
        candidate.compiled_summary = compiled.summary
        await saveDraft(head,candidate,{invalidateGeometry:true})
        return {
          ok: true,
          tool: 'update_parameter',
          candidate_id,
          before,
          after: candidate.parameters,
          compiled_summary: compiled.summary,
          draft_seq: candidate.draft_seq,
          draft_digest: candidate.draft_digest,
          checks_stale: true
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
    return locked(runsRoot, project_id, head => checkOrRecordIdempotency(head,'assign_material',request_id,args,async()=>{
      const candidate=await loadCandidate(head,candidate_id)
      await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
      if (material_id!=null) resolveAnyMaterial(material_id)
      if (process_id!=null && !getProcessProfile(process_id)) throw Error('UNKNOWN_PROCESS '+process_id)
      if (coating_thickness_um!=null && (!Number.isFinite(coating_thickness_um)||coating_thickness_um<0)) throw Error('INVALID_COATING')
      if (part_id!=null && !Object.hasOwn(compileDesign(candidate.parameters).inputs.parts,part_id))
        throw Error('PART_NOT_FOUND '+part_id)
      const key=part_id ?? '__DEFAULT__'
      const overrides=candidate.part_manufacturing_overrides ??= {}
      const prior=overrides[key] ?? {}
      const cmf={...(cmf_color_hex?{color_hex:cmf_color_hex}:{}),...(finish?{finish}:{})}
      const physical=Object.fromEntries(Object.entries({material_id,process_id,temper,surface_treatment,coating_thickness_um})
        .filter(([,v])=>v!=null))
      if (manufacturing_constraints) physical.manufacturing_constraints={...prior.manufacturing_constraints,...manufacturing_constraints}
      if (!Object.keys(physical).length && !Object.keys(cmf).length) throw Error('MATERIAL_CHANGES_REQUIRED')
      overrides[key]={...prior,...physical,...cmf}
      const p=candidate.parameters
      if (part_id) {
        const patch=(p.part_patches ??= {})[key] ??= {}
        if (material_id) patch.material_id=material_id
        if (Object.keys(cmf).length) patch.cmf={...patch.cmf,...cmf}
      } else {
        if (material_id) p.material_id=material_id
        if (Object.keys(cmf).length) p.default_cmf={...p.default_cmf,...cmf}
      }
      const compiled=compileDesign(p)
      const violation=validatePins(candidate,compiled)
      if (violation) throw Error(violation.error+' '+violation.key)
      candidate.material_assignments=materialSummary(resolveAnyMaterial(compiled.default_material_id),p)
      candidate.compiled_summary=compiled.summary
      const appearanceOnly=!Object.keys(physical).length
      await saveDraft(head,candidate,{invalidateGeometry:!appearanceOnly,invalidateEngineering:!appearanceOnly})
      return {ok:true,tool:'assign_material',candidate_id,part_id:key,appearance_only:appearanceOnly,
        rebuild_required:!appearanceOnly,checks_stale:candidate.checks_stale,part_override:overrides[key],
        material_assignments:candidate.material_assignments,draft_seq:candidate.draft_seq,draft_digest:candidate.draft_digest}
    }))
  }

  async function runManufacturingDfmCheck(args) {
    const {
    project_id,
    candidate_id = null,
    request_id = `dfm-${randomUUID().slice(0, 8)}`,
    part_id = null,
    process_id = null,
    material_id = null,
    pull_direction = null,
    manufacturing_constraints = {},
    expected_draft_seq,expected_draft_digest,
    geometry_spec = null,
    only_stale = false
    } = args
    const state = await enrichState(project_id)
    if ((expected_draft_seq!=null||expected_draft_digest!=null) &&
        (expected_draft_seq!==state.active_candidate?.draft_seq || expected_draft_digest!==state.active_candidate?.draft_digest))
      throw Error('STALE_DRAFT_CONFLICT')
    const targetCandidateId = candidate_id ?? state.active_candidate?.candidate_id ?? null
    if (targetCandidateId && targetCandidateId!==state.active_candidate?.candidate_id) throw Error('STALE_CANDIDATE')
    if (!part_id) throw Error('DFM_PART_ID_REQUIRED')
    const targetPartId = part_id
    if (!geometry_spec && !Object.hasOwn(state.part_manufacturing_specs,targetPartId)) throw Error('PART_NOT_FOUND '+targetPartId)
    const basePartSpec = state.part_manufacturing_specs?.[targetPartId] ?? createPartManufacturingSpec({
      part_id: targetPartId,
      product_id: project_id,
      revision_id: state.current_revision?.revision_sha256 ?? (targetCandidateId ? `cand:${targetCandidateId}` : 'uncommitted')
    })

    const mergedConstraints = {
      ...(basePartSpec.manufacturing_constraints ?? {}),
      ...(manufacturing_constraints ?? {}),
      ...(pull_direction ? { pull_direction } : {})
    }
    let inspection = null
    const committed=state.active_candidate?.status==='COMMITTED' &&
      state.active_candidate.committed_revision_sha256===state.current_revision?.revision_sha256
    const current=async head=>{
      const c=await loadCandidate(head,targetCandidateId)
      await checkDraftVersion(head,c,state.active_candidate.draft_seq,state.active_candidate.draft_digest)
      if ((head.doc.head??null)!==(state.current_revision?.revision_sha256??null) ||
          c.geometry_check?.step_sha256!==basePartSpec.geometry_ref && !committed) throw Error('STALE_DRAFT_CONFLICT')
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
      part_id: targetPartId,
      product_id: project_id,
      revision_id: geometry_spec ? 'study:'+geometryRef : basePartSpec.revision_id,
      material_id: material_id !== undefined && material_id !== null ? material_id : basePartSpec.material_id,
      process_id: resolvedProcessId,
      geometry_ref: geometryRef,
      manufacturing_constraints: mergedConstraints
    })

    const discovery = discoverApplicableDfmChecks(partSpec)
    const priorRecords=await locked(runsRoot,project_id,h=>loadAllDfmEvidence(h.base))
    const scoped=priorRecords.filter(r=>r.product_id===project_id && r.part_id===targetPartId && r.process_id===partSpec.process_id)
    const studyRevision=geometry_spec && (scoped.find(r=>r.revision_id===partSpec.revision_id)?.revision_id ??
      scoped.filter(r=>r.revision_id?.startsWith('study:')).sort((a,b)=>b.recorded_at.localeCompare(a.recorded_at))[0]?.revision_id)
    const priorForPart=scoped.filter(r=>r.revision_id===(studyRevision||partSpec.revision_id))
    const priorValidity = evaluateSelectiveEvidenceValidity(priorForPart, { [targetPartId]: partSpec })

    const fingerprint=sha256(JSON.stringify(partSpec))
    const cached=only_stale && priorForPart.length>0 && priorForPart.every(r=>
      r.input_fingerprint===fingerprint && r.report_size===priorForPart.length)
    const dfmReport = cached
      ? {...priorForPart[0].report_summary,checks:priorForPart.map(r=>r.result)}
      : evaluatePartDfm({ partSpec, inspection })
    const reexecutedCheckIds=cached?[]:dfmReport.checks.map(c=>c.check_id)
    const previousStatuses=priorForPart.map(r=>r.result.status)

    const beforeReport = priorForPart.length
      ? {
          overall_status: priorForPart[0].report_summary?.overall_status ??
            ['FAIL','WARNING','INCOMPLETE','UNKNOWN'].find(s=>previousStatuses.includes(s)) ??
            (previousStatuses.every(s=>s==='PASS')?'PASS':'UNKNOWN'),
          part_id:targetPartId,process_id:partSpec.process_id,
          checks: priorForPart.map(r => r.result)
        }
      : null
    const beforeAfter = beforeReport ? compareDfmReports(beforeReport, dfmReport) : null
    const riskSummary = buildDfmRiskSummary(dfmReport)

    return locked(runsRoot,project_id,head=>checkOrRecordIdempotency(head,'run_engineering_check',request_id,args,async()=>{
      assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
      if(!geometry_spec||args.scope==='all') await current(head)
      const saved=cached?[]:await savePartDfmEvidence(head.base,partSpec,dfmReport,fingerprint)

      // Evidence storage must never rewrite the design parameters or material bindings.
      let decisionId = null
      if (riskSummary.requires_human_confirmation) {
        const decisions = await loadDecisions(head)
        decisionId = `DEC_DFM_${targetPartId}_${request_id}`
        if (!decisions.pending.some(d => d.decision_id === decisionId)) {
          decisions.pending.push({
            decision_id: decisionId,
            kind: 'DFM_RISK_MITIGATION_APPROVAL',
            status: 'OPEN',
            part_id: targetPartId,
            process_id: partSpec.process_id,
            check_ids: riskSummary.risk_explanations.map(r=>r.check_id),
            created_at: nowIso()
          })
          await saveDecisions(head, decisions)
        }
      }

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
      const eng=await engineeringChecks(head,await current(head))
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
    const checks=runGenericEngineeringChecks(compiled,candidate.geometry_check?.assembly)
    candidate.engineering_checks=checks
    candidate.checks_stale=false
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
    const prep = await locked(runsRoot, project_id, async head => {
      assertExpectedRevision(head, args.expected_revision, args.expected_revision_sha256)
      const candidate = await loadCandidate(head, candidate_id)
      if (args.expected_draft_digest!=null||args.expected_draft_seq!=null) await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
      const rev = head.doc.revision
      const sha = head.doc.head ?? ''
      const commitRequestId = `commit-${candidate_id}-r${rev + 1}-${request_id}`
      return {
        rev, sha, commitRequestId, seq:candidate.draft_seq??0, digest: computeDraftDigest(candidate),
        editPayload: {
          request_id: commitRequestId, project_id,
          expected_revision: rev, expected_revision_sha256: sha,
          rebuild: revisionInputs(candidate)
        }
      }
    })
    const preview = await mutate(runsRoot, prep.editPayload, null, { preview: true, captureDelivery: captureDelivery(candidate_id) })
    if (!preview.ok) return { ok: false, tool: 'propose_revision', error: preview.error, blockers: preview.blockers }
    return locked(runsRoot, project_id, async head => {
      assertExpectedRevision(head, prep.rev, prep.sha)
      const candidate = await loadCandidate(head, candidate_id)
      await checkDraftVersion(head,candidate,prep.seq,prep.digest)
      const identity = { project_id, candidate_id, rev: prep.rev, sha: prep.sha, draft: prep.digest }
      return checkOrRecordIdempotency(head, 'propose_revision', request_id, identity, async () => {
        candidate.pending_proposal = {
          draft_seq:prep.seq,
          preview_sha256: preview.preview_sha256,
          draft_digest: computeDraftDigest(candidate),
          commit_request_id: prep.commitRequestId,
          expected_revision: prep.rev,
          expected_revision_sha256: prep.sha,
          changes: preview.changes,
          blockers: preview.blockers,
          proposed_at: nowIso()
        }
        candidate.status = 'PROPOSED_REVISION'
        candidate.updated_at = nowIso()
        await saveCandidate(head, candidate)
        const decisions = await loadDecisions(head)
        const decisionId = `DEC_COMMIT_${candidate_id}_${randomUUID()}`
        for (const d of decisions.pending) {
          if (d.kind === 'COMMIT_REVISION_APPROVAL' && d.candidate_id === candidate_id && d.status === 'OPEN')
            d.status = 'SUPERSEDED'
        }
        decisions.pending.push({
          decision_id: decisionId, kind: 'COMMIT_REVISION_APPROVAL', status: 'OPEN',
          question: `Approve committing "${candidate.label}" as formal DesignRevision R${prep.rev + 1}?`,
          candidate_id, preview_sha256: preview.preview_sha256, created_at: nowIso()
        })
        await saveDecisions(head, decisions)
        return { ok: true, tool: 'propose_revision', candidate_id, preview_sha256: preview.preview_sha256, decision_id: decisionId, changes: preview.changes, blockers: preview.blockers, head_revision: head.doc.revision }
      })
    })
  }

  async function commitRevision({project_id, candidate_id, request_id, preview_sha256, authorization,expected_draft_seq,expected_draft_digest}) {
    if (authorization?.approved !== true || authorization?.actor !== 'workspace_user') {
      throw new Error('HUMAN_APPROVAL_REQUIRED commit_revision')
    }
    const prep = await locked(runsRoot, project_id, async head => {
      const candidate = await loadCandidate(head, candidate_id)
      await checkDraftVersion(head,candidate,expected_draft_seq,expected_draft_digest)
      const prop = candidate.pending_proposal
      if (!prop || prop.preview_sha256 !== preview_sha256 || prop.draft_digest!==computeDraftDigest(candidate)) throw new Error('STALE_OR_MISSING_PROPOSAL')
      assertExpectedRevision(head,prop.expected_revision,prop.expected_revision_sha256)
      return {
        editPayload: {
          request_id: prop.commit_request_id,
          project_id,
          expected_revision: prop.expected_revision,
          expected_revision_sha256: prop.expected_revision_sha256,
          rebuild: revisionInputs(candidate)
        }
      }
    })
    const committed = await mutate(runsRoot, prep.editPayload, null, { previewHash: preview_sha256, captureDelivery: captureDelivery(candidate_id, authorization, preview_sha256) })
    if (!committed.ok) return { ok: false, tool: 'commit_revision', error: committed.error, blockers: committed.blockers }
    return locked(runsRoot, project_id, async newHead => {
      const history = await readHistory(newHead)
      const candidate = await loadCandidate(newHead, candidate_id)
      if (candidate.pending_proposal?.draft_digest!==computeDraftDigest(candidate) ||
          candidate.pending_proposal?.draft_seq!==(candidate.draft_seq??0)) throw Error('COMMITTED_DRAFT_CHANGED')
      candidate.status = 'COMMITTED'
      candidate.committed_revision = newHead.doc.revision
      candidate.committed_revision_sha256 = newHead.doc.head
      candidate.pending_proposal = null
      candidate.updated_at = nowIso()
      await saveCandidate(newHead, candidate)
      const decisions = await loadDecisions(newHead)
      for (const d of decisions.pending) {
        if (d.decision_id === authorization.decision_ref && d.preview_sha256 === preview_sha256) {
          d.status = 'ANSWERED'; d.answered_at = nowIso()
        }
      }
      decisions.records.push({
        record_id: `APR-${randomUUID().slice(0, 8)}`,
        kind: 'APPROVAL_RECORD',
        decision_ref: authorization.decision_ref,
        actor: authorization.actor,
        approved: true,
        revision: newHead.doc.revision,
        revision_sha256: newHead.doc.head,
        preview_sha256,
        recorded_at: nowIso()
      })
      await saveDecisions(newHead, decisions)
      await appendWorkLoopEntry(newHead, {
        stage: 'Execute',
        tool: 'commit_revision',
        request_id,
        candidate_id,
        new_revision: newHead.doc.revision,
        new_revision_sha256: newHead.doc.head,
        outcome: 'REVISION_COMMITTED'
      })
      return {
        ok: true,
        tool: 'commit_revision',
        candidate_id,
        revision: newHead.doc.revision,
        revision_sha256: newHead.doc.head,
        dimensions_mm: committed.observed?.dimensions_mm ?? null,
        invalidated: history[0]?.row?.changes?.invalidated ?? ['evidence', 'picks', 'drawings', 'approval'],
        production_release: 'NONE'
      }
    })
  }

  async function renderProductView(args) {
    const {project_id,candidate_id,view_preset='iso',part_id}=args
    if (!['iso','front','side','top'].includes(view_preset)) throw Error('INVALID_VIEW')
    return locked(runsRoot,project_id,async head=>{
      assertExpectedRevision(head,args.expected_revision,args.expected_revision_sha256)
      const id=candidate_id??(!head.doc.head?(await loadMeta(head)).active_candidate_id:null)
      let glb,cmf,bounds,bodyBounds
      if(id){
        const candidate=await loadCandidate(head,id)
        const compiled=compileDesign(candidate.parameters)
        assertAssemblySupported(compiled)
        const cad=await buildCadArtifacts(compiled.method,compiled.inputs)
        glb=cad.files['model.glb']
        cmf=compiled.cmf_by_part
        bounds=measuredBounds(cad.result.measurements,Object.keys(compiled.inputs.parts))
        bodyBounds=compiled.body_envelope_mm
      }else{
        const {item,data}=await pinned(head,{project_id,expected_revision:head.doc.revision,expected_revision_sha256:head.doc.head??''})
        glb=await bytesAt(item,'outputs/model.glb')
        const frozen=JSON.parse(await bytesAt(item,'design/delivery.json'))
        cmf=frozen.cmf
        bounds=data.dimensions_mm
        bodyBounds=frozen.declaration.body_envelope_mm
      }
      const all=meshes(glb)
      if(part_id!=null && !Object.hasOwn(all,part_id)) throw Error('PART_NOT_FOUND '+part_id)
      const tris=part_id?{[part_id]:all[part_id]}:all
      const png=await render(tris,cmf,view_preset)
      const renderDir=join(head.folder,'assets','renders')
      await mkdir(renderDir,{recursive:true})
      const image_sha256=sha256(png)
      const image_path=join(renderDir,image_sha256+'.png')
      await writeFile(image_path,png)
      const result={ok:true,tool:'render_view',source:id?'candidate:'+id:'revision:'+head.doc.head,
        candidate_id:id,part_id,view_preset,image_path,image_sha256,image_bytes:png.length,
        bounds_mm:bounds,body_envelope_mm:bodyBounds,part_count:Object.keys(tris).length}
      if(!id){
        result.visual_interface=visualState(head.doc,result,sha256(glb),cmf[part_id]?.material_id)
        await saveVisualState(head,result.visual_interface)
      }
      await appendWorkLoopEntry(head,{tool:'render_view',source:result.source,view_preset,part_id,image_sha256})
      return result
    })
  }

  async function openLivingWorkspace({ project_id = null } = {}) {
    if (!livingServer) {
      const started = await openWorkspace({ agentRuntime: api, runsRoot, commit:commitRevision })
      livingServer = started.server
      livingUrl = started.url
    }
    return {
      ok: true,
      tool: 'open_living_workspace',
      workspace_url: project_id ? livingUrl + '?project=' + encodeURIComponent(project_id) : livingUrl,
      project_id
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
      active_candidate: fullState.active_candidate
        ? {
            ...fullState.active_candidate,
            parameters: activeFullCand?.parameters ?? null,
            compiled_summary: activeFullCand?.compiled_summary ?? null,
            geometry_check: activeFullCand?.geometry_check
              ? {
                  status: activeFullCand.geometry_check.status,
                  step_solids: activeFullCand.geometry_check.step_solids,
                  bounds_mm: activeFullCand.geometry_check.bounds_mm,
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
      part_ids: Object.keys(fullState.cmf_by_part ?? {}),
      confirmed_requirements: fullState.confirmed_requirements,
      unknowns: (fullState.unknowns ?? []).map(u => ({
        field: u.field,
        blocking: Boolean(u.blocking),
        why_it_matters: u.why_it_matters ?? null
      })),
      known_issues: fullState.known_issues,
      verification_status: fullState.verification_status,
      dfm_summary: {
        total_records: dfmRecs.length,
        valid_count: dfmRecs.filter(r => r.validity === 'VALID').length,
        stale_count: dfmRecs.filter(r => r.validity === 'STALE').length,
        statuses: dfmRecs.map(r => ({
          part_id: r.part_id,
          check_id: r.check_id,
          process_id: r.process_id,
          status: r.status,
          validity: r.validity
        }))
      },
      pending_decisions: (fullState.pending_decisions ?? [])
        .filter(d => d.status === 'OPEN')
        .map(d => ({ decision_id: d.decision_id, kind: d.kind, status: d.status })),
      recent_operations: (fullState.recent_operations ?? []).slice(-5)
    }
  }

  async function callTool(name, args = {}) {
    if (Object.hasOwn(args, 'user_confirmed') || Object.hasOwn(args, 'approve_commit')) throw new Error('HUMAN_APPROVAL_REQUIRED')
    if (args.project_id && args.project_id!=='recent' &&
        (args.expected_revision!=null || args.expected_revision_sha256!=null)) {
      assertExpectedRevision(await readHead(runsRoot,args.project_id),args.expected_revision,args.expected_revision_sha256)
    }
    switch (name) {
      case 'start_product': return startProduct(args)
      case 'ingest_multimodal_intent': return ingestMultimodal(args)
      case 'get_product_state': {
        if(args.project_id==='recent') return {ok:true,projects:await recent(runsRoot)}
        const {state:full,candidate,compiled} = await readProductState(args.project_id)
        if (args.detail_level === 'local_compact') {
          return {ok:true,tool:'get_product_state',state:buildCompactLocalSummary(full,candidate,args,compiled)}
        }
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
            primitives: ['box', 'rounded_box', 'cylinder', 'polygon', 'bezier'],
            orientations: ['Z', 'Y_NEG', 'Y_POS', 'X_POS', 'X_NEG', 'TILT_XZ:<deg>', 'TILT_YZ:<deg>'],
            max_parts: 128,
            supports_feature_mapping: true,
            supports_part_patches: true,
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
      case 'inspect_part': {
        if (!args.candidate_id) {
          const state = await enrichState(args.project_id)
          if (!state.current_revision?.revision && state.active_candidate?.candidate_id)
            args = { ...args, candidate_id: state.active_candidate.candidate_id }
        }
        if (args.candidate_id) {
          const cand = await locked(runsRoot, args.project_id, h => loadCandidate(h, args.candidate_id))
            const graph = compileDesign(cand.parameters)
            const part = graph.parts_manifest.find(p => p.id === args.part_id)
            if (!part) throw new Error('PART_NOT_FOUND ' + args.part_id)
            return { ok: true, tool: 'inspect_part', source: 'active_candidate', candidate_id: cand.candidate_id,
              draft_digest: computeDraftDigest(cand), part, cmf: graph.cmf_by_part[part.id] }
          }
        return helpers.inspect_part(args)
      }
      case 'render_view': return renderProductView(args)
      case 'run_geometry_check': return locked(runsRoot, args.project_id, async head =>
        verifyStep(head, await loadCandidate(head, args.candidate_id)))
      case 'run_engineering_check': return runEngineeringCheck(args)
      case 'propose_revision': return proposeRevision(args)
      case 'commit_revision': throw Error('HUMAN_APPROVAL_REQUIRED')
      case 'export_pdf_package': {
        if (!args.allow_previous_valid_revision) {
          const st = await enrichState(args.project_id)
          if (st.active_candidate?.candidate_id) {
            const fullCand = await locked(runsRoot, args.project_id, h => loadCandidate(h, st.active_candidate.candidate_id)).catch(() => null)
            if (fullCand?.last_local_failure?.blocking) {
              return {
                ok: false,
                tool: 'export_pdf_package',
                error: 'INCOMPLETE_DRAFT_BLOCKS_FORMAL_EXPORT',
                last_local_failure: fullCand.last_local_failure,
                last_valid_revision: st.current_revision?.revision ?? 0,
                hint: 'Resolve the blocking local failure or explicitly pass allow_previous_valid_revision=true to export the previous valid committed revision.'
              }
            }
          }
        }
        return exportPdfProductPackage({ ...args, runsRoot, agentRuntime: api })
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
