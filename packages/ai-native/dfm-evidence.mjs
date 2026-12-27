// Independent Per-Check DFM Evidence Store & Selective Invalidation Engine (M1).
// Strict architectural rules:
// - NO single linear global DFM state machine.
// - Each check result is stored independently per (part_id, check_id) bound to
//   product_id, revision_id, geometry_ref, material_id, process_id, and check method.
// - When geometry or material/process inputs change, ONLY checks whose declared
//   dependency_keys changed become STALE; unaffected checks remain VALID!
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveCanonicalMaterialRecord } from './manufacturing-profiles.mjs'

export const DFM_EVIDENCE_SCHEMA = 'i2p-dfm-evidence-slot/1.0'
export const DFM_METHOD_VERSION = 'dfm-engine/1.1'

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}'
}

const hashVal = v => createHash('sha256').update(canonicalStringify(v ?? null)).digest('hex').slice(0, 16)

/**
 * Extract channel-decomposed input fingerprints for a PartManufacturingSpec so each DFM
 * check can track ONLY the exact input channels it depends on.
 */
export function buildPartInputChannels(partSpec) {
  const mc = partSpec?.manufacturing_constraints ?? {}
  const cm = (partSpec?.canonical_material && partSpec.canonical_material.material_id === partSpec.material_id)
    ? partSpec.canonical_material
    : (partSpec?.material_id ? resolveCanonicalMaterialRecord(partSpec.material_id, { process_id: partSpec?.process_id }) : null)
  // Engineering material identity deliberately excludes pure display color_hex so
  // appearance-only color edits do NOT falsely invalidate mechanical/CNC DFM evidence,
  // while base alloy, temper, and coating thickness changes DO invalidate affected checks.
  const engineeringMaterialKey = cm
    ? `${cm.base_alloy ?? partSpec?.material_id ?? ''}|temper:${cm.temper ?? 'UNKNOWN'}|coat_um:${cm.coating_thickness_um ?? 0}`
    : (partSpec?.material_id ?? null)
  return {
    geometry_sha256: partSpec?.geometry_ref ?? null,
    material_id: engineeringMaterialKey,
    raw_material_id: partSpec?.material_id ?? null,
    base_alloy: cm?.base_alloy ?? null,
    temper: cm?.temper ?? 'UNKNOWN',
    surface_treatment: cm?.surface_treatment ?? 'NONE',
    coating_thickness_um: cm?.coating_thickness_um ?? 0,
    dfm_method_version: DFM_METHOD_VERSION,
    process_id: partSpec?.process_id ?? null,
    pull_direction: hashVal(mc.pull_direction ?? null),
    build_direction: hashVal(mc.build_direction ?? null),
    extrusion_axis: hashVal(mc.extrusion_axis ?? null),
    surface_texture_class: mc.surface_texture_class ?? null,
    texture_depth_mm: mc.texture_depth_mm ?? 0,
    rib_specs: hashVal(mc.rib_specs ?? []),
    boss_specs: hashVal(mc.boss_specs ?? []),
    setup_directions: hashVal(mc.setup_directions ?? [[0, 0, 1]]),
    min_tool_diameter_mm: mc.min_tool_diameter_mm ?? null,
    pockets: hashVal(mc.pockets ?? []),
    sheet_thickness_mm: mc.sheet_thickness_mm ?? null,
    bends: hashVal(mc.bends ?? []),
    flanges: hashVal(mc.flanges ?? []),
    holes_near_bends: hashVal(mc.holes_near_bends ?? []),
    hollow_void_count: mc.hollow_void_count ?? 0,
    tongue_features: hashVal(mc.tongue_features ?? []),
    shelf_load_N: mc.shelf_load_N ?? null,
    deflection_limit_mm: mc.deflection_limit_mm ?? null
  }
}

function safeFileSegment(s) {
  return String(s ?? 'unknown').replace(/[^A-Za-z0-9._-]/g, '_')
}

export function dfmEvidenceDir(baseDir) {
  return join(baseDir, 'ai-native', 'dfm-evidence')
}

async function atomicWriteJson(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
  try {
    await rename(tmp, file)
  } catch (err) {
    await unlink(tmp).catch(() => {})
    throw err
  }
}

/**
 * Persist every DFM check result independently under .image2product/ai-native/dfm-evidence/.
 */
