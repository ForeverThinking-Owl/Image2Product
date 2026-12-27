import { captureDelivery } from './state.mjs'
// Unified Main Product Agent Runtime (Phase 2):
// Wraps Phase 1 tools (preserving stepped_6_bay_bookcase 100%) and adds:
// - Real multimodal intake (single/multi image, sketch, NL, pluggable vision providers)
// - Multi-industry ProductConstructionGraph (7 representative product families)
// - Construction failure recovery (auto-diagnosis + safe fallback proposal without corrupting HEAD)
// - Dynamic PDF Product Package export + Living Product Workspace integration.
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
import { createGenerativeConstructionLoop } from './loop.mjs'
import {
  compileProductGraph,
  evaluateCompletionState,
  extractPartManufacturingSpecs,
  listAllMaterials,
  listProductFamilies,
  normalizeProductType,
  PRODUCT_FAMILIES,
  proposeProductCandidates,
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
  createVisionProviderRegistry,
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
import { confirmIntentField, nowIso, parseModificationRequest } from './intent.mjs'
import { buildVisualInterfaceState, THREE_JS_VIEWER_AUDIT } from './visual-interface.mjs'
import { exportPdfProductPackage, renderMeshProjectionPng } from './pdf-package.mjs'
import { startLivingWorkspaceServer } from './living-workspace.mjs'
import {
  applyLocalEditOnCandidate,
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

function parseGenericModification(productType, text, currentParams = {}) {
  const s = String(text || '').trim()
  if (productType === 'stepped_6_bay_bookcase') {
    return parseModificationRequest(s)
  }
  const changes = {}
  let material_id = null
  const num = (re) => {
    const m = re.exec(s)
    if (!m) return null
    const v = Number(m[1])
    if (!Number.isFinite(v) || v <= 0) return null
    const u = (m[2] || 'mm').toLowerCase()
    return u === 'cm' || u === '厘米' ? +(v * 10).toFixed(3) : +v.toFixed(3)
  }

  const dia = num(/(?:直径|口径|外径|diameter)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)
  const h = num(/(?:总高|高度|height)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)
  const w = num(/(?:总宽|宽度|width)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)
  const d = num(/(?:总深|深度|depth)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)
  const arm = num(/(?:灯臂|臂长|arm)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)

  if (dia && Object.hasOwn(currentParams, 'diameter_mm')) changes.diameter_mm = dia
  if (dia && Object.hasOwn(currentParams, 'base_diameter_mm')) changes.base_diameter_mm = dia
  if (h && Object.hasOwn(currentParams, 'height_mm')) changes.height_mm = h
  if (h && Object.hasOwn(currentParams, 'stem_height_mm')) changes.stem_height_mm = h
  if (w && Object.hasOwn(currentParams, 'width_mm')) changes.width_mm = w
  if (d && Object.hasOwn(currentParams, 'depth_mm')) changes.depth_mm = d
  if (arm && Object.hasOwn(currentParams, 'arm_length_mm')) changes.arm_length_mm = arm

  if (/不锈钢|stainless|304/i.test(s)) material_id = 'SS_304_BRUSHED'
  else if (/钛灰|titanium\s*gr[ae]y|冷灰|浅深灰|#7c8a96/i.test(s)) material_id = 'AL_6061_ANODIZED_TITANIUM_GREY'
  else if (/曜石|obsidian|极深灰|炭灰|#232830/i.test(s)) material_id = 'AL_6061_ANODIZED_OBSIDIAN'
  else if (/深灰.*阳极|dark\s*gr[ae]y.*anodiz|深灰色.*铝/i.test(s)) material_id = 'AL_6061_ANODIZED_DARK_GREY'
  else if (/阳极氧化铝|铝合金|aluminum|6061/i.test(s)) material_id = 'AL_6061_ANODIZED'
  else if (/ABS|哑光黑|炭黑/i.test(s)) material_id = 'ABS_MATTE_CHARCOAL'
  else if (/5052|钣金|sheet/i.test(s)) material_id = 'SHEET_AL_5052'
  else if (/安全黄|PC\/ABS|工程塑料/i.test(s)) material_id = 'PC_ABS_YELLOW'

  if (productType === 'custom_product') {
    const maxH = num(/(?:总高度?|总高|total\s*height|overall\s*height)[^0-9]{0,16}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)
    if (maxH) changes.max_overall_height_mm = maxH
  }

  return {
    changes,
    material_id,
    summary: [...Object.entries(changes).map(([k, v]) => `${k}=${v}`), ...(material_id ? [`material_id=${material_id}`] : [])].join(', ')
  }
}

export function createProductAgentRuntime({ coreRuntime, runsRoot } = {}) {
  if (!coreRuntime || !runsRoot) throw new Error('CORE_RUNTIME_AND_RUNS_ROOT_REQUIRED')

  const phase1Tools = createProductAgentTools({ runtime: coreRuntime, runsRoot })
  const phase1Loop = createGenerativeConstructionLoop({ runtime: coreRuntime, runsRoot, agentTools: phase1Tools })
  const visionRegistry = createVisionProviderRegistry()

  let livingServer = null
  let livingUrl = null

  async function enrichState(projectId) {
    const base = await deriveLivingProductState(runsRoot, projectId)
    const completion = evaluateCompletionState(base)
    const activeCand = base.active_candidate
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
        cmfByPart = compiled.cmf_by_part ?? {}
        const matOv = fullCand.material_assignments
        if (matOv?.color_hex && fullCand.construction_family === 'stepped_6_bay_bookcase') {
          for (const k of Object.keys(cmfByPart)) {
            cmfByPart[k] = { ...cmfByPart[k], color_hex: matOv.color_hex, finish: matOv.finish ?? cmfByPart[k].finish }
          }
        }
        partManufacturing = extractPartManufacturingSpecs(compiled, {
          product_id: projectId,
          revision_id: base.current_revision?.revision_sha256 ?? `cand:${fullCand.candidate_id}`,
          geometry_ref: fullCand.geometry_check?.step_sha256 ?? base.current_revision?.revision_sha256 ?? null,
          part_overrides: fullCand.part_manufacturing_overrides ?? {}
        })
      }
    } catch {
      cmfByPart = {}
    }
    const dfmValidity = evaluateSelectiveEvidenceValidity(base.dfm_evidence_records ?? [], partManufacturing.parts)
    return {
      ...base,
      product_type: productType,
      product_domain_id: partManufacturing.domain_id,
      part_manufacturing_specs: partManufacturing.parts,
      dfm_evidence_validity: dfmValidity,
      completion_state: completion,
      cmf_by_part: cmfByPart,
      supported_families: listProductFamilies().map(f => f.product_type)
    }
  }

  async function startProduct({ brief, product_type = null, source_type = 'project', request_id = `start-${randomUUID().slice(0, 8)}` }) {
    const started = await coreRuntime.call('i2p_project_start', { brief, source_type, request_id })
    if (!started.ok) return started
    const resolvedType = product_type ? normalizeProductType(product_type) : null
    if (resolvedType && !PRODUCT_FAMILIES[resolvedType]) {
      throw new Error(`UNSUPPORTED_PRODUCT_TYPE ${product_type}`)
    }
    return { ok: true, tool: 'start_product', project_id: started.project_id, assets_dir: started.assets, product_type: resolvedType }
  }

  async function ingestMultimodal({
    project_id,
    natural_language = '',
    images = [],
    visual_observations = [],
    sketch_notes = [],
    vision_provider = 'host_vision',
    vision_options = {},
    auto_create_candidates = true,
    product_type = null,
    request_id = `mm-${randomUUID().slice(0, 8)}`
  }) {
    const headInfo = await readHead(runsRoot, project_id)
    const existingIntent = await locked(runsRoot, project_id, h => loadIntent(h))
    const mm = await ingestMultimodalCreativeInput({
      projectAssetsDir: join(headInfo.folder, 'assets'),
      natural_language,
      images,
      visual_observations,
      sketch_notes,
      existing_intent: existingIntent,
      vision_provider,
      vision_options,
      registry: visionRegistry
    })

    const resolvedType = normalizeProductType(product_type) || mm.inferred_product_type || null

    await locked(runsRoot, project_id, async head => {
      await saveIntent(head, mm.intent)
      if (mm.conflicts.length) {
        const decisions = await loadDecisions(head)
        decisions.pending.push({
          decision_id: `DEC_CONFLICT_${request_id}`,
          kind: 'RESOLVE_MULTIMODAL_CONFLICT',
          status: 'OPEN',
          question: 'Resolve discrepancy between visual reference estimate and user-stated dimension.',
          conflicts: mm.conflicts,
          created_at: nowIso()
        })
        await saveDecisions(head, decisions)
      }
      await appendWorkLoopEntry(head, {
        stage: 'Understand',
        tool: 'ingest_multimodal_intent',
        request_id,
        vision_provider: mm.vision_provider,
        attachments: mm.attachments.length,
        inferred_product_type: resolvedType,
        conflicts: mm.conflicts.length,
        outcome: 'MULTIMODAL_INTENT_RECORDED'
      })
    })

    const created = []
    if (auto_create_candidates && PRODUCT_FAMILIES[resolvedType]) {
      const proposals = proposeProductCandidates(resolvedType, mm.intent)
      for (const [idx, prop] of proposals.entries()) {
        const c = await createMultiIndustryCandidate({
          project_id,
          request_id: `${request_id}-opt-${idx + 1}`,
          candidate_id: `opt-${idx + 1}`,
          label: prop.label,
          summary: prop.summary,
          tradeoffs: prop.tradeoffs,
          construction_family: resolvedType,
          parameters: prop.parameters,
          activate: idx === 0
        })
        created.push(c.candidate)
      }
      await locked(runsRoot, project_id, async head => {
        const decisions = await loadDecisions(head)
        const optId = `DEC_SELECT_OPTION_${request_id}`
        if (!decisions.pending.some(d => d.decision_id === optId)) {
          decisions.pending.push({
            decision_id: optId,
            kind: 'SELECT_DESIGN_CANDIDATE',
            status: 'OPEN',
            question: `Select a ${PRODUCT_FAMILIES[resolvedType].display_name} candidate to construct and verify.`,
            options: created.map(c => ({
              candidate_id: c.candidate_id,
              label: c.label,
              summary: c.summary,
              tradeoffs: c.tradeoffs,
              envelope_mm: c.compiled_summary.envelope_mm
            })),
            created_at: nowIso()
          })
          await saveDecisions(head, decisions)
        }
      })
    }

    return {
      ok: true,
      tool: 'ingest_multimodal_intent',
      product_type: resolvedType,
      needs_clarification: !resolvedType,
      question: resolvedType ? null : 'Which product should be modeled? Supply a product type or visual observations.',
      vision_provider: mm.vision_provider,
      vision_inference_executed: mm.vision_inference_executed,
      vision_status: mm.vision_status,
      attachments: mm.attachments.map(a => ({
        stored_name: a.stored_name,
        modality: a.modality,
        sha256: a.sha256,
        width_px: a.width_px,
        height_px: a.height_px,
        dominant_tone_hex: a.color_stats?.mean_hex ?? null
      })),
      conflicts: mm.conflicts,
      warnings: mm.warnings,
      candidates_created: created.map(c => c.candidate_id),
      state: await enrichState(project_id)
    }
  }

  async function createMultiIndustryCandidate(args) {
    const family = normalizeProductType(args.construction_family ?? 'stepped_6_bay_bookcase')
    if (family === 'stepped_6_bay_bookcase') {
      return phase1Tools.tools.create_candidate({ ...args, construction_family: family })
    }
    if (!PRODUCT_FAMILIES[family]) throw new Error(`UNSUPPORTED_CONSTRUCTION_FAMILY ${family}`)
    const { project_id, request_id, candidate_id = null, label, summary = '', tradeoffs = [], parameters = {}, activate = true } = args
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'create_candidate', request_id, { project_id, candidate_id, label, family, parameters, activate }, async () => {
        const id = candidate_id ?? `cand-${randomUUID().slice(0, 8)}`
        const compiled = compileProductGraph(family, parameters)
        const mat = resolveAnyMaterial(compiled.default_material_id)
        const ts = nowIso()
        const candidate = {
          candidate_id: id,
          label: label.trim(),
          summary,
          tradeoffs,
          construction_family: family,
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
        candidate.geometry_check = geomSummary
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
    actor = 'user',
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
    const { project_id, candidate_id, request_id, changes, local_op = null, expected_draft_seq = null, expected_draft_digest = null, user_confirmed = false, actor = 'user' } = args
    if (local_op) {
      return applyLocalEdit({
        project_id,
        candidate_id,
        request_id,
        local_op,
        expected_draft_seq,
        expected_draft_digest,
        actor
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
        // Enforce user-pinned parameters on parameter updates too (P0-05)
        const pinH = candidate.pinned_parameters?.overall_height_mm
        if (pinH?.locked && pinH.max != null && compiled.envelope_mm?.[2] > Number(pinH.max) + 1e-3) {
          throw new Error(`PINNED_PARAMETER_VIOLATION overall_height_mm=${compiled.envelope_mm[2]} exceeds locked max=${pinH.max}`)
        }
        const pinW = candidate.pinned_parameters?.overall_width_mm
        if (pinW?.locked && pinW.max != null && compiled.envelope_mm?.[0] > Number(pinW.max) + 1e-3) {
          throw new Error(`PINNED_PARAMETER_VIOLATION overall_width_mm=${compiled.envelope_mm[0]} exceeds locked max=${pinW.max}`)
        }
        candidate.parameters = compiled.parameters
        candidate.compiled_summary = compiled.summary
        candidate.checks_stale = true
        candidate.pending_proposal = null
        candidate.status = 'EXPLORING'
        candidate.draft_seq = Number(candidate.draft_seq ?? 0) + 1
        candidate.draft_digest = computeDraftDigest(candidate)
        candidate.updated_at = nowIso()
        await saveCandidate(head, candidate)
        if (user_confirmed) {
          const intent = await loadIntent(head)
          if (intent) {
            for (const [k, v] of Object.entries(changes)) {
              if (intent.fields[k]) intent.fields[k] = confirmIntentField(intent.fields[k], { value: v, actor, source: 'update_parameter' })
            }
            await saveIntent(head, intent)
          }
        }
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
              candidate.checks_stale = true
            }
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
    const targetMatId = material_id ?? cand.parameters?.material_id ?? 'AL_6061_ANODIZED'
    const mat = resolveAnyMaterial(targetMatId)
    return locked(runsRoot, project_id, async head => {
      return checkOrRecordIdempotency(head, 'assign_material', request_id, { project_id, candidate_id, material_id: targetMatId, finish, cmf_color_hex, part_scope: args.part_scope ?? null }, async () => {
        const candidate = await loadCandidate(head, candidate_id)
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
          candidate.checks_stale = true
        }
        candidate.pending_proposal = null
        candidate.status = 'EXPLORING'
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
    const targetPartId = part_id ?? Object.keys(state.part_manufacturing_specs ?? {})[0] ?? 'PART_1'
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
    const priorForPart = priorRecords.filter(r => r.part_id === targetPartId)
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

      // Record read-only DFM evaluation audit ref on candidate WITHOUT silently overwriting design CMF/material_id!
      // Only initialize process_id/geometry_ref/manufacturing_constraints if not explicitly set on the part.
      if (targetCandidateId) {
        const cand = await loadCandidate(head, targetCandidateId)
        cand.part_manufacturing_overrides = cand.part_manufacturing_overrides ?? {}
        const existingOv = cand.part_manufacturing_overrides[targetPartId] ?? {}
        const preservedDesignMaterialId = existingOv.material_id ?? basePartSpec.material_id ?? partSpec.material_id
        cand.part_manufacturing_overrides[targetPartId] = {
          ...existingOv,
          material_id: preservedDesignMaterialId,
          process_id: existingOv.process_id ?? partSpec.process_id,
          geometry_ref: partSpec.geometry_ref,
          manufacturing_constraints: {
            ...(existingOv.manufacturing_constraints ?? {}),
            ...(partSpec.manufacturing_constraints ?? {})
          },
          last_dfm_audit: {
            dfm_material_ref: partSpec.material_id,
            canonical_material: partSpec.canonical_material,
            process_id: partSpec.process_id,
            geometry_ref: partSpec.geometry_ref,
            overall_status: dfmReport.overall_status,
            evaluated_at: nowIso()
          }
        }
        cand.updated_at = nowIso()
        await saveCandidate(head, cand)
      }

      // If BLOCKER/FAIL DFM risks exist, open a structured human confirmation DecisionRequest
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
        const decisionId = `DEC_COMMIT_${candidate.candidate_id}_R${head.doc.revision + 1}`
        for (const d of decisions.pending) {
              if (d.decision_id === decisionId && d.status === 'OPEN' && d.preview_sha256 !== preview.preview_sha256) d.status = 'SUPERSEDED'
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
    if (!authorization?.approved || !authorization?.actor || ['ai', 'ai_agent', 'agent', 'assistant'].includes(String(authorization.actor).toLowerCase())) {
      throw new Error('HUMAN_APPROVAL_REQUIRED commit_revision')
    }
    const prep = await locked(runsRoot, project_id, async head => {
      const candidate = await loadCandidate(head, candidate_id)
      const prop = candidate.pending_proposal
      if (!prop || prop.preview_sha256 !== preview_sha256) throw new Error('STALE_OR_MISSING_PROPOSAL')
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
        if (d.decision_id === authorization.decision_ref || d.preview_sha256 === preview_sha256) {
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

  /**
   * Natural-language evolution with selection_context verification & construction failure recovery:
   * - Validates selection_context.revision_sha256 against current HEAD (rejects stale selections)
   * - If parameter update or OCCT build fails, preserves last valid HEAD & candidate state,
   *   logs structured failure, and returns a recovery DecisionRequest instead of crashing.
   */
  async function evolveProduct({ project_id, natural_language_edit, selection_context = null, actor = 'user', approve_commit = false }) {
    const state = await enrichState(project_id)
    if (
      selection_context?.revision_sha256 &&
      state.current_revision?.revision_sha256 &&
      selection_context.revision_sha256 !== state.current_revision.revision_sha256
    ) {
      throw new Error('STALE_VISUAL_SELECTION')
    }
    const activeId = state.active_candidate?.candidate_id
    if (selection_context?.candidate_id && selection_context.candidate_id !== activeId) throw new Error('STALE_CANDIDATE')
    const guard = { expected_draft_seq: selection_context?.draft_seq ?? null, expected_draft_digest: selection_context?.draft_digest ?? null }
    if (!activeId) throw new Error('NO_ACTIVE_CANDIDATE_TO_EVOLVE')
    const cand = await locked(runsRoot, project_id, h => loadCandidate(h, activeId))
    if (selection_context?.part_id) {
      await locked(runsRoot, project_id, async head => {
        await appendWorkLoopEntry(head, {
          stage: 'Evolve',
          tool: 'evolve_product',
          selection_context,
          natural_language_edit,
          outcome: 'SELECTION_CONTEXT_BOUND'
        })
      })
    }

    if (cand.construction_family === 'stepped_6_bay_bookcase') {
      try {
        // Pre-check pinned or inline max width/height caps before mutating candidate/HEAD
        const nlEdit = String(natural_language_edit ?? '')
        const inlineMaxWMatch = /(?:总宽(?:度)?(?:上限|不超过|<=|≤)|max(?:imum)?\s*(?:overall\s*)?width\s*(?:<=|of|:)?)\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i.exec(nlEdit)
        const pinW = cand.pinned_parameters?.overall_width_mm
        const effectiveMaxW = pinW?.locked && pinW.max != null
          ? Number(pinW.max)
          : (inlineMaxWMatch ? Number(inlineMaxWMatch[1]) : null)
        const thickMatch = /(?:板厚|立板厚度|厚度|thickness)[^0-9]{0,8}(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i.exec(nlEdit)
        const bayWMatch = /(?:格宽|每格宽|bay_width)[^0-9]{0,8}(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i.exec(nlEdit)
        const nextThick = thickMatch ? Number(thickMatch[1]) : Number(cand.parameters?.thickness_mm ?? 18)
        const nextBayW = bayWMatch ? Number(bayWMatch[1]) : Number(cand.parameters?.bay_width_mm ?? 296)
        const predictedW = +(3 * nextBayW + 4 * nextThick).toFixed(3)
        if (effectiveMaxW != null && predictedW > effectiveMaxW + 1e-3) {
          const feasibleBayW = Math.floor((effectiveMaxW - 4 * nextThick) / 3)
          const feasibleAlternatives = []
          if (feasibleBayW >= 180) {
            feasibleAlternatives.push({
              description: `Reduce bay_width_mm from ${nextBayW} mm to ${feasibleBayW} mm so 3*${feasibleBayW} + 4*${nextThick} = ${+(3 * feasibleBayW + 4 * nextThick).toFixed(3)} mm <= ${effectiveMaxW} mm`,
              changes: { thickness_mm: nextThick, bay_width_mm: feasibleBayW },
              resulting_overall_width_mm: +(3 * feasibleBayW + 4 * nextThick).toFixed(3)
            })
          }
          const conflict = {
            parameter: 'overall_width_mm',
            pinned_limit_mm: effectiveMaxW,
            measured_overall_width_mm: predictedW,
            overflow_mm: +(predictedW - effectiveMaxW).toFixed(3),
            reason: `Requested thickness ${nextThick} mm expands overall_width_mm to ${predictedW} mm, exceeding limit <= ${effectiveMaxW} mm by ${+(predictedW - effectiveMaxW).toFixed(3)} mm. Preserved valid candidate without auto-shrinking bay_width_mm.`
          }
          const decisionId = `DEC_CONFLICT_${randomUUID().slice(0, 6)}`
          await locked(runsRoot, project_id, async head => {
            const decisions = await loadDecisions(head)
            decisions.pending.push({
              decision_id: decisionId,
              kind: 'CONSTRAINT_CONFLICT',
              status: 'OPEN',
              question: conflict.reason,
              failed_input: natural_language_edit,
              error_code: 'PINNED_PARAMETER_VIOLATION',
              conflict,
              feasible_alternatives: feasibleAlternatives,
              created_at: nowIso()
            })
            await saveDecisions(head, decisions)
            await appendWorkLoopEntry(head, {
              stage: 'Evaluate',
              tool: 'evolve_product',
              error: 'PINNED_PARAMETER_VIOLATION',
              conflict,
              outcome: 'CONSTRAINT_CONFLICT_BLOCKED'
            })
          })
          return {
            ok: false,
            blocked: true,
            recovered: true,
            stop_reason: 'CONFLICT_BLOCKED',
            error: 'PINNED_PARAMETER_VIOLATION',
            conflict,
            feasible_alternatives: feasibleAlternatives,
            decision_id: decisionId,
            head_preserved_at_revision: state.current_revision.revision,
            state: await enrichState(project_id)
          }
        }
        const res = await phase1Loop.evolveFromNaturalLanguage({
          project_id,
          natural_language_edit,
          actor,
          approve_commit,
          expected_candidate_id: activeId, guard,
          start_workspace: false
        })
        return { ...res, state: await enrichState(project_id) }
      } catch (err) {
        // Construction failure recovery without corrupting HEAD
        const decisionId = `DEC_RECOVER_${randomUUID().slice(0, 6)}`
        await locked(runsRoot, project_id, async head => {
          const decisions = await loadDecisions(head)
          decisions.pending.push({
            decision_id: decisionId,
            kind: 'CONSTRUCTION_FAILURE_RECOVERY',
            status: 'OPEN',
            question: `Requested edit failed deterministic constraint check (${err.message}). Keep last valid revision R${head.doc.revision} or relax the parameter within valid bounds?`,
            failed_input: natural_language_edit,
            error_code: err.message,
            created_at: nowIso()
          })
          await saveDecisions(head, decisions)
          await appendWorkLoopEntry(head, {
            stage: 'Evaluate',
            tool: 'evolve_product',
            error: err.message,
            outcome: 'CONSTRUCTION_FAILED_RECOVERED_SAFELY'
          })
        })
        return {
          ok: false,
          recovered: true,
          error: err.message,
          decision_id: decisionId,
          head_preserved_at_revision: state.current_revision.revision,
          state: await enrichState(project_id)
        }
      }
    }

    // Fast path for P0-01/P0-05 natural-language local edits: selective undo, local hole move, and appearance-only color switch
    const nl = String(natural_language_edit || '').trim()
    if (/撤回.*移孔|只撤回.*孔|undo.*hole|undo.*move/i.test(nl)) {
      const undoRes = await applyLocalEdit({
          ...guard,
        project_id,
        candidate_id: activeId,
        request_id: `ev-undo-${randomUUID().slice(0, 6)}`,
        local_op: { op: 'selective_undo', target_op_type: 'move_feature' },
        actor,
        auto_commit: false
      })
      return { ...undoRes, stop_reason: undoRes.ok ? 'SELECTIVE_UNDO_APPLIED' : 'SELECTIVE_UNDO_FAILED', state: await enrichState(project_id) }
    }
    const moveMatch = /(向?左|向?右|向?上|向?下|left|right|up|down)[^0-9-]{0,12}(-?\d+(?:\.\d+)?)\s*(mm|毫米)?/i.exec(nl)
    if (moveMatch && cand.construction_family === 'custom_product') {
      const dirWord = moveMatch[1].toLowerCase()
      const mag = Math.abs(Number(moveMatch[2]))
      let dx = 0, dy = 0
      if (/左|left/.test(dirWord)) dx = -mag
      else if (/右|right/.test(dirWord)) dx = mag
      else if (/上|up/.test(dirWord)) dy = mag
      else if (/下|down/.test(dirWord)) dy = -mag
      const targetPartId = selection_context?.part_id ?? (/背面|后部|rear/i.test(nl) ? 'REAR_IO_MODULE' : null)
      const targetFeatureId = selection_context?.feature_id ?? (/中间孔|H2/i.test(nl) ? 'H2' : /H1/i.test(nl) ? 'H1' : /H3/i.test(nl) ? 'H3' : null)
      if (targetPartId && targetFeatureId) {
        const moveRes = await applyLocalEdit({
          ...guard,
          project_id,
          candidate_id: activeId,
          request_id: `ev-move-${randomUUID().slice(0, 6)}`,
          local_op: {
            op: 'move_feature',
            target: { part_id: targetPartId, feature_id: targetFeatureId },
            frame: 'face_local',
            delta_mm: [dx, dy]
          },
          actor,
          auto_commit: false
        })
        return { ...moveRes, stop_reason: moveRes.ok ? 'LOCAL_FEATURE_MOVED' : 'LOCAL_FEATURE_MOVE_BLOCKED', state: await enrichState(project_id) }
      }
    }

    // Generic multi-industry evolution with failure recovery
    const parsed = parseGenericModification(cand.construction_family, natural_language_edit, cand.parameters)
    if (!Object.keys(parsed.changes).length && !parsed.material_id) {
      throw new Error('NO_ACTIONABLE_MODIFICATION_PARSED')
    }
    // Fast appearance-only natural-language path (zero OCCT rebuild!)
    if (!Object.keys(parsed.changes).length && parsed.material_id && cand.construction_family === 'custom_product') {
      const appRes = await applyLocalEdit({
          ...guard,
        project_id,
        candidate_id: activeId,
        request_id: `ev-app-${randomUUID().slice(0, 6)}`,
        local_op: {
          op: 'set_appearance',
          target: selection_context?.part_id ? { part_id: selection_context.part_id } : {},
          material_id: parsed.material_id,
          require_distinct: true
        },
        actor,
        auto_commit: false
      })
      return { ...appRes, stop_reason: appRes.ok ? 'APPEARANCE_UPDATED_FAST' : 'APPEARANCE_REJECTED', state: await enrichState(project_id) }
    }
    const runId = `ev-${randomUUID().slice(0, 8)}`
    try {
      if (parsed.material_id) {
        await assignMultiIndustryMaterial({ project_id, candidate_id: activeId, request_id: `${runId}-m`, material_id: parsed.material_id })
      }
      if (Object.keys(parsed.changes).length) {
        await updateMultiIndustryParameter({ ...guard, project_id, candidate_id: activeId, request_id: `${runId}-p`, changes: parsed.changes, user_confirmed: true, actor })
      }
      const geometry = await constructMultiIndustryGeometry({ project_id, candidate_id: activeId, request_id: `${runId}-g` })
      if (!geometry.ok || geometry.geometry?.status !== 'PASS') return { ok: false, error: 'GEOMETRY_NOT_VERIFIED', geometry }
      const engineering = await runMultiIndustryEngineeringCheck({ project_id, candidate_id: activeId, request_id: `${runId}-e` })
      const prop = await proposeMultiIndustryRevision({ project_id, candidate_id: activeId, request_id: `${runId}-pr` })
      if (!prop.ok) return prop
      if (!approve_commit) {
        return { ok: true, stop_reason: 'AWAITING_COMMIT_APPROVAL', proposal: prop, state: await enrichState(project_id) }
      }
      const committed = await commitMultiIndustryRevision({
        project_id,
        candidate_id: activeId,
        request_id: `${runId}-cm`,
        preview_sha256: prop.preview_sha256,
        authorization: { approved: true, actor, decision_ref: prop.decision_id, note: natural_language_edit }
      })
      if (!committed.ok) return committed
      return { ok: true, stop_reason: engineering.overall_status === 'PASS' ? 'EVOLVED_AND_VERIFIED' : 'PROTOTYPE_COMMITTED',
        engineering_status: engineering.overall_status, commit: committed, state: await enrichState(project_id) }
    } catch (err) {
      return {
        ok: false,
        recovered: true,
        error: err.message,
        head_preserved_at_revision: state.current_revision.revision,
        state: await enrichState(project_id)
      }
    }
  }

  async function renderProductView(args = {}) {
    const { project_id, candidate_id = null, view_preset = 'iso', part_id = null } = args
    const head = await readHead(runsRoot, project_id)
    const state = await enrichState(project_id)
    const targetCandId = candidate_id ?? (head.doc.revision === 0 ? state.active_candidate?.candidate_id : null)

    if (targetCandId) {
      const cand = await locked(runsRoot, project_id, h => loadCandidate(h, targetCandId))
      const compiled = compileProductGraph(cand.construction_family, cand.parameters)
      assertAssemblySupported(compiled)
      const cad = await buildCadArtifacts(compiled.method, compiled.inputs, compiled.fabrication ?? null, false)
      const tris = meshes(cad.files['model.glb'])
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
      const started = await startLivingWorkspaceServer({ agentRuntime: api, runsRoot })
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
    switch (name) {
      case 'start_product': return startProduct(args)
      case 'ingest_multimodal_intent': return ingestMultimodal(args)
      case 'get_product_state': {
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
          supported_product_families: listProductFamilies(),
          general_construction_capabilities: {
            custom_product_supported: true,
            construction_family: 'custom_product',
            primitives: ['box', 'rounded_box', 'cylinder', 'polygon'],
            orientations: ['Z', 'Y_NEG', 'Y_POS', 'X_POS', 'X_NEG', 'TILT_XZ:<deg>', 'TILT_YZ:<deg>'],
            max_parts: 32,
            supports_feature_mapping: true,
            supports_part_patches: true,
            supports_max_overall_height_mm: true,
            schema_example: {
              construction_family: 'custom_product',
              parameters: {
                product_category: 'string',
                industry: 'consumer_electronics',
                display_name: 'string',
                form_style: 'rounded_box|cylindrical|stadium|asymmetric',
                material_id: 'AL_6061_ANODIZED|AL_6061_ANODIZED_DARK_GREY|ABS_MATTE_CHARCOAL|FABRIC_CHARCOAL_WEAVE|SILICONE_SHORE60|BRUSHED_BRASS_ACCENT|SS_304_BRUSHED',
                max_overall_height_mm: null,
                feature_mapping: [{ visual_feature: '...', product_feature: '...', construction_op: '...', part_ids: ['PART_1'], source_status: 'VISUALLY_OBSERVED' }],
                parts_spec: [{
                  id: 'MAIN_HOUSING',
                  role: 'MAIN_HOUSING',
                  is_housing: true,
                  is_protrusion: false,
                  shape: 'rounded_box|box|cylinder|polygon',
                  origin_mm: [-90, -30, 5],
                  size_mm: [180, 60, 80],
                  orientation: 'Z|Y_NEG|Y_POS|X_POS|X_NEG',
                  corner_radius_ratio: 0.25,
                  material_id: 'ABS_MATTE_CHARCOAL',
                  cmf: { color_hex: '#506b7d', roughness: 0.72, metalness: 0.05 },
                  process: 'INJECTION_MOLD|CNC_MILL|CNC_TURN|WRAP_TEXTILE',
                  holes: [{ x: 20, y: 20, diameter: 3.5, depth: 2.0, face: 'A', through: false }]
                }],
                interfaces: [{ id: 'IF_1', parts: ['MAIN_HOUSING', 'FRONT_GRILLE'], method: 'SNAP_FIT', axis: 'Y' }]
              }
            },
            important_notes: [
              'All parts in parts_spec MUST have zero 3D volume overlap (no OCCT interference); keep mating faces touching or >=0.05 mm clear.',
              'For orientation Y_NEG (front face), local X=+X, local Y=+Z, local Z=-Y (prism extrudes toward -Y by size_mm[2]).',
              'Use holes:[{x,y,diameter,depth,face:"A"|"B",through:bool}] (max 32/part, x/y inside [d/2, size-d/2]) for real OCCT cutouts/perforations.',
              'Call render_view with candidate_id to visually inspect uncommitted candidates before committing R1.'
            ]
          },
          all_materials_count: listAllMaterials().length,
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
          vision_providers: visionRegistry.list(),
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
      case 'run_geometry_check': return constructMultiIndustryGeometry(args)
      case 'run_engineering_check': return runMultiIndustryEngineeringCheck(args)
      case 'propose_revision': return proposeMultiIndustryRevision(args)
      case 'commit_revision': return commitMultiIndustryRevision(args)
      case 'evolve_product': return evolveProduct(args)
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
        return exportPdfProductPackage({ runsRoot, agentRuntime: api, ...args })
      }
      case 'open_living_workspace': return openLivingWorkspace(args)
      default: throw new Error(`UNKNOWN_TOOL ${name}`)
    }
  }

  const api = {
    coreRuntime,
    runsRoot,
    phase1Tools,
    phase1Loop,
    visionRegistry,
    enrichState,
    applyLocalEdit,
    extractAllFeaturesByPart,
    callTool,
    async close() {
      await phase1Tools.closeWorkspace()
      if (livingServer) {
        await new Promise(resolve => livingServer.close(resolve))
        livingServer = null
        livingUrl = null
      }
    }
  }
  return api
}
