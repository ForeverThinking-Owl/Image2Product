import { recordStep, verifyStep } from './geometry-evidence.mjs'
import { captureDelivery } from './state.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readHead, readHistory } from '../../skills/image2product/scripts/native/store.mjs'
import { locked, mutate, detail, pinned, bytesAt } from '../../skills/image2product/scripts/native/journal.mjs'
import { observe, meshes } from '../../skills/image2product/scripts/native/observe.mjs'
import { artifacts as buildCadArtifacts } from '../../skills/image2product/scripts/native/cad.mjs'
import { evaluateProfiles } from '../../skills/image2product/scripts/native/profile-assembly.mjs'
import { compute, implemented } from '../../skills/image2product/scripts/native/dispatch.mjs'
import { createProductAgentTools, AUTONOMY_POLICY, checkDraftVersion } from './tools.mjs'
import {
  compileProductGraph,
  evaluateCompletionState,
  extractPartManufacturingSpecs,
  listAllMaterials,
  listProductFamilies,
  PRODUCT_FAMILIES,
  resolveAnyMaterial,
  runGenericEngineeringChecks
} from './construction-graph.mjs'
import {
  createPartManufacturingSpec,
  discoverApplicableDfmChecks,
  listMaterialProcessability,
  listProcessProfiles,
  listProductDomainProfiles
} from './manufacturing-profiles.mjs'
import {
  buildAndInspectManufacturingSolid,
  inspectStepForManufacturing,
  probeOcctManufacturingApi
} from './occt-manufacturing.mjs'
import { evaluatePartDfm } from './dfm-engine.mjs'
import {
  buildDfmRiskSummaryAndProposals,
  compareDfmReports,
  evaluateSelectiveEvidenceValidity,
  loadAllDfmEvidence,
  savePartDfmEvidence
} from './dfm-evidence.mjs'
import {
  ingestMultimodalCreativeInput
} from './multimodal.mjs'
import {
  appendWorkLoopEntry,
  checkOrRecordIdempotency,
  deriveLivingProductState,
  listCandidates,
  loadCandidate,
  loadDecisions,
  loadIntent,
  loadMeta,
  saveCandidate,
  saveDecisions,
  saveIntent,
  saveMeta,
  saveVisualState
} from './state.mjs'
import { nowIso } from './intent.mjs'
import { buildVisualInterfaceState } from './visual-interface.mjs'
import { startLivingWorkspaceServer } from './living-workspace.mjs'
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
} from './part-cache.mjs'

const sha256 = buf => createHash('sha256').update(buf).digest('hex')

