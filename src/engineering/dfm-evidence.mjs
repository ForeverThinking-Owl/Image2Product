import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveCanonicalMaterialRecord } from './processes.mjs'

export const DFM_EVIDENCE_SCHEMA = 'i2p-dfm-evidence-slot/1.0'
export const DFM_METHOD_VERSION = 'dfm-engine/1.2'
export const dfmMethodVersion = process => process === 'sheet_metal' ? 'dfm-engine/1.3' : DFM_METHOD_VERSION

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}'
}

const hashVal = v => createHash('sha256').update(canonicalStringify(v ?? null)).digest('hex').slice(0, 16)

export function dfmInputFingerprint(spec) {
  const { appearance_color_hex, ...material } = spec.canonical_material ?? {}
  return createHash('sha256').update(canonicalStringify([dfmMethodVersion(spec.process_id), {...spec, canonical_material: material}])).digest('hex')
}

// Derive open risks from current evidence. A rerun, study or candidate switch
// must never leave a second, independent queue of decisions to reconcile.
export function dfmRiskDecisions(records) {
  const decisions = new Map()
  for (const r of records) {
    if (r.validity !== 'VALID' || r.result?.status !== 'FAIL' || r.revision_id?.startsWith('study:')) continue
    const { part_id, process_id, revision_id, input_fingerprint } = r
    if (!decisions.has(input_fingerprint)) decisions.set(input_fingerprint, {
      decision_id: 'DEC_DFM_' + input_fingerprint, kind: 'DFM_RISK_MITIGATION_APPROVAL',
      status: 'OPEN', part_id, process_id, revision_id, input_fingerprint,
      check_ids: [], created_at: r.recorded_at
    })
    decisions.get(input_fingerprint).check_ids.push(r.check_id)
  }
  return [...decisions.values()]
}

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
    ? canonicalStringify([cm.base_alloy, cm.temper, cm.surface_treatment, cm.coating_thickness_um])
    : (partSpec?.material_id ?? null)
  return {
    geometry_sha256: partSpec?.geometry_ref ?? null,
    material_id: engineeringMaterialKey,
    raw_material_id: partSpec?.material_id ?? null,
    base_alloy: cm?.base_alloy ?? null,
    temper: cm?.temper ?? 'UNKNOWN',
    surface_treatment: cm?.surface_treatment ?? null,
    coating_thickness_um: cm?.coating_thickness_um ?? null,
    dfm_method_version: dfmMethodVersion(partSpec?.process_id),
    process_id: partSpec?.process_id ?? null,
    pull_direction: hashVal(mc.pull_direction ?? null),
    build_direction: hashVal(mc.build_direction ?? null),
    extrusion_axis: hashVal(mc.extrusion_axis ?? null),
    surface_texture_class: mc.surface_texture_class ?? null,
    texture_depth_mm: mc.texture_depth_mm ?? null,
    nominal_wall_mm: mc.nominal_wall_mm ?? null,
    cosmetic_class_a: Boolean(mc.cosmetic_class_a),
    include_cae_candidates: Boolean(mc.include_cae_candidates),
    rib_specs: hashVal(mc.rib_specs ?? []),
    boss_specs: hashVal(mc.boss_specs ?? []),
    setup_directions: hashVal(mc.setup_directions ?? [[0, 0, 1]]),
    min_tool_diameter_mm: mc.min_tool_diameter_mm ?? null,
    pockets: hashVal(mc.pockets ?? []),
    sheet_thickness_mm: mc.sheet_thickness_mm ?? null,
    sheet_thickness_tolerance_mm: mc.sheet_thickness_tolerance_mm ?? null,
    k_factor: mc.k_factor ?? null,
    bends: hashVal(mc.bends ?? []),
    flanges: hashVal(mc.flanges ?? []),
    holes_near_bends: hashVal(mc.holes_near_bends ?? []),
    hollow_void_count: mc.hollow_void_count ?? 0,
    tongue_features: hashVal(mc.tongue_features ?? []),
    deflection_limit_mm: mc.deflection_limit_mm ?? null
  }
}

const slotKey=r=>createHash('sha256').update(JSON.stringify(
  [r.product_id,r.revision_id,r.part_id,r.process_id,r.check_id])).digest('hex')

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
 * Persist every DFM check result independently under .imagine2product/ai-native/dfm-evidence/.
 */
export async function savePartDfmEvidence(baseDir, partSpec, dfmReport, inputFingerprint=dfmInputFingerprint(partSpec)) {
  const {checks,...summary}=dfmReport
  const dir = dfmEvidenceDir(baseDir)
  await mkdir(dir, { recursive: true })
  const channels = buildPartInputChannels(partSpec)
  const saved = []
  const recordedAt = new Date().toISOString()

  for (const check of checks) {
    const depKeys = check.dependency_keys
    const boundInputs = { dfm_method_version: channels.dfm_method_version }
    for (const key of depKeys) boundInputs[key] = channels[key] ?? null
    const record = {
      schema: DFM_EVIDENCE_SCHEMA,
      material_id:partSpec.material_id,
      input_fingerprint:inputFingerprint,
      report_summary:summary,
      report_size:checks.length,
      report_index:saved.length,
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
    const file = join(dir,slotKey(record)+'.json')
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
  const records = new Map()
  for (const f of files.filter(x => x.endsWith('.json')).sort()) {
    try {
      const raw = JSON.parse(await readFile(join(dir, f), 'utf8'))
      const key=slotKey(raw)
      if(!records.has(key)||raw.recorded_at>records.get(key).recorded_at)records.set(key,raw)
    } catch {
      // ignore corrupted partial file
    }
  }
  // Conditional checks can disappear. Supersede their old slots only once
  // the replacement report is complete, without deleting the evidence.
  const reports = Object.groupBy(records.values(), r =>
    JSON.stringify([r.product_id,r.revision_id,r.part_id,r.process_id]))
  return Object.values(reports).flatMap(rows => {
    const latest = rows.reduce((a,b) => a.recorded_at > b.recorded_at ? a : b)
    const current = rows.filter(r => r.input_fingerprint === latest.input_fingerprint)
    return current.length === latest.report_size ? current : rows
  })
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
    for (const key of ['product_id','revision_id','process_id']) {
      if (rec[key]!==currentSpec[key]) changedKeys.push(key)
    }
    if (rec.result?.geometry_ref!==currentSpec.geometry_ref) changedKeys.push('geometry_ref')

    for (const key of ['dfm_method_version', ...(rec.dependency_keys ?? [])]) {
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

export function buildDfmRiskSummary(dfmReport) {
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
    limitations: c.limitations ?? [],
    evidence_ref: c.evidence_ref
  }))

  return {
    part_id: dfmReport?.part_id ?? null,
    process_id: dfmReport?.process_id ?? null,
    overall_status: dfmReport?.overall_status ?? 'UNKNOWN',
    blocker_count: failing.length,
    warning_count: warnings.length,
    unknown_count: unknowns.length,
    requires_human_confirmation: failing.length > 0,
    risk_explanations,
    missing_parameters: [...new Set(unknowns.flatMap(u => u.missing_parameters ?? []))]
  }
}
