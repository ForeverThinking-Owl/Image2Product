import { computeDraftDigest } from './local-edit.mjs'

// Called inside the project write lock, after replay detection.
export async function checkDraftVersion(head, candidate, seq, digest) {
  if (seq == null && digest == null) return
  if ((await loadMeta(head)).active_candidate_id !== candidate.candidate_id) throw new Error('STALE_CANDIDATE')
  if ((seq != null && Number(seq) !== Number(candidate.draft_seq ?? 0)) ||
      (digest != null && digest !== computeDraftDigest(candidate))) throw new Error('STALE_DRAFT_CONFLICT')
}

import { captureDelivery } from './state.mjs'
import { measuredBounds } from './part-cache.mjs'
// Product Agent Tool API (12 real tools) wrapping existing deterministic capabilities
// with parameter validation, AutonomyPolicy checks, revision guards, and request_id idempotency.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readHead, readHistory } from '../../skills/image2product/scripts/native/store.mjs'
import { locked, mutate, detail, pinned, bytesAt, evidence } from '../../skills/image2product/scripts/native/journal.mjs'
import { observe, meshes } from '../../skills/image2product/scripts/native/observe.mjs'
import { evaluateProfiles } from '../../skills/image2product/scripts/native/profile-assembly.mjs'
import { compute, implemented } from '../../skills/image2product/scripts/native/dispatch.mjs'
import { artifacts as buildCadArtifacts } from '../../skills/image2product/scripts/native/cad.mjs'
import { listen } from '../../skills/image2product/scripts/native/web.mjs'
import {
  compileSteppedBookcaseRecipe,
  getCatalogMaterial,
  listCatalogMaterials,
  DEFAULT_STEPPED_PARAMS
} from './construction.mjs'
import {
  buildVisualInterfaceState,
  THREE_JS_VIEWER_AUDIT
} from './visual-interface.mjs'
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
import { confirmIntentField, nowIso } from './intent.mjs'

export const AUTONOMY_POLICY = Object.freeze({
  get_product_state: 'AUTO',
  inspect_product_capabilities: 'AUTO',
  create_candidate: 'AUTO',
  construct_geometry: 'AUTO',
  update_parameter: 'AUTO',
  assign_material: 'AUTO',
  inspect_part: 'AUTO',
  render_view: 'AUTO',
  run_geometry_check: 'AUTO',
  run_engineering_check: 'AUTO',
  propose_revision: 'AUTO',
  commit_revision: 'HUMAN_APPROVAL_REQUIRED'
})

const FORBIDDEN_AI_ACTORS = new Set(['ai', 'ai_agent', 'agent', 'assistant', 'model', 'system'])

function assertPolicy(toolName, authorization) {
  const mode = AUTONOMY_POLICY[toolName]
  if (!mode) throw new Error(`UNKNOWN_TOOL ${toolName}`)
  if (mode === 'FORBIDDEN') throw new Error(`POLICY_FORBIDDEN ${toolName}`)
  if (mode === 'HUMAN_APPROVAL_REQUIRED') {
    if (!authorization || authorization.approved !== true) {
      throw new Error(`HUMAN_APPROVAL_REQUIRED ${toolName}`)
    }
    const actor = String(authorization.actor ?? '').trim().toLowerCase()
    if (!actor || FORBIDDEN_AI_ACTORS.has(actor)) {
      throw new Error('AI_SELF_APPROVAL_FORBIDDEN')
    }
    if (typeof authorization.decision_ref !== 'string' || !authorization.decision_ref.trim()) {
      throw new Error('DECISION_REF_REQUIRED')
    }
  }
}