export function createProductAgentRuntime({ coreRuntime, runsRoot } = {}) {
  if (!coreRuntime || !runsRoot) throw new Error('CORE_RUNTIME_AND_RUNS_ROOT_REQUIRED')

  const phase1Tools = createProductAgentTools({ runtime: coreRuntime, runsRoot })

  let livingServer = null
  let livingUrl = null

  async function enrichState(projectId) {
    const base = await deriveLivingProductState(runsRoot, projectId)
    const completion = evaluateCompletionState(base)
    const activeCand = base.active_candidate
    let features = {}, projectionError = null
    let cmfByPart = {}
    let productType = activeCand?.construction_family ?? base.user_intent?.fields?.product_type?.value ?? null
    let partManufacturing = { domain_id: null, parts: {} }
    try {
      const fullCand = await locked(runsRoot, projectId, async head =>
        activeCand ? loadCandidate(head, activeCand.candidate_id) : null
      )
      if (fullCand && PRODUCT_FAMILIES[fullCand.construction_family]) {
        productType = fullCand.construction_family
        const compiled = compileProductGraph(fullCand.construction_family, fullCand.parameters)
        features = extractAllFeaturesByPart(fullCand, compiled)
        cmfByPart = compiled.cmf_by_part ?? {}
        const matOv = fullCand.material_assignments
        if (matOv?.color_hex && fullCand.construction_family === 'stepped_6_bay_bookcase') {
          for (const k of Object.keys(cmfByPart)) {
            cmfByPart[k] = { ...cmfByPart[k], color_hex: matOv.color_hex, finish: matOv.finish ?? cmfByPart[k].finish }
          }
        }
        partManufacturing = extractPartManufacturingSpecs(compiled, {
          product_id: projectId,
          revision_id: fullCand.status==='COMMITTED' ? fullCand.committed_revision_sha256 : `cand:${fullCand.candidate_id}`,
          geometry_ref: fullCand.geometry_check?.step_sha256 ?? null,
          part_overrides: fullCand.part_manufacturing_overrides ?? {}
        })
        if (fullCand.status==='COMMITTED' && fullCand.committed_revision_sha256===base.current_revision?.revision_sha256) {
          const head=await readHead(runsRoot,projectId)
          const {item}=await pinned(head,{project_id:projectId,expected_revision:fullCand.committed_revision,
            expected_revision_sha256:fullCand.committed_revision_sha256})
          const report=JSON.parse(await bytesAt(item,'outputs/geometry.json'))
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
    const dfmValidity = evaluateSelectiveEvidenceValidity(evidence.filter(r=>!r.revision_id?.startsWith('study:')), partManufacturing.parts)
    return {
      ...base,
      features_by_part: features,
      projection_error: projectionError,
      product_type: productType,
      product_domain_id: partManufacturing.domain_id,
      part_manufacturing_specs: partManufacturing.parts,
      dfm_evidence_validity: dfmValidity,
      independent_study_records: studies,
      completion_state: completion,
      cmf_by_part: cmfByPart,
      default_construction_family: 'custom_product'
    }
  }

  async function startProduct({ brief, product_type = null, source_type = 'project', request_id = `start-${randomUUID().slice(0, 8)}` }) {
    const resolvedType = product_type
    if (resolvedType && !Object.hasOwn(PRODUCT_FAMILIES, resolvedType)) throw new Error('UNSUPPORTED_PRODUCT_TYPE')
    const started = await coreRuntime.call('i2p_project_start', { brief, source_type, request_id })
    if (!started.ok) return started
    return { ok: true, tool: 'start_product', project_id: started.project_id, assets_dir: started.assets, product_type: resolvedType }
  }

  async function ingestMultimodal({project_id, natural_language, images, visual_observations, sketch_notes, requirements}) {
    return locked(runsRoot, project_id, async head => {
      const result = await ingestMultimodalCreativeInput({
        projectAssetsDir: join(head.folder, 'assets'), existing_intent: await loadIntent(head),
        natural_language, images, visual_observations, sketch_notes, requirements
      })
      await saveIntent(head, result.intent)
      await appendWorkLoopEntry(head, { tool: 'ingest_multimodal_intent', vision_status: result.vision_status })
      return { ok: true, tool: 'ingest_multimodal_intent', needs_clarification: result.vision_status === 'HOST_OBSERVATIONS_REQUIRED', ...result }
    })
  }

  async function createMultiIndustryCandidate(args) {
    const family = args.construction_family ?? 'custom_product'
    if (family === 'stepped_6_bay_bookcase') {
      return phase1Tools.tools.create_candidate({ ...args, construction_family: family })
    }
    if (!Object.hasOwn(PRODUCT_FAMILIES, family)) throw new Error(`UNSUPPORTED_CONSTRUCTION_FAMILY ${family}`)
    const { project_id, request_id, candidate_id = null, label, summary = '', tradeoffs = [], parameters = {}, activate = true } = args
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'create_candidate', request_id, { project_id, candidate_id, label, family, parameters, activate }, async () => {
        const id = candidate_id ?? `cand-${randomUUID().slice(0, 8)}`
        if ((await listCandidates(head)).some(c => c.candidate_id === id)) throw new Error('CANDIDATE_ALREADY_EXISTS')
        const compiled = compileProductGraph(family, parameters)
        const pinned_parameters = {}
        const intent = await loadIntent(head)
        for(const name of ['width','depth','height']){
          const constraint=intent?.fields?.['max_'+name+'_mm']
          if(['USER_STATED','USER_CONFIRMED'].includes(constraint?.status))
            pinned_parameters['overall_'+name+'_mm']={locked:true,max:Number(constraint.value),source:'intent'}
        }
        const invalid=validatePins({pinned_parameters},compiled)
        if(invalid) throw Error(invalid.error+' '+invalid.key)
        const mat = resolveAnyMaterial(compiled.default_material_id)
        const ts = nowIso()
        const candidate = {
          candidate_id: id,
          label: label.trim(),
          summary,
          tradeoffs,
          construction_family: family,
          pinned_parameters,
          industry: compiled.industry,
          status: 'EXPLORING',
          base_revision: head.doc.revision,
          base_revision_sha256: head.doc.head,
          parameters: compiled.parameters,
          material_assignments: {
            default_material_id: mat.id,
            name: mat.name,
            density_kg_m3: mat.density_kg_m3,
            finish: mat.finish,
            color_hex: mat.color_hex,
            roughness: mat.roughness,
            metalness: mat.metalness,
            source: mat.source
          },
          compiled_summary: compiled.summary,
          checks_stale: true,
          geometry_check: null,
          engineering_checks: [],
          pending_proposal: null,
          created_at: ts,
          updated_at: ts
        }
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
          construction_family: family,
          outcome: 'CANDIDATE_CREATED'
        })
        return { ok: true, tool: 'create_candidate', candidate, head_revision: head.doc.revision }
      })
    })
  }

  async function constructMultiIndustryGeometry(args) {
    const { project_id, candidate_id, request_id } = args
    const cand = await locked(runsRoot, project_id, h => loadCandidate(h, candidate_id))
    if (cand.construction_family === 'stepped_6_bay_bookcase') {
      return phase1Tools.tools.construct_geometry(args)
    }
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'construct_geometry', request_id, { project_id, candidate_id }, async () => {
        const candidate = await loadCandidate(head, candidate_id)
        const compiled = compileProductGraph(candidate.construction_family, candidate.parameters)
        assertAssemblySupported(compiled)
        const cad = await buildCadArtifacts('profile.design', compiled.inputs, null, false)
        const stepSha = sha256(cad.files['assembly.step'])
        const glbSha = sha256(cad.files['model.glb'])
        const parsedMeshes = meshes(cad.files['model.glb'])
        const triangleCount = Object.values(parsedMeshes).reduce((acc, arr) => acc + arr.length / 9, 0)
        const geomSummary = {
          status: cad.result.report.collisions.length || cad.result.failed_connections?.length ? 'FAIL' : 'PASS',
          method: 'profile.design',
          engine: cad.result.report.engine,
          step_solids: cad.result.report.step_solids,
          expected_parts: Object.keys(compiled.inputs.parts).length,
          step_sha256: stepSha,
          glb_sha256: glbSha,
          triangle_count: triangleCount,
          bounds_mm: measuredBounds(cad.result.measurements, Object.keys(compiled.inputs.parts)),
          declared_bounds_mm: compiled.envelope_mm,
          bounds_source: 'occt_mesh',
          design_sha256: cad.result.design_sha256 ?? null,
          blockers: [],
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
          construction_family: candidate.construction_family,
          step_solids: geomSummary.step_solids,
          step_sha256: stepSha,
          glb_sha256: glbSha,
          outcome: geomSummary.status
        })
        return { ok: true, tool: 'construct_geometry', candidate_id, geometry: geomSummary, head_revision: head.doc.revision }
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
                feasible_alternatives: applied.feasible_alternatives ?? null,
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
          nextCand.last_local_failure = null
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
            const compiled = compileProductGraph(nextCand.construction_family, nextCand.parameters)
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

  async function updateMultiIndustryParameter(args) {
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
    const cand = await locked(runsRoot, project_id, h => loadCandidate(h, candidate_id))
    if (cand.construction_family === 'stepped_6_bay_bookcase') {
      return phase1Tools.tools.update_parameter(args)
    }
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'update_parameter', request_id, { project_id, candidate_id, changes, expected_draft_seq, expected_draft_digest }, async () => {
        const candidate = await loadCandidate(head, candidate_id)
        await checkDraftVersion(head, candidate, expected_draft_seq, expected_draft_digest)
        const before = structuredClone(candidate.parameters)
        const nextParams = { ...before, ...changes }
        const compiled = compileProductGraph(candidate.construction_family, nextParams)
        const violation = validatePins(candidate, compiled)
        if (violation) throw Error(violation.error + ' ' + violation.key)
        candidate.parameters = compiled.parameters
        if (candidate.construction_family==='custom_product') {
          const ids=new Set(compiled.parts_manifest.map(p=>p.id))
          for(const id of Object.keys(candidate.part_manufacturing_overrides ?? {}))
            if(id!=='__DEFAULT__' && !ids.has(id))delete candidate.part_manufacturing_overrides[id]
        }
        candidate.compiled_summary = compiled.summary
        candidate.geometry_check = null
        candidate.engineering_checks = []
        candidate.checks_stale = true
        candidate.pending_proposal = null
        candidate.status = 'EXPLORING'
        candidate.draft_seq = Number(candidate.draft_seq ?? 0) + 1
        candidate.draft_digest = computeDraftDigest(candidate)
        candidate.updated_at = nowIso()
        await saveCandidate(head, candidate)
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

  async function assignMultiIndustryMaterial(args) {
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
    const cand = await locked(runsRoot, project_id, h => loadCandidate(h, candidate_id))
    // Support part-level orthogonal (material_id, process_id, temper, surface_treatment, CMF, manufacturing_constraints) binding on any product
    if (part_id || process_id || manufacturing_constraints || temper || surface_treatment || coating_thickness_um != null) {
      return locked(runsRoot, project_id, async head => {
        return checkOrRecordIdempotency(
          head,
          'assign_material',
          request_id,
          { project_id, candidate_id, material_id, finish, cmf_color_hex, part_id, process_id, temper, surface_treatment, coating_thickness_um, manufacturing_constraints },
          async () => {
            const candidate = await loadCandidate(head, candidate_id)
            candidate.part_manufacturing_overrides = candidate.part_manufacturing_overrides ?? {}
            await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
            if (part_id && !Object.hasOwn(extractPartManufacturingSpecs(compileProductGraph(candidate.construction_family,candidate.parameters)).parts,part_id))
              throw Error('PART_NOT_FOUND ' + part_id)
            const targetPart = part_id ?? '__DEFAULT__'
            const prior = candidate.part_manufacturing_overrides[targetPart] ?? {}
            const nextOverride = {
              ...prior,
              ...(material_id ? { material_id } : {}),
              ...(process_id ? { process_id } : {}),
              ...(temper ? { temper } : {}),
              ...(surface_treatment ? { surface_treatment } : {}),
              ...(coating_thickness_um != null ? { coating_thickness_um: Number(coating_thickness_um) } : {}),
              ...(finish ? { finish } : {}),
              ...(cmf_color_hex ? { color_hex: cmf_color_hex } : {}),
              ...(manufacturing_constraints
                ? { manufacturing_constraints: { ...(prior.manufacturing_constraints ?? {}), ...manufacturing_constraints } }
                : {})
            }
            const physicalChanged = Boolean(
              (material_id && material_id !== prior.material_id) ||
              (process_id && process_id !== prior.process_id) ||
              (temper && temper !== prior.temper) ||
              (surface_treatment && surface_treatment !== prior.surface_treatment) ||
              (coating_thickness_um != null && Number(coating_thickness_um) !== prior.coating_thickness_um) ||
              manufacturing_constraints
            )
            const appearanceOnly = !physicalChanged && Boolean(cmf_color_hex || finish)
            candidate.part_manufacturing_overrides[targetPart] = nextOverride
            // Sync CMF color/finish into custom_product part_patches so Workspace, MCP, and PDF stay identical
            if (candidate.construction_family === 'custom_product' && targetPart !== '__DEFAULT__' && (cmf_color_hex || finish || material_id)) {
              candidate.parameters.part_patches = candidate.parameters.part_patches ?? {}
              const priorPatch = candidate.parameters.part_patches[targetPart] ?? {}
              candidate.parameters.part_patches[targetPart] = {
                ...priorPatch,
                ...(material_id ? { material_id } : {}),
                ...((cmf_color_hex || finish)
                  ? {
                      cmf: {
                        ...(priorPatch.cmf ?? {}),
                        ...(finish ? { finish } : {}),
                        ...(cmf_color_hex ? { color_hex: cmf_color_hex } : {})
                      }
                    }
                  : {})
              }
            }
            if (physicalChanged) {
              candidate.geometry_check = null
              candidate.engineering_checks = []
              candidate.checks_stale = true
            }
            candidate.pending_proposal = null
            candidate.draft_seq = Number(candidate.draft_seq ?? 0) + 1
            candidate.draft_digest = computeDraftDigest(candidate)
            candidate.updated_at = nowIso()
            await saveCandidate(head, candidate)
            return {
              ok: true,
              tool: 'assign_material',
              candidate_id,
              part_id: targetPart,
              appearance_only: appearanceOnly,
              rebuild_required: false,
              checks_stale: candidate.checks_stale,
              part_override: candidate.part_manufacturing_overrides[targetPart]
            }
          }
        )
      })
    }
    if (cand.construction_family === 'stepped_6_bay_bookcase') {
      const baseRes = await phase1Tools.tools.assign_material(args)
      if (finish || cmf_color_hex) {
        await locked(runsRoot, project_id, async head => {
          const c = await loadCandidate(head, candidate_id)
          c.material_assignments = {
            ...(c.material_assignments ?? {}),
            ...(finish ? { finish } : {}),
            ...(cmf_color_hex ? { color_hex: cmf_color_hex } : {})
          }
          await saveCandidate(head, c)
        })
      }
      return baseRes
    }
    const targetMatId = material_id ?? cand.parameters?.material_id ?? 'UNSPECIFIED'
    const mat = resolveAnyMaterial(targetMatId)
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'assign_material', request_id, { project_id, candidate_id, material_id: targetMatId, finish, cmf_color_hex, part_scope: args.part_scope ?? null }, async () => {
        const candidate = await loadCandidate(head, candidate_id)
        await checkDraftVersion(head,candidate,args.expected_draft_seq,args.expected_draft_digest)
        const prevMatId = candidate.parameters?.material_id ?? null
        const prevMat = prevMatId ? (() => { try { return resolveAnyMaterial(prevMatId) } catch { return null } })() : null
        const sameBaseAlloy = prevMat && mat.base_alloy && prevMat.base_alloy === mat.base_alloy
        const sameTemper = prevMat && (prevMat.temper ?? 'UNKNOWN') === (mat.temper ?? 'UNKNOWN')
        const sameCoating = prevMat && Number(prevMat.coating_thickness_um ?? 0) === Number(mat.coating_thickness_um ?? 0)
        const appearanceOnly = Boolean(
          (prevMatId === mat.id) || (sameBaseAlloy && sameTemper && sameCoating)
        )

        candidate.parameters.material_id = mat.id
        if (candidate.construction_family === 'custom_product') {
          candidate.parameters.override_housing_material = true
          candidate.parameters.housing_cmf_override = {
            ...(candidate.parameters.housing_cmf_override ?? {}),
            finish: finish ?? mat.finish,
            color_hex: cmf_color_hex ?? mat.color_hex,
            ...(mat.roughness != null ? { roughness: mat.roughness } : {}),
            ...(mat.metalness != null ? { metalness: mat.metalness } : {})
          }
        }
        const compiled = compileProductGraph(candidate.construction_family, candidate.parameters)
        candidate.material_assignments = {
          default_material_id: mat.id,
          name: mat.name,
          base_alloy: mat.base_alloy ?? null,
          temper: mat.temper ?? 'UNKNOWN',
          surface_treatment: mat.surface_treatment ?? null,
          coating_thickness_um: mat.coating_thickness_um ?? 0,
          density_kg_m3: mat.density_kg_m3,
          finish: finish ?? mat.finish,
          color_hex: cmf_color_hex ?? mat.color_hex,
          roughness: mat.roughness,
          metalness: mat.metalness,
          source: mat.source
        }
        candidate.compiled_summary = compiled.summary
        if (!appearanceOnly) {
            candidate.geometry_check = null
          candidate.engineering_checks = []
          candidate.checks_stale = true
        }
        candidate.pending_proposal = null
        candidate.status = 'EXPLORING'
        candidate.draft_seq = Number(candidate.draft_seq ?? 0) + 1
        candidate.draft_digest = computeDraftDigest(candidate)
        candidate.updated_at = nowIso()
        await saveCandidate(head, candidate)
        return {
          ok: true,
          tool: 'assign_material',
          candidate_id,
          appearance_only: appearanceOnly,
          rebuild_required: false,
          material_assignments: candidate.material_assignments,
          checks_stale: candidate.checks_stale
        }
      })
    })
  }

  async function runManufacturingDfmCheck({
    project_id,
    candidate_id = null,
    request_id = `dfm-${randomUUID().slice(0, 8)}`,
    part_id = null,
    process_id = null,
    material_id = null,
    pull_direction = null,
    manufacturing_constraints = {},
    geometry_spec = null,
    only_stale = false
  }) {
    const state = await enrichState(project_id)
    const targetCandidateId = candidate_id ?? state.active_candidate?.candidate_id ?? null
    if (!geometry_spec && part_id && state.current_revision?.revision_sha256 &&
        !state.product_structure?.committed?.part_ids?.includes(part_id)) throw new Error('PART_NOT_FOUND ' + part_id)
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
    if (!geometry_spec && state.current_revision?.revision && (state.active_candidate?.status!=='COMMITTED' ||
        state.active_candidate.committed_revision_sha256!==state.current_revision.revision_sha256))
      throw Error('DFM_REQUIRES_MATCHING_COMMITTED_GEOMETRY')
    let geometryRef = basePartSpec.geometry_ref

    // Run real OCCT inspection (either from explicit manufacturing geometry_spec or committed revision STEP)
    const resolvedProcessId = process_id ?? basePartSpec.process_id
    if (geometry_spec) {
      const sectionPlanes = resolvedProcessId === 'aluminum_extrusion' && mergedConstraints.extrusion_axis
        ? buildExtrusionSectionPlanes(geometry_spec, mergedConstraints.extrusion_axis)
        : []
      inspection = await buildAndInspectManufacturingSolid(geometry_spec, { sectionPlanes })
      geometryRef = inspection.geometry_sha256
    } else if (resolvedProcessId && resolvedProcessId !== 'woodworking_panel' && resolvedProcessId !== 'die_casting' && state.current_revision?.revision_sha256) {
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
      revision_id: geometry_spec ? 'study:' + geometryRef : state.current_revision?.revision_sha256 ?? (targetCandidateId ? `cand:${targetCandidateId}` : 'uncommitted'),
      material_id: material_id !== undefined && material_id !== null ? material_id : basePartSpec.material_id,
      process_id: resolvedProcessId,
      geometry_ref: geometryRef,
      manufacturing_constraints: mergedConstraints
    })

    const discovery = discoverApplicableDfmChecks(partSpec)
    const priorRecords = await locked(runsRoot, project_id, h => loadAllDfmEvidence(h.base))
    const priorForPart = priorRecords.filter(r=>Boolean(r.revision_id?.startsWith('study:'))===Boolean(geometry_spec)).filter(r => r.part_id === targetPartId)
    const priorValidity = evaluateSelectiveEvidenceValidity(priorForPart, { [targetPartId]: partSpec })

    // Gather existing woodworking checks if delegating woodworking_panel
    let existingChecks = []
    if (partSpec.process_id === 'woodworking_panel' && targetCandidateId) {
      const cand = await locked(runsRoot, project_id, h => loadCandidate(h, targetCandidateId))
      existingChecks = cand.engineering_checks ?? []
    }

    const dfmReport = evaluatePartDfm({ partSpec, inspection, existingChecks })

    // If only_stale is requested and valid prior checks exist, record which checks were skipped vs re-executed
    const reexecutedCheckIds = only_stale
      ? dfmReport.checks
          .filter(c => {
            const prev = priorValidity.records.find(r => r.check_id === c.check_id)
            return !prev || prev.validity === 'STALE'
          })
          .map(c => c.check_id)
      : dfmReport.checks.map(c => c.check_id)

    const beforeReport = priorForPart.length
      ? {
          part_id: targetPartId,
          process_id: priorForPart[0].process_id,
          overall_status: priorForPart.some(r => r.result.status === 'FAIL')
            ? 'FAIL'
            : priorForPart.some(r => r.result.status === 'WARNING')
              ? 'WARNING'
              : 'PASS',
          checks: priorForPart.map(r => r.result)
        }
      : null
    const beforeAfter = beforeReport ? compareDfmReports(beforeReport, dfmReport) : null
    const riskSummary = buildDfmRiskSummaryAndProposals(dfmReport)

    const savedRecords = await locked(runsRoot, project_id, async head => {
      // Save only reexecuted checks when only_stale=true, or all checks otherwise
      const reportToSave = only_stale
        ? { ...dfmReport, checks: dfmReport.checks.filter(c => reexecutedCheckIds.includes(c.check_id)) }
        : dfmReport
      const saved = await savePartDfmEvidence(head.base, partSpec, reportToSave)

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
            question: `DFM check found ${riskSummary.blocker_count} blocking manufacturing risk(s) on ${targetPartId}. Confirm product geometry change or tooling/process trade-off.`,
            proposals: riskSummary.modification_proposals,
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
      return { saved, decisionId }
    })

    return {
      ok: true,
      tool: 'run_engineering_check',
      scope: 'dfm',
      part_spec: partSpec,
      discovery,
      dfm_report: dfmReport,
      risk_summary_and_proposals: riskSummary,
      before_after_comparison: beforeAfter,
      selective_invalidation: {
        prior_valid_checks: priorValidity.valid_check_ids,
        prior_stale_checks: priorValidity.stale_check_ids,
        reexecuted_check_ids: reexecutedCheckIds
      },
      decision_id: savedRecords.decisionId,
      saved_evidence_count: savedRecords.saved.length
    }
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

  async function runMultiIndustryEngineeringCheck(args) {
    const { project_id, candidate_id, request_id, scope = 'engineering' } = args
    if (scope === 'dfm') {
      return runManufacturingDfmCheck(args)
    }
    const cand = await locked(runsRoot, project_id, async h =>
      candidate_id ? loadCandidate(h, candidate_id) : (await listCandidates(h)).at(-1)
    )
    if (!cand) throw new Error('NO_CANDIDATE_FOR_ENGINEERING_CHECK')
    let engRes
    if (cand.construction_family === 'stepped_6_bay_bookcase') {
      engRes = await phase1Tools.tools.run_engineering_check(args)
    } else {
      engRes = await locked(runsRoot, project_id, async head => {
        return checkOrRecordIdempotency(head, 'run_engineering_check', request_id, { project_id, candidate_id: cand.candidate_id }, async () => {
          const candidate = await loadCandidate(head, cand.candidate_id)
          const compiled = compileProductGraph(candidate.construction_family, candidate.parameters)
          const checks = runGenericEngineeringChecks(compiled)
          candidate.engineering_checks = checks
          candidate.updated_at = nowIso()
          await saveCandidate(head, candidate)
          const overall = checks.some(c => c.status === 'FAIL') ? 'FAIL' : checks.some(c => c.status === 'INCOMPLETE') ? 'INCOMPLETE' : 'PASS'
          await appendWorkLoopEntry(head, {
            stage: 'Evaluate',
            tool: 'run_engineering_check',
            request_id,
            candidate_id: candidate.candidate_id,
            overall_status: overall,
            outcome: overall
          })
          return { ok: true, tool: 'run_engineering_check', candidate_id: candidate.candidate_id, overall_status: overall, checks, recorded_evidence_slots: [] }
        })
      })
    }
    if (scope === 'all') {
      const dfm = await runManufacturingDfmCheck({ ...args, request_id: `${request_id}-dfm` })
      return { ...engRes, dfm }
    }
    return engRes
  }

  async function proposeMultiIndustryRevision(args) {
    const { project_id, candidate_id, request_id } = args
    const cand = await locked(runsRoot, project_id, h => loadCandidate(h, candidate_id))
    if (cand.construction_family === 'stepped_6_bay_bookcase') {
      return phase1Tools.tools.propose_revision(args)
    }
    const prep = await locked(runsRoot, project_id, async head => {
      const candidate = await loadCandidate(head, candidate_id)
      const compiled = compileProductGraph(candidate.construction_family, candidate.parameters)
      assertAssemblySupported(compiled)
      const commitRequestId = `commit-${candidate.candidate_id}-r${head.doc.revision + 1}-${request_id}`
      return {
        rev: head.doc.revision,
        sha: head.doc.head ?? '',
        commitRequestId,
        editPayload: {
          request_id: commitRequestId,
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head ?? '',
          rebuild: { method: compiled.method, inputs: compiled.inputs }
        }
      }
    })
    const preview = await mutate(runsRoot, prep.editPayload, null, { preview: true, captureDelivery: captureDelivery(candidate_id) })
    if (!preview.ok) return { ok: false, tool: 'propose_revision', error: preview.error, blockers: preview.blockers }
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'propose_revision', request_id, { project_id, candidate_id, rev: prep.rev }, async () => {
        const candidate = await loadCandidate(head, candidate_id)
        candidate.pending_proposal = {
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
        const decisionId = `DEC_COMMIT_${candidate.candidate_id}_${randomUUID()}`
        for (const d of decisions.pending) {
              if (d.kind === 'COMMIT_REVISION_APPROVAL' && d.candidate_id === candidate.candidate_id && d.status === 'OPEN') d.status = 'SUPERSEDED'
            }
            if (!decisions.pending.some(d => d.decision_id === decisionId && d.status === 'OPEN')) {
          decisions.pending.push({
            decision_id: decisionId,
            kind: 'COMMIT_REVISION_APPROVAL',
            status: 'OPEN',
            question: `Approve committing "${candidate.label}" as formal DesignRevision R${head.doc.revision + 1}?`,
            candidate_id,
            preview_sha256: preview.preview_sha256,
            created_at: nowIso()
          })
          await saveDecisions(head, decisions)
        }
        return { ok: true, tool: 'propose_revision', candidate_id, preview_sha256: preview.preview_sha256, decision_id: decisionId, changes: preview.changes, blockers: preview.blockers, head_revision: head.doc.revision }
      })
    })
  }

  async function commitMultiIndustryRevision(args) {
    const { project_id, candidate_id, request_id, preview_sha256, authorization } = args
    const cand = await locked(runsRoot, project_id, h => loadCandidate(h, candidate_id))
    if (cand.construction_family === 'stepped_6_bay_bookcase') {
      return phase1Tools.tools.commit_revision(args)
    }
    if (authorization?.approved !== true || authorization?.actor !== 'workspace_user') {
      throw new Error('HUMAN_APPROVAL_REQUIRED commit_revision')
    }
    const prep = await locked(runsRoot, project_id, async head => {
      const candidate = await loadCandidate(head, candidate_id)
      const prop = candidate.pending_proposal
      if (!prop || prop.preview_sha256 !== preview_sha256 || prop.draft_digest!==computeDraftDigest(candidate)) throw new Error('STALE_OR_MISSING_PROPOSAL')
      const compiled = compileProductGraph(candidate.construction_family, candidate.parameters)
      return {
        editPayload: {
          request_id: prop.commit_request_id,
          project_id,
          expected_revision: prop.expected_revision,
          expected_revision_sha256: prop.expected_revision_sha256,
          rebuild: { method: compiled.method, inputs: compiled.inputs }
        }
      }
    })
    const committed = await mutate(runsRoot, prep.editPayload, null, { previewHash: preview_sha256, captureDelivery: captureDelivery(candidate_id, authorization, preview_sha256) })
    if (!committed.ok) return { ok: false, tool: 'commit_revision', error: committed.error, blockers: committed.blockers }
    return locked(runsRoot, project_id, async newHead => {
      const history = await readHistory(newHead)
      const candidate = await loadCandidate(newHead, candidate_id)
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

  async function renderProductView(args = {}) {
    const { project_id, candidate_id = null, view_preset = 'iso', part_id = null } = args
    if (!['iso','front','side','top'].includes(view_preset)) throw Error('INVALID_VIEW')
    const head = await readHead(runsRoot, project_id)
    const state = await enrichState(project_id)
    const targetCandId = candidate_id ?? (head.doc.revision === 0 ? state.active_candidate?.candidate_id : null)

    if (targetCandId) {
      const cand = await locked(runsRoot, project_id, h => loadCandidate(h, targetCandId))
      const compiled = compileProductGraph(cand.construction_family, cand.parameters)
      assertAssemblySupported(compiled)
      const cad = await buildCadArtifacts(compiled.method, compiled.inputs, compiled.fabrication ?? null, false)
      const tris = meshes(cad.files['model.glb'])
      const { renderMeshProjectionPng } = await import('./render.mjs')
      const png = renderMeshProjectionPng(tris, compiled.cmf_by_part ?? {}, view_preset, 640)
      const renderDir = join(head.folder, 'assets', 'renders')
      await mkdir(renderDir, { recursive: true })
      const imgPath = join(renderDir, `${targetCandId}-${view_preset}.png`)
      await writeFile(imgPath, png)
      return {
        ok: true,
        tool: 'render_view',
        source: `candidate:${targetCandId}`,
        candidate_id: targetCandId,
        view_preset,
        image_path: imgPath,
        image_sha256: sha256(png),
        image_bytes: png.length,
        bounds_mm: compiled.envelope_mm,
        body_envelope_mm: compiled.body_envelope_mm ?? compiled.envelope_mm,
        part_count: Object.keys(tris).length
      }
    }
    return phase1Tools.tools.render_view(args)
  }

  async function openLivingWorkspace({ project_id = null } = {}) {
    if (!livingServer) {
      const started = await startLivingWorkspaceServer({ agentRuntime: api, runsRoot, commit:commitMultiIndustryRevision })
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
      product_type: fullState.product_type,
      product_domain_id: fullState.product_domain_id,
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
      const head=await readHead(runsRoot,args.project_id)
      if ((args.expected_revision!=null && args.expected_revision!==head.doc.revision) ||
          (args.expected_revision_sha256!=null && args.expected_revision_sha256!==(head.doc.head??'')))
        throw Error('STALE_REVISION')
    }
    switch (name) {
      case 'start_product': return startProduct(args)
      case 'ingest_multimodal_intent': return ingestMultimodal(args)
      case 'get_product_state': {
        if(args.project_id==='recent') return coreRuntime.call('i2p_project_continue',{project_id:'recent'})
        const full = await enrichState(args.project_id)
        if (args.detail_level === 'local_compact') {
          let fullCand = null
          if (full.active_candidate?.candidate_id) {
            try {
              fullCand = await locked(runsRoot, args.project_id, h => loadCandidate(h, full.active_candidate.candidate_id))
            } catch {}
          }
          return {
            ok: true,
            tool: 'get_product_state',
            state: buildCompactLocalSummary(full, fullCand, {
              focus_part_id: args.focus_part_id ?? null,
              focus_feature_id: args.focus_feature_id ?? null
            })
          }
        }
        if (args.detail_level === 'summary') {
          let fullCand = null
          if (full.active_candidate?.candidate_id) {
            try {
              fullCand = await locked(runsRoot, args.project_id, h => loadCandidate(h, full.active_candidate.candidate_id))
            } catch {}
          }
          return { ok: true, tool: 'get_product_state', state: summarizeState(full, fullCand) }
        }
        return { ok: true, tool: 'get_product_state', state: full }
      }
      case 'inspect_product_capabilities': {
        const base = await phase1Tools.tools.inspect_product_capabilities()
        const occtProbe = args.probe_occt_manufacturing ? await probeOcctManufacturingApi() : null
        return {
          ...base,
          default_construction_family: 'custom_product',
          legacy_families: listProductFamilies().map(x=>x.product_type),
          general_construction_capabilities: {
            custom_product_supported: true,
            construction_family: 'custom_product',
            primitives: ['box', 'rounded_box', 'cylinder', 'polygon', 'bezier'],
            orientations: ['Z', 'Y_NEG', 'Y_POS', 'X_POS', 'X_NEG', 'TILT_XZ:<deg>', 'TILT_YZ:<deg>'],
            max_parts: 128,
            supports_feature_mapping: true,
            supports_part_patches: true,
            supports_max_overall_height_mm: true,
            accepts: 'parameters.parts_spec[] with id, size_mm, shape, origin_mm, material_id, process, holes and hole_arrays'
          },
          materials: listAllMaterials().map(({id,name})=>({id,name})),
          product_domain_profiles: listProductDomainProfiles().map(d => ({
            domain_id: d.domain_id,
            display_name: d.display_name,
            functional_roles: d.functional_roles
          })),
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
          autonomy_policy: AUTONOMY_POLICY
        }
      }
      case 'create_candidate': return createMultiIndustryCandidate(args)
      case 'construct_geometry': return constructMultiIndustryGeometry(args)
      case 'update_parameter': return updateMultiIndustryParameter(args)
      case 'assign_material': return assignMultiIndustryMaterial(args)
      case 'inspect_part': {
        if (!args.candidate_id) {
          const state = await enrichState(args.project_id)
          if (!state.current_revision?.revision && state.active_candidate?.candidate_id)
            args = { ...args, candidate_id: state.active_candidate.candidate_id }
        }
        let basePart
        if (args.candidate_id) {
          const cand = await locked(runsRoot, args.project_id, h => loadCandidate(h, args.candidate_id))
          if (cand.construction_family !== 'stepped_6_bay_bookcase') {
            const graph = compileProductGraph(cand.construction_family, cand.parameters)
            const part = graph.parts_manifest.find(p => p.id === args.part_id)
            if (!part) throw new Error('PART_NOT_FOUND ' + args.part_id)
            return { ok: true, tool: 'inspect_part', source: 'active_candidate', candidate_id: cand.candidate_id,
              draft_digest: computeDraftDigest(cand), part, cmf: graph.cmf_by_part[part.id] }
          }
        }
        basePart = await phase1Tools.tools.inspect_part(args)
        const st = await enrichState(args.project_id)
        return {
          ...basePart,
          manufacturing_spec: st.part_manufacturing_specs?.[args.part_id] ?? null,
          dfm_evidence: (st.dfm_evidence_validity?.records ?? []).filter(r => r.part_id === args.part_id)
        }
      }
      case 'render_view': return renderProductView(args)
      case 'run_geometry_check': return locked(runsRoot, args.project_id, async head =>
        verifyStep(head, await loadCandidate(head, args.candidate_id)))
      case 'run_engineering_check': return runMultiIndustryEngineeringCheck(args)
      case 'propose_revision': return proposeMultiIndustryRevision(args)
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
        const { exportPdfProductPackage } = await import('./pdf-package.mjs')
        return exportPdfProductPackage({ ...args, runsRoot, agentRuntime: api })
      }
      case 'open_living_workspace': return openLivingWorkspace(args)
      default: throw new Error(`UNKNOWN_TOOL ${name}`)
    }
  }

  const api = {
    runsRoot,
    enrichState,
    applyLocalEdit,
    extractAllFeaturesByPart,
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