export async function savePartDfmEvidence(baseDir, partSpec, dfmReport) {
  const dir = dfmEvidenceDir(baseDir)
  await mkdir(dir, { recursive: true })
  const channels = buildPartInputChannels(partSpec)
  const saved = []
  const recordedAt = new Date().toISOString()

  for (const check of dfmReport.checks ?? []) {
    const depKeys = check.dependency_keys?.length ? check.dependency_keys : ['geometry_sha256', 'material_id', 'process_id']
    const boundInputs = {}
    for (const key of depKeys) boundInputs[key] = channels[key] ?? null
    const record = {
      schema: DFM_EVIDENCE_SCHEMA,
      evidence_ref: check.evidence_ref,
      product_id: check.product_id,
      revision_id: check.revision_id,
      part_id: check.part_id,
      process_id: check.process_id,
      check_id: check.check_id,
      dependency_keys: depKeys,
      bound_inputs: boundInputs,
      result: check,
      recorded_at: recordedAt
    }
    const prefix=check.revision_id?.startsWith('study:') ? 'study.' : ''
    const file = join(dir, `${prefix}${safeFileSegment(check.part_id)}--${safeFileSegment(check.check_id)}.json`)
    await atomicWriteJson(file, record)
    saved.push(record)
  }
  return saved
}

/**
 * Load all stored independent per-check DFM evidence records for a project.
 */
export async function loadAllDfmEvidence(baseDir) {
  const dir = dfmEvidenceDir(baseDir)
  let files = []
  try {
    files = await readdir(dir)
  } catch (err) {
    if (err.code === 'ENOENT') return []
    throw err
  }
  const records = []
  for (const f of files.filter(x => x.endsWith('.json')).sort()) {
    try {
      const raw = JSON.parse(await readFile(join(dir, f), 'utf8'))
      records.push(raw)
    } catch {
      // ignore corrupted partial file
    }
  }
  return records
}

/**
 * Selective per-check invalidation evaluator:
 * Compares each stored check's `bound_inputs` ONLY against its own `dependency_keys`
 * in the current part specs. Returns each record tagged as `VALID` or `STALE` with
 * the exact list of `changed_keys` that invalidated it!
 */
export function evaluateSelectiveEvidenceValidity(records, currentPartSpecsById) {
  const evaluated = []
  for (const rec of records) {
    const currentSpec = currentPartSpecsById?.[rec.part_id] ?? null
    if (!currentSpec) {
      evaluated.push({
        ...rec,
        validity: 'STALE',
        changed_keys: ['part_removed_or_unloaded']
      })
      continue
    }
    const currentChannels = buildPartInputChannels(currentSpec)
    const changedKeys = []
    for (const key of rec.dependency_keys ?? []) {
      const beforeVal = rec.bound_inputs?.[key] ?? null
      const afterVal = currentChannels[key] ?? null
      if (canonicalStringify(beforeVal) !== canonicalStringify(afterVal)) {
        changedKeys.push(key)
      }
    }
    evaluated.push({
      ...rec,
      validity: changedKeys.length === 0 ? 'VALID' : 'STALE',
      changed_keys: changedKeys
    })
  }
  return {
    total: evaluated.length,
    valid_count: evaluated.filter(e => e.validity === 'VALID').length,
    stale_count: evaluated.filter(e => e.validity === 'STALE').length,
    stale_check_ids: evaluated.filter(e => e.validity === 'STALE').map(e => `${e.part_id}:${e.check_id}`),
    valid_check_ids: evaluated.filter(e => e.validity === 'VALID').map(e => `${e.part_id}:${e.check_id}`),
    records: evaluated
  }
}

/**
 * Compare DFM risks before and after a product modification (AI-Native Step 7).
 */
export function compareDfmReports(beforeReport, afterReport) {
  const rank = { FAIL: 3, UNKNOWN: 2, WARNING: 1, PASS: 0, NOT_APPLICABLE: 0 }
  const beforeMap = new Map((beforeReport?.checks ?? []).map(c => [c.check_id, c]))
  const afterMap = new Map((afterReport?.checks ?? []).map(c => [c.check_id, c]))
  const allIds = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort()

  const resolved_risks = []
  const new_risks = []
  const improved_checks = []
  const regressed_checks = []
  const unchanged_checks = []

  for (const id of allIds) {
    const b = beforeMap.get(id)
    const a = afterMap.get(id)
    const bStatus = b?.status ?? 'NOT_RUN'
    const aStatus = a?.status ?? 'NOT_RUN'
    const bRank = rank[bStatus] ?? 0
    const aRank = rank[aStatus] ?? 0
    const entry = {
      check_id: id,
      before_status: bStatus,
      after_status: aStatus,
      before_evidence_ref: b?.evidence_ref ?? null,
      after_evidence_ref: a?.evidence_ref ?? null,
      before_measured: b?.measured_value ?? null,
      after_measured: a?.measured_value ?? null
    }
    if (bRank > 0 && aRank === 0) {
      resolved_risks.push(entry)
      improved_checks.push(entry)
    } else if (bRank === 0 && aRank > 0) {
      new_risks.push(entry)
      regressed_checks.push(entry)
    } else if (aRank < bRank) {
      improved_checks.push(entry)
    } else if (aRank > bRank) {
      regressed_checks.push(entry)
    } else {
      unchanged_checks.push(entry)
    }
  }

  return {
    part_id: afterReport?.part_id ?? beforeReport?.part_id ?? null,
    process_id: afterReport?.process_id ?? beforeReport?.process_id ?? null,
    before_overall: beforeReport?.overall_status ?? null,
    after_overall: afterReport?.overall_status ?? null,
    resolved_risks,
    new_risks,
    improved_checks,
    regressed_checks,
    unchanged_checks,
    still_unverified_boundaries: afterReport?.authenticity_summary?.not_verified_levels ?? ['SIMULATED', 'TOOLING_DESIGNED', 'TRIAL_VALIDATED', 'PRODUCTION_VALIDATED']
  }
}