function assertExpectedRevision(head, expected_revision, expected_revision_sha256) {
  if (expected_revision !== undefined && expected_revision !== head.doc.revision) {
    throw new Error(`STALE_REVISION expected=${expected_revision} actual=${head.doc.revision}`)
  }
  if (expected_revision_sha256 !== undefined && expected_revision_sha256 !== (head.doc.head ?? '')) {
    throw new Error('STALE_REVISION_SHA256')
  }
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

export function createProductAgentTools({ runtime, runsRoot, workspaceUrl = null } = {}) {
  if (!runtime || !runsRoot) {
    throw new Error('RUNTIME_AND_RUNS_ROOT_REQUIRED')
  }

  let activeWorkspaceUrl = workspaceUrl
  let activeWorkspaceServer = null

  async function ensureLiveWorkspaceUrl() {
    if (activeWorkspaceUrl) return activeWorkspaceUrl
    // In development checkouts, viewer.json (Three.js bundle) exists only in dist/ after build.
    // Prefer built dist web.mjs when present so the live browser workspace serves Three.js assets cleanly.
    const distWebUrl = new URL('../../dist/image2product-plugin/skills/image2product/scripts/native/web.mjs', import.meta.url)
    const distViewerUrl = new URL('../../dist/image2product-plugin/skills/image2product/scripts/viewer.json', import.meta.url)
    const listenFn = existsSync(fileURLToPath(distWebUrl)) && existsSync(fileURLToPath(distViewerUrl))
      ? (await import(distWebUrl)).listen
      : listen
    const started = await listenFn(runsRoot)
    activeWorkspaceUrl = started.url
    activeWorkspaceServer = started.server
    return activeWorkspaceUrl
  }

  async function closeWorkspace() {
    if (activeWorkspaceServer) {
      await new Promise(resolve => activeWorkspaceServer.close(resolve))
      activeWorkspaceServer = null
      activeWorkspaceUrl = null
    }
  }

  const tools = {
    // 1. get_product_state
    async get_product_state({ project_id }) {
      assertPolicy('get_product_state')
      const state = await deriveLivingProductState(runsRoot, project_id)
      return { ok: true, tool: 'get_product_state', state }
    },

    // 2. inspect_product_capabilities
    async inspect_product_capabilities() {
      assertPolicy('inspect_product_capabilities')
      const env = await runtime.call('i2p_project_continue', { project_id: 'environment' })
      const general = await runtime.call('i2p_discover', { industry: 'general' })
      const panel = await runtime.call('i2p_discover', { industry: 'panel_furniture' })
      const materials = listCatalogMaterials()
      return {
        ok: true,
        tool: 'inspect_product_capabilities',
        runtime_version: runtime.version,
        environment: env,
        local_methods_count: implemented.length,
        general_methods_count: general.methods?.length ?? 0,
        panel_methods_count: panel.methods?.length ?? 0,
        catalog_materials: materials.map(m => ({
          id: m.id,
          specification: m.specification,
          thickness_mm: m.thickness_mm,
          density_kg_m3: m.density_kg_m3
        })),
        visual_audit: THREE_JS_VIEWER_AUDIT,
        autonomy_policy: AUTONOMY_POLICY
      }
    },

    // 3. create_candidate (temporary exploration only; never mutates HEAD)
    async create_candidate({
      project_id,
      request_id,
      expected_revision,
      expected_revision_sha256,
      candidate_id = null,
      label,
      summary = '',
      tradeoffs = [],
      construction_family = 'stepped_6_bay_bookcase',
      parameters = {},
      activate = true
    }) {
      assertPolicy('create_candidate')
      if (typeof label !== 'string' || !label.trim()) throw new Error('CANDIDATE_LABEL_REQUIRED')
      if (construction_family !== 'stepped_6_bay_bookcase') {
        throw new Error(`UNSUPPORTED_CONSTRUCTION_FAMILY ${construction_family}`)
      }
      return locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        return checkOrRecordIdempotency(
          head,
          'create_candidate',
          request_id,
          { project_id, candidate_id, label, summary, tradeoffs, construction_family, parameters, activate },
          async () => {
            const id = candidate_id ?? `cand-${randomUUID().slice(0, 8)}`
            const mergedParams = { ...DEFAULT_STEPPED_PARAMS, ...parameters }
            const mat = getCatalogMaterial(mergedParams.material_id)
            const compiled = compileSteppedBookcaseRecipe(mergedParams, { basisTag: `CAND-${id.slice(-4)}` })
            const ts = nowIso()
            const candidate = {
              candidate_id: id,
              label: label.trim(),
              summary: String(summary || ''),
              tradeoffs: Array.isArray(tradeoffs) ? tradeoffs : [],
              construction_family,
              status: 'EXPLORING',
              base_revision: head.doc.revision,
              base_revision_sha256: head.doc.head,
              parameters: mergedParams,
              material_assignments: {
                default_material_id: mat.id,
                manufacturer: mat.manufacturer,
                specification: mat.specification,
                thickness_mm: mergedParams.thickness_mm,
                density_kg_m3: mat.density_kg_m3,
                elastic_modulus_MPa: mat.elastic_modulus_MPa,
                finish: 'CLEAR-MATTE',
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
              head_revision: head.doc.revision,
              outcome: 'CANDIDATE_CREATED'
            })
            return { ok: true, tool: 'create_candidate', candidate, head_revision: head.doc.revision }
          }
        )
      })
    },

    // 4. construct_geometry (real OCCT WASM solid build on candidate without advancing HEAD)
    async construct_geometry({
      project_id,
      candidate_id,
      request_id,
      expected_revision,
      expected_revision_sha256
    }) {
      assertPolicy('construct_geometry')
      return locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        return checkOrRecordIdempotency(
          head,
          'construct_geometry',
          request_id,
          { project_id, candidate_id },
          async () => {
            const candidate = await loadCandidate(head, candidate_id)
            const compiled = compileSteppedBookcaseRecipe(candidate.parameters, {
              basisTag: `G-${candidate.candidate_id.slice(-6)}`
            })
            // Execute real OCCT WASM solid worker through cad.mjs:artifacts(..., bored=true)
            const cad = await buildCadArtifacts('profile.design', compiled.stage.job, null, true)
            const evaluation = evaluateProfiles(compiled.stage, compiled.inputs, compiled.fabrication, cad)
            const stepSha = sha256(cad.files['assembly.step'])
            const glbSha = sha256(cad.files['model.glb'])
            const parsedMeshes = meshes(cad.files['model.glb'])
            const triangleCount = Object.values(parsedMeshes).reduce((acc, arr) => acc + arr.length / 9, 0)

            const geomSummary = {
              status: evaluation.blockers.length ? 'FAIL' : 'PASS',
              method: 'profile.design',
              engine: cad.result.report.engine,
              step_solids: cad.result.report.step_solids,
              expected_parts: Object.keys(compiled.inputs.panels).length,
              step_sha256: stepSha,
              glb_sha256: glbSha,
              triangle_count: triangleCount,
              bounds_mm: measuredBounds(cad.result.measurements, Object.keys(compiled.stage.job.parts)),
              bounds_source: 'occt_mesh',
              declared_bounds_mm: compiled.envelope_mm,
              design_sha256: cad.result.design_sha256 ?? null,
              assembly_steps: compiled.stage.path.steps.length,
              blockers: evaluation.blockers,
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
              step_solids: geomSummary.step_solids,
              step_sha256: stepSha,
              glb_sha256: glbSha,
              outcome: geomSummary.status
            })

            return {
              ok: true,
              tool: 'construct_geometry',
              candidate_id,
              geometry: geomSummary,
              head_revision: head.doc.revision
            }
          }
        )
      })
    },

    // 5. update_parameter (mutates exploration candidate only; marks checks stale)
    async update_parameter({
      project_id,
      candidate_id,
      request_id,
      expected_revision,
      expected_revision_sha256,
      expected_draft_seq = null, expected_draft_digest = null,
      changes,
      user_confirmed = false,
      actor = 'user'
    }) {
      assertPolicy('update_parameter')
      if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) {
        throw new Error('PARAMETER_CHANGES_REQUIRED')
      }
      const allowed = new Set(Object.keys(DEFAULT_STEPPED_PARAMS))
      for (const k of Object.keys(changes)) {
        if (!allowed.has(k)) throw new Error(`UNSUPPORTED_PARAMETER ${k}`)
      }
      return locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        return checkOrRecordIdempotency(
          head,
          'update_parameter',
          request_id,
          { project_id, candidate_id, expected_draft_seq, expected_draft_digest, changes, user_confirmed, actor },
          async () => {
            const candidate = await loadCandidate(head, candidate_id)
            await checkDraftVersion(head, candidate, expected_draft_seq, expected_draft_digest)
            const before = structuredClone(candidate.parameters)
            const nextParams = { ...before, ...changes }
            // Validate immediately by compiling real parametric recipe
            const compiled = compileSteppedBookcaseRecipe(nextParams, {
              basisTag: `U-${candidate.candidate_id.slice(-6)}`
            })
            // Enforce user-pinned envelope constraints (e.g. overall_width_mm <= 960 mm) without mutating candidate
            const pinW = candidate.pinned_parameters?.overall_width_mm
            const dims = compiled.envelope_mm ?? compiled.summary?.envelope_mm ?? []
            if (pinW?.locked && pinW.max != null && dims[0] > Number(pinW.max) + 1e-3) {
              const maxW = Number(pinW.max)
              const tMm = Number(nextParams.thickness_mm ?? 18)
              const feasibleBayW = Math.floor((maxW - 4 * tMm) / 3)
              const alternatives = []
              if (feasibleBayW >= 180) {
                alternatives.push({
                  description: `Reduce bay_width_mm from ${nextParams.bay_width_mm} mm to ${feasibleBayW} mm to keep overall_width_mm <= ${maxW} mm with thickness_mm=${tMm} mm`,
                  changes: { ...changes, bay_width_mm: feasibleBayW },
                  resulting_overall_width_mm: +(3 * feasibleBayW + 4 * tMm).toFixed(3)
                })
              }
              alternatives.push({
                description: `Keep current thickness_mm=${before.thickness_mm} mm (overall_width_mm=${+(3 * before.bay_width_mm + 4 * before.thickness_mm).toFixed(3)} mm)`,
                changes: { thickness_mm: before.thickness_mm },
                resulting_overall_width_mm: +(3 * before.bay_width_mm + 4 * before.thickness_mm).toFixed(3)
              })
              return {
                ok: false,
                blocked: true,
                tool: 'update_parameter',
                error: 'PINNED_PARAMETER_VIOLATION',
                parameter: 'overall_width_mm',
                pinned_limit_mm: maxW,
                measured_overall_width_mm: dims[0],
                overflow_mm: +(dims[0] - maxW).toFixed(3),
                reason: `Requested change expands overall_width_mm to ${dims[0]} mm, exceeding locked max ${maxW} mm by ${+(dims[0] - maxW).toFixed(3)} mm. Candidate preserved without mutating bay_width_mm.`,
                feasible_alternatives: alternatives,
                preserved_parameters: before,
                head_revision: head.doc.revision
              }
            }
            const pinH = candidate.pinned_parameters?.overall_height_mm
            if (pinH?.locked && pinH.max != null && dims[2] > Number(pinH.max) + 1e-3) {
              const maxH = Number(pinH.max)
              return {
                ok: false,
                blocked: true,
                tool: 'update_parameter',
                error: 'PINNED_PARAMETER_VIOLATION',
                parameter: 'overall_height_mm',
                pinned_limit_mm: maxH,
                measured_overall_height_mm: dims[2],
                overflow_mm: +(dims[2] - maxH).toFixed(3),
                reason: `Requested change expands overall_height_mm to ${dims[2]} mm, exceeding locked max ${maxH} mm. Candidate preserved.`,
                preserved_parameters: before,
                head_revision: head.doc.revision
              }
            }
            candidate.parameters = nextParams
            candidate.compiled_summary = compiled.summary
            candidate.checks_stale = true
            candidate.pending_proposal = null
            candidate.status = 'EXPLORING'
            candidate.draft_seq = Number(candidate.draft_seq ?? 0) + 1
            candidate.draft_digest = computeDraftDigest(candidate)
            candidate.updated_at = nowIso()
            await saveCandidate(head, candidate)

            // If explicitly confirmed by user, update structured ProductIntent fields cleanly
            if (user_confirmed) {
              const intent = await loadIntent(head)
              if (intent) {
                for (const [k, v] of Object.entries(changes)) {
                  if (intent.fields[k]) {
                    intent.fields[k] = confirmIntentField(intent.fields[k], {
                      value: v,
                      actor,
                      source: 'update_parameter'
                    })
                  }
                }
                intent.intent_version += 1
                intent.updated_at = nowIso()
                await saveIntent(head, intent)
              }
            }

            await appendWorkLoopEntry(head, {
              stage: 'Evolve',
              tool: 'update_parameter',
              request_id,
              candidate_id,
              changed_keys: Object.keys(changes),
              outcome: 'CANDIDATE_UPDATED_CHECKS_STALE'
            })

            return {
              ok: true,
              tool: 'update_parameter',
              candidate_id,
              before,
              after: nextParams,
              compiled_summary: compiled.summary,
              checks_stale: true,
              head_revision: head.doc.revision
            }
          }
        )
      })
    },

    // 6. assign_material (validated against real supply_catalog.json)
    async assign_material({
      project_id,
      candidate_id,
      request_id,
      expected_revision,
      expected_revision_sha256,
      expected_draft_seq = null, expected_draft_digest = null,
      material_id,
      finish = 'CLEAR-MATTE',
      part_scope = 'all'
    }) {
      assertPolicy('assign_material')
      const mat = getCatalogMaterial(material_id)
      return locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        return checkOrRecordIdempotency(
          head,
          'assign_material',
          request_id,
          { project_id, candidate_id, expected_draft_seq, expected_draft_digest, material_id, finish, part_scope },
          async () => {
            const candidate = await loadCandidate(head, candidate_id)
            await checkDraftVersion(head, candidate, expected_draft_seq, expected_draft_digest)
            const beforeMaterial = candidate.material_assignments?.default_material_id ?? null
            const beforeParams = structuredClone(candidate.parameters)
            const nextParams = { ...beforeParams, material_id: mat.id, thickness_mm: mat.thickness_mm }
            const compiled = compileSteppedBookcaseRecipe(nextParams, {
              basisTag: `M-${mat.id.slice(-6)}`
            })
            const pinW = candidate.pinned_parameters?.overall_width_mm
            const dims = compiled.envelope_mm ?? compiled.summary?.envelope_mm ?? []
            if (pinW?.locked && pinW.max != null && dims[0] > Number(pinW.max) + 1e-3) {
              const maxW = Number(pinW.max)
              const tMm = Number(mat.thickness_mm)
              const feasibleBayW = Math.floor((maxW - 4 * tMm) / 3)
              const alternatives = feasibleBayW >= 180
                ? [{
                    description: `Explicitly confirm reducing bay_width_mm from ${beforeParams.bay_width_mm} mm to ${feasibleBayW} mm to fit ${mat.id} (${tMm} mm) within ${maxW} mm`,
                    changes: { material_id: mat.id, thickness_mm: tMm, bay_width_mm: feasibleBayW },
                    resulting_overall_width_mm: +(3 * feasibleBayW + 4 * tMm).toFixed(3)
                  }]
                : []
              return {
                ok: false,
                blocked: true,
                tool: 'assign_material',
                error: 'PINNED_PARAMETER_VIOLATION',
                parameter: 'overall_width_mm',
                pinned_limit_mm: maxW,
                measured_overall_width_mm: dims[0],
                overflow_mm: +(dims[0] - maxW).toFixed(3),
                reason: `Material ${mat.id} (${tMm} mm) expands overall_width_mm to ${dims[0]} mm, exceeding locked max ${maxW} mm. Candidate preserved.`,
                feasible_alternatives: alternatives,
                preserved_parameters: beforeParams,
                head_revision: head.doc.revision
              }
            }
            candidate.parameters.material_id = mat.id
            candidate.parameters.thickness_mm = mat.thickness_mm
            candidate.material_assignments = {
              default_material_id: mat.id,
              manufacturer: mat.manufacturer,
              specification: mat.specification,
              thickness_mm: mat.thickness_mm,
              min_thickness_mm: mat.min_thickness_mm,
              max_thickness_mm: mat.max_thickness_mm,
              density_kg_m3: mat.density_kg_m3,
              elastic_modulus_MPa: mat.elastic_modulus_MPa,
              finish,
              part_scope,
              source: mat.source
            }
            candidate.compiled_summary = compiled.summary
            candidate.checks_stale = true
            candidate.pending_proposal = null
            candidate.status = 'EXPLORING'
            candidate.draft_seq = Number(candidate.draft_seq ?? 0) + 1
            candidate.draft_digest = computeDraftDigest(candidate)
            candidate.updated_at = nowIso()
            await saveCandidate(head, candidate)

            await appendWorkLoopEntry(head, {
              stage: 'Construct',
              tool: 'assign_material',
              request_id,
              candidate_id,
              before_material: beforeMaterial,
              after_material: mat.id,
              outcome: 'MATERIAL_ASSIGNED_CHECKS_STALE'
            })

            return {
              ok: true,
              tool: 'assign_material',
              candidate_id,
              draft_seq: candidate.draft_seq, draft_digest: candidate.draft_digest,
              material_assignments: candidate.material_assignments,
              compiled_summary: compiled.summary,
              checks_stale: true
            }
          }
        )
      })
    },

    // 7. inspect_part (real part inspection from committed revision OR active candidate)
    async inspect_part({ project_id, part_id, candidate_id = null }) {
      assertPolicy('inspect_part')
      if (typeof part_id !== 'string' || !part_id.trim()) throw new Error('PART_ID_REQUIRED')
      return locked(runsRoot, project_id, async head => {
        if (candidate_id) {
          const candidate = await loadCandidate(head, candidate_id)
          const compiled = compileSteppedBookcaseRecipe(candidate.parameters)
          const stock = compiled.stage.job.parts[part_id]
          if (!stock) throw new Error(`PART_NOT_FOUND ${part_id}`)
          const connectedJoints = compiled.stage.interfaces.filter(j => j.parts.includes(part_id))
          return {
            ok: true,
            tool: 'inspect_part',
            source: 'active_candidate',
            candidate_id,
            part: {
              id: part_id,
              role: stock.role,
              material: stock.material,
              origin_mm: stock.origin_mm,
              size_mm: stock.size_mm,
              outline_points: stock.profile?.points_mm?.length ?? 0,
              drill_count: stock.drills?.length ?? 0,
              connected_joints: connectedJoints.map(j => ({
                id: j.id,
                method: j.method,
                parts: j.parts,
                axial_reserve_mm: j.axial_reserve_mm
              }))
            }
          }
        }
        const info = await detail(head, {
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head ?? '',
          reply: `part ${part_id}`
        })
        return {
          ok: true,
          tool: 'inspect_part',
          source: 'committed_revision',
          revision: head.doc.revision,
          revision_sha256: head.doc.head,
          part: info
        }
      })
    },

    // 8. render_view (real observe.mjs software rasterizer + optional live loopback workspace URL -> ProductVisualInterface)
    async render_view({
      project_id,
      part_id = null,
      view_preset = 'isometric',
      start_workspace = false,
      expected_revision,
      expected_revision_sha256
    }) {
      assertPolicy('render_view')
      return locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        if (!head.doc.head) throw new Error('NO_COMMITTED_REVISION_TO_RENDER')
        const viewResult = await observe(head, {
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head,
          observation: { operation: 'view', render: true }
        })
        const { item } = await pinned(head, {
          project_id,
          expected_revision: head.doc.revision,
          expected_revision_sha256: head.doc.head
        })
        const glbBytes = await bytesAt(item, 'outputs/model.glb')
        const glbMeshes = meshes(glbBytes)
        const triangleCount = Object.values(glbMeshes).reduce((acc, arr) => acc + arr.length / 9, 0)
        const glbSha = sha256(glbBytes)
        const firstImage = viewResult.images?.[0] ?? null
        const imgSha = firstImage?.sha256 ?? null
        const wsUrl = start_workspace ? await ensureLiveWorkspaceUrl() : activeWorkspaceUrl

        const meta = await loadMeta(head)
        const activeCand = meta.active_candidate_id
          ? await loadCandidate(head, meta.active_candidate_id).catch(() => null)
          : null

        const visual = buildVisualInterfaceState({
          product_id: project_id,
          revision_id: {
            revision: head.doc.revision,
            revision_sha256: head.doc.head,
            scope: 'committed_revision'
          },
          part_id,
          material_id: activeCand?.material_assignments?.default_material_id ?? null,
          selected_region: part_id
            ? {
                kind: 'PART',
                part_id,
                expires_with_revision_sha256: head.doc.head
              }
            : null,
          camera_state: {
            projection: 'orthographic',
            view_preset
          },
          visual_representation: {
            backend: wsUrl ? 'legacy_threejs_workspace+observe_zbuffer' : 'observe_zbuffer_cpu_rasterizer',
            scene_digest: sha256(`${head.doc.head}:${glbSha}`),
            glb_sha256: glbSha,
            part_count: Object.keys(glbMeshes).length,
            triangle_count: triangleCount,
            bounds_mm: viewResult.bounds_mm ?? null,
            render_image_sha256: imgSha,
            render_mime: firstImage?.mimeType ?? null,
            workspace_url: wsUrl
          }
        })

        await saveVisualState(head, visual)
        await appendWorkLoopEntry(head, {
          stage: 'Observe',
          tool: 'render_view',
          revision: head.doc.revision,
          glb_sha256: glbSha,
          render_image_sha256: imgSha,
          workspace_url: wsUrl,
          outcome: 'RENDERED'
        })

        return {
          ok: true,
          tool: 'render_view',
          visual_interface: visual,
          has_rendered_png: Boolean(imgSha),
          workspace_url: wsUrl
        }
      })
    },

    // 9. run_geometry_check (real OCCT WASM solid check + exact drilled volume + assembly insertion)
    async run_geometry_check({
      project_id,
      candidate_id,
      request_id,
      expected_revision,
      expected_revision_sha256
    }) {
      assertPolicy('run_geometry_check')
      const res = await tools.construct_geometry({
        project_id,
        candidate_id,
        request_id,
        expected_revision,
        expected_revision_sha256
      })
      return {
        ok: true,
        tool: 'run_geometry_check',
        candidate_id,
        verdict: res.geometry.status,
        geometry: res.geometry
      }
    },

    // 10. run_engineering_check (real shelf_beam + floor_equilibrium + optional revision-bound i2p_record)
    async run_engineering_check({
      project_id,
      candidate_id = null,
      request_id,
      expected_revision,
      expected_revision_sha256,
      persist_revision_evidence = false
    }) {
      assertPolicy('run_engineering_check')
      const pre = await locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        return checkOrRecordIdempotency(
          head,
          'run_engineering_check',
          request_id,
          { project_id, candidate_id, persist_revision_evidence, rev: head.doc.revision },
          async () => {
            const intent = await loadIntent(head)
            const candidate = candidate_id
              ? await loadCandidate(head, candidate_id)
              : (await listCandidates(head)).at(-1)
            if (!candidate) throw new Error('NO_CANDIDATE_FOR_ENGINEERING_CHECK')

            const compiled = compileSteppedBookcaseRecipe(candidate.parameters, {
              basisTag: `E-${candidate.candidate_id.slice(-6)}`
            })
            const cad = await buildCadArtifacts('profile.design', compiled.stage.job, null, true)
            const evaluated = evaluateProfiles(compiled.stage, compiled.inputs, compiled.fabrication, cad)

            const loadConfirmed = ['USER_STATED', 'USER_CONFIRMED'].includes(intent?.fields?.shelf_load_N?.status)
            const deflConfirmed = ['USER_STATED', 'USER_CONFIRMED'].includes(intent?.fields?.deflection_limit_mm?.status)

            const checks = []
            for (const cell of compiled.stage.cells) {
              const beamReceipt = compute('engineering.shelf_beam', cell.args)
              const deflMm = beamReceipt.result.max_deflection_mm
              const limitMm = compiled.fabrication.deflection_limit_mm
              const exceeds = deflMm > limitMm
              const status = exceeds
                ? 'FAIL'
                : loadConfirmed && deflConfirmed
                  ? 'PASS'
                  : 'INCOMPLETE'
              checks.push({
                check_id: `SHELF_BEAM_${cell.id}`,
                target: cell.id,
                algorithm: beamReceipt.algorithm,
                status,
                max_deflection_mm: deflMm,
                limit_mm: limitMm,
                span_mm: cell.span,
                clear_height_mm: cell.height,
                assumptions_unconfirmed: !loadConfirmed || !deflConfirmed
                  ? [
                      ...(!loadConfirmed ? ['shelf_load_N'] : []),
                      ...(!deflConfirmed ? ['deflection_limit_mm'] : [])
                    ]
                  : [],
                input_sha256: beamReceipt.input_sha256,
                result_sha256: beamReceipt.result_sha256,
                implementation_sha256: beamReceipt.backend.implementation_sha256
              })
            }

            const floorCases = evaluated.drawing.floor
            const floorFail = Object.entries(floorCases).filter(([, c]) => c.status !== 'WITHIN_ASSUMPTIONS')
            checks.push({
              check_id: 'FLOOR_EQUILIBRIUM',
              target: 'floor',
              algorithm: 'engineering.floor_equilibrium',
              status: floorFail.length ? 'FAIL' : 'PASS',
              load_cases: Object.fromEntries(
                Object.entries(floorCases).map(([k, v]) => [k, { status: v.status, min_edge_mm: v.minimum_edge_distance_mm }])
              ),
              result_sha256: compiled.stage.bindings.find(b => b.target === 'floor')?.result_sha256 ?? null
            })

            candidate.engineering_checks = checks
            candidate.updated_at = nowIso()
            await saveCandidate(head, candidate)

            const overall = checks.some(c => c.status === 'FAIL')
              ? 'FAIL'
              : checks.some(c => c.status === 'INCOMPLETE')
                ? 'INCOMPLETE'
                : 'PASS'

            const worstCell = compiled.stage.cells.reduce((a, b) =>
              b.result.max_deflection_mm > a.result.max_deflection_mm ? b : a
            )

            await appendWorkLoopEntry(head, {
              stage: 'Evaluate',
              tool: 'run_engineering_check',
              request_id,
              candidate_id: candidate.candidate_id,
              overall_status: overall,
              outcome: overall
            })

            return {
              ok: true,
              tool: 'run_engineering_check',
              candidate_id: candidate.candidate_id,
              overall_status: overall,
              checks,
              _evidence_request: persist_revision_evidence && head.doc.head
                ? {
                    project_id,
                    expected_revision: head.doc.revision,
                    expected_revision_sha256: head.doc.head,
                    action: 'save',
                    slot: 'stepped_bay_beam',
                    targets: [worstCell.bottom],
                    method: 'engineering.shelf_beam',
                    inputs: worstCell.args,
                    inputs_origin: {
                      span_mm: 'host_proposal',
                      depth_mm: 'host_proposal',
                      thickness_mm: 'material_catalog',
                      total_load_N: loadConfirmed ? 'user_requirement' : 'assumption',
                      elastic_modulus_MPa: 'material_catalog'
                    },
                    use: 'operating'
                  }
                : null
            }
          }
        )
      })

      // Persist revision-bound evidence outside locked() because journal.mjs:evidence() takes its own SQLite lock
      const recordedSlots = []
      if (!pre.replayed && pre._evidence_request) {
        const slotRes = await evidence(runsRoot, pre._evidence_request)
        if (slotRes?.ok) {
          recordedSlots.push({
            slot: slotRes.record.slot,
            id: slotRes.record.id,
            revision_sha256: slotRes.record.revision_sha256
          })
        }
      }
      const { _evidence_request, ...cleanOut } = pre
      return { ...cleanOut, recorded_evidence_slots: recordedSlots }
    },

    // 11. propose_revision (real two-phase mutate(..., {preview:true}); never advances HEAD)
    async propose_revision({
      project_id,
      candidate_id,
      request_id,
      expected_revision,
      expected_revision_sha256
    }) {
      assertPolicy('propose_revision')
      const prep = await locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        const candidate = await loadCandidate(head, candidate_id)
        const compiled = compileSteppedBookcaseRecipe(candidate.parameters, {
          basisTag: `R${head.doc.revision + 1}`
        })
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
            rebuild: {
              method: compiled.method,
              inputs: compiled.inputs,
              fabrication: compiled.fabrication
            }
          }
        }
      })

      // Call journal.mjs:mutate(..., {preview:true}) outside locked() to avoid nested SQLite lock
      const preview = await mutate(runsRoot, prep.editPayload, null, { preview: true, captureDelivery: captureDelivery(candidate_id) })
      if (!preview.ok) {
        return { ok: false, tool: 'propose_revision', error: preview.error, blockers: preview.blockers }
      }

      return locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, prep.rev, prep.sha)
        return checkOrRecordIdempotency(
          head,
          'propose_revision',
          request_id,
          { project_id, candidate_id, rev: prep.rev, sha: prep.sha },
          async () => {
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
                question: `Approve committing candidate "${candidate.label}" (${candidate.candidate_id}) as formal DesignRevision R${head.doc.revision + 1}?`,
                candidate_id: candidate.candidate_id,
                preview_sha256: preview.preview_sha256,
                invalidated_if_committed: preview.changes?.invalidated ?? ['evidence', 'picks', 'drawings', 'approval'],
                created_at: nowIso()
              })
              await saveDecisions(head, decisions)
            }

            await appendWorkLoopEntry(head, {
              stage: 'Plan',
              tool: 'propose_revision',
              request_id,
              candidate_id,
              preview_sha256: preview.preview_sha256,
              head_revision: head.doc.revision,
              outcome: 'PROPOSAL_READY_AWAITING_APPROVAL'
            })

            return {
              ok: true,
              tool: 'propose_revision',
              candidate_id,
              preview_sha256: preview.preview_sha256,
              decision_id: decisionId,
              changes: preview.changes,
              blockers: preview.blockers,
              head_revision: head.doc.revision
            }
          }
        )
      })
    },

    // 12. commit_revision (HUMAN_APPROVAL_REQUIRED; writes real immutable DesignRevision via mutate)
    async commit_revision({
      project_id,
      candidate_id,
      request_id,
      expected_revision,
      expected_revision_sha256,
      preview_sha256,
      authorization
    }) {
      assertPolicy('commit_revision', authorization)
      if (typeof preview_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(preview_sha256)) {
        throw new Error('PREVIEW_SHA256_REQUIRED')
      }

      const prep = await locked(runsRoot, project_id, async head => {
        assertExpectedRevision(head, expected_revision, expected_revision_sha256)
        const candidate = await loadCandidate(head, candidate_id)
        const prop = candidate.pending_proposal
        if (!prop || prop.preview_sha256 !== preview_sha256) {
          throw new Error('STALE_OR_MISSING_PROPOSAL')
        }
        const compiled = compileSteppedBookcaseRecipe(candidate.parameters, {
          basisTag: `R${head.doc.revision + 1}`
        })
        return {
          editPayload: {
            request_id: prop.commit_request_id,
            project_id,
            expected_revision: prop.expected_revision,
            expected_revision_sha256: prop.expected_revision_sha256,
            rebuild: {
              method: compiled.method,
              inputs: compiled.inputs,
              fabrication: compiled.fabrication
            }
          }
        }
      })

      // Commit immutable DesignRevision outside locked() because mutate() acquires its own SQLite lock
      const committed = await mutate(runsRoot, prep.editPayload, null, { previewHash: preview_sha256, captureDelivery: captureDelivery(candidate_id, authorization, preview_sha256) })
      if (!committed.ok) {
        return { ok: false, tool: 'commit_revision', error: committed.error, blockers: committed.blockers }
      }

      return locked(runsRoot, project_id, async newHead => {
        return checkOrRecordIdempotency(
          newHead,
          'commit_revision',
          request_id,
          { project_id, candidate_id, preview_sha256, expected_revision, expected_revision_sha256 },
          async () => {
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
                d.status = 'ANSWERED'
                d.answered_at = nowIso()
              }
            }
            decisions.records.push({
              record_id: `APR-${randomUUID().slice(0, 8)}`,
              kind: 'APPROVAL_RECORD',
              decision_ref: authorization.decision_ref,
              actor: authorization.actor,
              approved: true,
              note: authorization.note ?? 'Approved formal revision commit',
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
              invalidated: history[0]?.row?.changes?.invalidated ?? ['evidence', 'picks', 'drawings', 'approval'],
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
          }
        )
      })
    }
  }

  return {
    tools,
    list: () => Object.keys(tools).map(name => ({ name, autonomy: AUTONOMY_POLICY[name] })),
    ensureLiveWorkspaceUrl,
    closeWorkspace
  }
}