/**
 * Generate structured AI-Native risk explanations and actionable product/process modification
 * proposals from a deterministic DFM report (NEVER invents numbers — cites exact measured values).
 */
export function buildDfmRiskSummaryAndProposals(dfmReport) {
  const failing = (dfmReport?.checks ?? []).filter(c => c.status === 'FAIL')
  const warnings = (dfmReport?.checks ?? []).filter(c => c.status === 'WARNING')
  const unknowns = (dfmReport?.checks ?? []).filter(c => c.status === 'UNKNOWN')

  const risk_explanations = [...failing, ...warnings].map(c => ({
    check_id: c.check_id,
    status: c.status,
    severity: c.severity,
    authenticity_level: c.method?.authenticity_level ?? 'DFM_SUGGESTED',
    knowledge_class: c.method?.knowledge_class ?? 'heuristic',
    measured_value: c.measured_value,
    expected_range: c.expected_range,
    affected_faces: c.affected_faces ?? [],
    recommendations: c.recommendations ?? [],
    limitations: c.limitations ?? [],
    evidence_ref: c.evidence_ref
  }))

  const proposals = []
  for (const c of failing) {
    if (c.check_id === 'dfm.im.undercut') {
      proposals.push({
        proposal_id: `PROP_${c.part_id}_ELIMINATE_UNDERCUT`,
        check_id: c.check_id,
        kind: 'PRODUCT_GEOMETRY_REDESIGN',
        requires_human_confirmation: true,
        summary: 'Relocate undercut feature to parting line or convert to pass-through shutoff to avoid mold slider/lifter tooling.',
        alternative_tooling_option: 'Keep geometry unchanged and add mold side-action slider/lifter (higher tooling complexity).'
      })
    } else if (c.check_id === 'dfm.im.draft_angle') {
      proposals.push({
        proposal_id: `PROP_${c.part_id}_ADD_DRAFT`,
        check_id: c.check_id,
        kind: 'PRODUCT_GEOMETRY_REDESIGN',
        requires_human_confirmation: true,
        summary: `Apply >= ${c.expected_range?.min_draft_deg ?? 1.0} deg draft via OCCT BRepOffsetAPI_DraftAngle along pull direction.`
      })
    } else if (c.check_id === 'dfm.im.wall_thickness') {
      proposals.push({
        proposal_id: `PROP_${c.part_id}_ADJUST_WALL`,
        check_id: c.check_id,
        kind: 'PRODUCT_GEOMETRY_REDESIGN',
        requires_human_confirmation: true,
        summary: `Adjust wall thickness into ${c.expected_range?.min_mm}-${c.expected_range?.max_mm} mm window for ${dfmReport.material_id}.`
      })
    } else {
      proposals.push({
        proposal_id: `PROP_${c.part_id}_${safeFileSegment(c.check_id).toUpperCase()}`,
        check_id: c.check_id,
        kind: 'MANUFACTURING_FIX_CANDIDATE',
        requires_human_confirmation: true,
        summary: c.recommendations?.[0] ?? `Resolve ${c.check_id} failure.`
      })
    }
  }

  return {
    part_id: dfmReport?.part_id ?? null,
    process_id: dfmReport?.process_id ?? null,
    overall_status: dfmReport?.overall_status ?? 'UNKNOWN',
    blocker_count: failing.length,
    warning_count: warnings.length,
    unknown_count: unknowns.length,
    requires_human_confirmation: failing.length > 0,
    risk_explanations,
    modification_proposals: proposals,
    missing_parameters: [...new Set(unknowns.flatMap(u => u.missing_parameters ?? []))]
  }
}
