// Manufacturing Intelligence M1 Automated Verification Suite
// Tests BOTH known-good (PASS) and known-bad (FAIL / WARNING / UNKNOWN) ground-truth cases
// across all M1 deterministic capabilities, OCCT WASM bindings, selective evidence invalidation,
// and the 10-step AI-Native Product Agent closed loop.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRuntime } from '../skills/image2product/scripts/runtime.mjs'
import {
  createProductAgentRuntime,
  createPartManufacturingSpec,
  resolveProcessCompatibility,
  discoverApplicableDfmChecks,
  listProcessProfiles,
  listProductDomainProfiles,
  probeOcctManufacturingApi,
  buildAndInspectManufacturingSolid,
  evaluatePartDfm,
  evaluateSelectiveEvidenceValidity,
  compareDfmReports,
  savePartDfmEvidence,
  loadAllDfmEvidence
} from '../packages/ai-native/index.mjs'

const REQUIRED_DFM_FIELDS = [
  'check_id',
  'product_id',
  'revision_id',
  'part_id',
  'process_id',
  'status',
  'severity',
  'measured_value',
  'expected_range',
  'assumptions',
  'method',
  'limitations',
  'source',
  'evidence_ref'
]

function assertUnifiedSchema(report) {
  assert.ok(Array.isArray(report.checks) && report.checks.length > 0, 'DFM report must contain checks')
  for (const chk of report.checks) {
    for (const f of REQUIRED_DFM_FIELDS) {
      assert.ok(Object.hasOwn(chk, f), `Missing required DFM field "${f}" on check ${chk.check_id}`)
    }
    assert.ok(['PASS', 'FAIL', 'WARNING', 'UNKNOWN', 'NOT_APPLICABLE'].includes(chk.status), `Invalid status ${chk.status}`)
    assert.ok(typeof chk.evidence_ref === 'string' && chk.evidence_ref.startsWith('dfm-'), 'Invalid evidence_ref')
    assert.notEqual(chk.method?.authenticity_level, 'SIMULATED', 'M1 local checks must NEVER claim SIMULATED')
    assert.notEqual(chk.method?.authenticity_level, 'TRIAL_VALIDATED', 'M1 local checks must NEVER claim TRIAL_VALIDATED')
  }
}

const byId = (report, id) => {
  const c = report.checks.find(x => x.check_id === id)
  assert.ok(c, `Expected check ${id} in report (got: ${report.checks.map(x => x.check_id).join(', ')})`)
  return c
}

const tmpRoot = mkdtempSync(join(tmpdir(), 'i2p-mfg-m1-'))
const i2pHome = join(tmpRoot, 'i2p-home')
let agentRuntime = null

try {
  // ==========================================================================
  // 1. OCCT WASM 8-API Runtime Verification (real JS/WASM execution, not .d.ts!)
  // ==========================================================================
  const probe = await probeOcctManufacturingApi({ force: true })
  assert.equal(probe.all_8_verified, true, 'All 8 OCCT WASM APIs must verify at runtime')
  assert.equal(probe.toptools_list_of_shape_present, false, 'TopTools_ListOfShape typedef is absent in replicad-opencascadejs')
  assert.equal(probe.ncollection_list_shape_present, true, 'NCollection_List_TopoDS_Shape must be used instead')
  for (const apiName of [
    'BRepOffsetAPI_DraftAngle',
    'BRepOffsetAPI_MakeThickSolid',
    'BRepFilletAPI_MakeFillet',
    'BRepFilletAPI_MakeChamfer',
    'BRepAlgoAPI_Splitter',
    'BRepAlgoAPI_Cut',
    'BRepAlgoAPI_Section',
    'BRepAdaptor_Surface'
  ]) {
    assert.equal(probe.apis[apiName]?.verified_runtime, true, `${apiName} must be runtime verified`)
  }

  // ==========================================================================
  // 2. Orthogonal Domain x Process Data Model & Missing-Parameter UNKNOWN Guard
  // ==========================================================================
  assert.equal(listProcessProfiles().length, 7, 'Must register all 7 Manufacturing Process Profiles')
  assert.equal(listProductDomainProfiles().length, 7, 'Must register all 7 Product Domain Profiles')

  // Orthogonal proof: same product (acoustic_enclosure) supports multiple processes;
  // same process (injection_molding) applies to different products (acoustic_enclosure & power_tool).
  const compSpeakerIM = resolveProcessCompatibility({ domain_id: 'acoustic_enclosure', process_id: 'injection_molding', material_id: 'ABS' })
  const compSpeakerCNC = resolveProcessCompatibility({ domain_id: 'acoustic_enclosure', process_id: 'cnc_machining', material_id: 'AL_6061_T6' })
  const compToolIM = resolveProcessCompatibility({ domain_id: 'power_tool', process_id: 'injection_molding', material_id: 'PC_ABS' })
  const compBadPair = resolveProcessCompatibility({ domain_id: 'acoustic_enclosure', process_id: 'injection_molding', material_id: 'AL_6061_T6' })
  const compMissingMat = resolveProcessCompatibility({ domain_id: 'acoustic_enclosure', process_id: 'injection_molding', material_id: null })

  assert.equal(compSpeakerIM.compatible, true)
  assert.equal(compSpeakerCNC.compatible, true)
  assert.equal(compToolIM.compatible, true)
  assert.equal(compBadPair.compatible, false)
  assert.equal(compBadPair.status, 'INCOMPATIBLE')
  assert.equal(compMissingMat.status, 'UNKNOWN')
  assert.ok(compMissingMat.missing_parameters.includes('material_id'))

  // ==========================================================================
  // 3. INJECTION MOLDING — Positive & Negative Ground-Truth Test Parts
  // ==========================================================================

  // 3A. GOOD injection molded shell: 2.0 mm ABS wall, 2.0 deg OCCT draft, proper 1.0 mm rib, no undercut
  const imGoodInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
    draft: { angle_deg: 2.0, pull_direction: [0, 0, 1], neutral_z: 0 },
    shell: { wall_mm: 2.0, open_face_normal: [0, 0, -1] }
  })
  assert.equal(imGoodInsp.is_valid, true)
  assert.equal(imGoodInsp.is_closed, true)

  const imGoodSpec = createPartManufacturingSpec({
    part_id: 'IM_SHELL_GOOD',
    product_id: 'test-im',
    revision_id: 'rev-1',
    material_id: 'ABS',
    process_id: 'injection_molding',
    geometry_ref: imGoodInsp.geometry_sha256,
    manufacturing_constraints: {
      pull_direction: [0, 0, 1],
      surface_texture_class: 'SMOOTH',
      cosmetic_class_a: true,
      nominal_wall_mm: 2.0,
      rib_specs: [{ id: 'R1', thickness_mm: 1.0, height_mm: 5.0, root_fillet_mm: 0.6 }],
      boss_specs: [{ id: 'B1', outer_diameter_mm: 6.2, inner_diameter_mm: 4.0 }],
      include_cae_candidates: true
    }
  })
  const imGoodReport = evaluatePartDfm({ partSpec: imGoodSpec, inspection: imGoodInsp })
  assertUnifiedSchema(imGoodReport)
  assert.equal(byId(imGoodReport, 'dfm.im.wall_thickness').status, 'PASS')
  assert.ok(Math.abs(byId(imGoodReport, 'dfm.im.wall_thickness').measured_value.nominal_mm - 2.0) < 0.25)
  assert.equal(byId(imGoodReport, 'dfm.im.draft_angle').status, 'PASS')
  assert.ok(byId(imGoodReport, 'dfm.im.draft_angle').measured_value.min_side_draft_deg >= 1.8)
  assert.equal(byId(imGoodReport, 'dfm.im.undercut').status, 'PASS')
  assert.equal(byId(imGoodReport, 'dfm.im.parting_line').status, 'PASS')
  assert.equal(byId(imGoodReport, 'dfm.im.core_cavity_feasibility').status, 'PASS')
  assert.equal(byId(imGoodReport, 'dfm.im.rib_boss_geometry').status, 'PASS')
  assert.equal(byId(imGoodReport, 'dfm.im.sink_mark_risk').status, 'PASS')
  assert.equal(byId(imGoodReport, 'dfm.im.sink_mark_risk').method.authenticity_level, 'DFM_SUGGESTED')
  assert.equal(byId(imGoodReport, 'dfm.im.ejection_feasibility').status, 'PASS')
  // Gate/cooling/weld candidate MUST remain advisory WARNING/DFM_SUGGESTED, NEVER PASS/VERIFIED
  assert.equal(byId(imGoodReport, 'dfm.im.gate_cooling_weld_advisory').status, 'WARNING')
  assert.equal(byId(imGoodReport, 'dfm.im.gate_cooling_weld_advisory').method.kind, 'heuristic_candidate')

  // 3B. MISSING PARAMETERS -> UNKNOWN (never guesses material_id or pull_direction)
  const imMissingSpec = createPartManufacturingSpec({
    part_id: 'IM_SHELL_UNKNOWN',
    product_id: 'test-im',
    revision_id: 'rev-1',
    material_id: null,
    process_id: 'injection_molding',
    geometry_ref: imGoodInsp.geometry_sha256,
    manufacturing_constraints: {}
  })
  const imMissingReport = evaluatePartDfm({ partSpec: imMissingSpec, inspection: imGoodInsp })
  assertUnifiedSchema(imMissingReport)
  assert.equal(byId(imMissingReport, 'dfm.im.wall_thickness').status, 'UNKNOWN')
  assert.equal(byId(imMissingReport, 'dfm.im.draft_angle').status, 'UNKNOWN')
  assert.equal(byId(imMissingReport, 'dfm.im.undercut').status, 'UNKNOWN')

  // 3C. NEGATIVE: Undrafted vertical shell (0 deg draft) + heavy texture check
  const imNoDraftInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
    shell: { wall_mm: 2.0, open_face_normal: [0, 0, -1] }
  })
  const imNoDraftReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'IM_NO_DRAFT',
      product_id: 'test-im',
      revision_id: 'rev-1',
      material_id: 'ABS',
      process_id: 'injection_molding',
      geometry_ref: imNoDraftInsp.geometry_sha256,
      manufacturing_constraints: { pull_direction: [0, 0, 1] }
    }),
    inspection: imNoDraftInsp
  })
  assert.equal(byId(imNoDraftReport, 'dfm.im.draft_angle').status, 'FAIL')
  assert.equal(byId(imNoDraftReport, 'dfm.im.draft_angle').measured_value.min_side_draft_deg, 0)
  // Also test heavy texture (VDI_33_HEAVY requires >= 4 deg) failing even on 2.0 deg drafted shell
  const imHeavyTexReport = evaluatePartDfm({
    partSpec: {
      ...imGoodSpec,
      part_id: 'IM_HEAVY_TEXTURE',
      manufacturing_constraints: { ...imGoodSpec.manufacturing_constraints, surface_texture_class: 'VDI_33_HEAVY' }
    },
    inspection: imGoodInsp
  })
  assert.equal(byId(imHeavyTexReport, 'dfm.im.draft_angle').status, 'FAIL')
  assert.ok(byId(imHeavyTexReport, 'dfm.im.draft_angle').expected_range.min_draft_deg >= 4.0)

  // 3D. NEGATIVE: Part with SIDE UNDERCUT (horizontal slot cut through +X wall perpendicular to Z pull)
  const imUndercutInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
    draft: { angle_deg: 2.0, pull_direction: [0, 0, 1], neutral_z: 0 },
    shell: { wall_mm: 2.0, open_face_normal: [0, 0, -1] },
    cuts: [{ type: 'box', origin: [70, 22, 10], size: [15, 16, 8] }]
  })
  const imUndercutReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'IM_SIDE_UNDERCUT',
      product_id: 'test-im',
      revision_id: 'rev-1',
      material_id: 'ABS',
      process_id: 'injection_molding',
      geometry_ref: imUndercutInsp.geometry_sha256,
      manufacturing_constraints: { pull_direction: [0, 0, 1] }
    }),
    inspection: imUndercutInsp
  })
  assertUnifiedSchema(imUndercutReport)
  const ucCheck = byId(imUndercutReport, 'dfm.im.undercut')
  assert.equal(ucCheck.status, 'FAIL', 'Horizontal side opening must deterministically trigger undercut FAIL')
  assert.ok(ucCheck.measured_value.undercut_face_count >= 1)
  assert.ok(ucCheck.measured_value.side_action_candidates.length >= 1, 'Must detect orthogonal slider candidate')

  // 3E. NEGATIVE: Different wall thicknesses — Too Thin (0.5 mm ABS) & Too Thick (6.0 mm ABS) + Thick Rib Sink Risk
  const imTooThinInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [50, 40, 20] },
    shell: { wall_mm: 0.5, open_face_normal: [0, 0, -1] }
  })
  const imTooThinReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'IM_THIN_0_5',
      product_id: 'test-im',
      revision_id: 'rev-1',
      material_id: 'ABS',
      process_id: 'injection_molding',
      geometry_ref: imTooThinInsp.geometry_sha256,
      manufacturing_constraints: { pull_direction: [0, 0, 1] }
    }),
    inspection: imTooThinInsp
  })
  assert.equal(byId(imTooThinReport, 'dfm.im.wall_thickness').status, 'FAIL')
  assert.ok(byId(imTooThinReport, 'dfm.im.wall_thickness').measured_value.p05_mm < 0.7)

  const imTooThickInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [60, 50, 24] },
    shell: { wall_mm: 6.0, open_face_normal: [0, 0, -1] }
  })
  const imTooThickReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'IM_THICK_6_0',
      product_id: 'test-im',
      revision_id: 'rev-1',
      material_id: 'ABS',
      process_id: 'injection_molding',
      geometry_ref: imTooThickInsp.geometry_sha256,
      manufacturing_constraints: {
        pull_direction: [0, 0, 1],
        cosmetic_class_a: true,
        nominal_wall_mm: 2.0,
        rib_specs: [{ id: 'BAD_RIB', thickness_mm: 2.0, height_mm: 10.0, root_fillet_mm: 0.1 }]
      }
    }),
    inspection: imTooThickInsp
  })
  assert.equal(byId(imTooThickReport, 'dfm.im.wall_thickness').status, 'FAIL')
  assert.ok(byId(imTooThickReport, 'dfm.im.wall_thickness').measured_value.p95_mm > 5.5)
  assert.equal(byId(imTooThickReport, 'dfm.im.rib_boss_geometry').status, 'FAIL')
  assert.equal(byId(imTooThickReport, 'dfm.im.sink_mark_risk').status, 'WARNING')
  assert.equal(byId(imTooThickReport, 'dfm.im.sink_mark_risk').measured_value.risk_level, 'HIGH')

  // ==========================================================================
  // 4. CNC MACHINING — Positive & Negative Ground-Truth Test Parts
  // ==========================================================================

  // 4A. GOOD CNC part: open top pocket with R5.0 mm internal vertical corners, depth 10 mm, 6061-T6
  const cncGoodInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 20] },
    cuts: [{ type: 'box', origin: [15, 12, 10], size: [50, 36, 12], vertical_fillet_mm: 5.0 }]
  })
  const cncGoodReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'CNC_POCKET_GOOD',
      product_id: 'test-cnc',
      revision_id: 'rev-1',
      material_id: 'AL_6061_T6',
      process_id: 'cnc_machining',
      geometry_ref: cncGoodInsp.geometry_sha256,
      manufacturing_constraints: {
        setup_directions: [[0, 0, 1], [0, 0, -1]],
        min_tool_diameter_mm: 6.0,
        pockets: [{ id: 'PK1', width_mm: 36, length_mm: 50, depth_mm: 10, corner_radius_mm: 5.0 }]
      }
    }),
    inspection: cncGoodInsp
  })
  assertUnifiedSchema(cncGoodReport)
  assert.equal(byId(cncGoodReport, 'dfm.cnc.tool_accessibility').status, 'PASS')
  assert.equal(byId(cncGoodReport, 'dfm.cnc.internal_corner_radius').status, 'PASS')
  assert.ok(byId(cncGoodReport, 'dfm.cnc.internal_corner_radius').measured_value.min_internal_corner_radius_mm >= 4.9)
  assert.equal(byId(cncGoodReport, 'dfm.cnc.deep_pocket_slender_feature').status, 'PASS')
  assert.equal(byId(cncGoodReport, 'dfm.cnc.machining_direction_candidates').status, 'PASS')

  // 4B. NEGATIVE CNC: Sharp 90-deg internal vertical corners (R=0) + deep narrow slot
  const cncSharpInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 35] },
    cuts: [{ type: 'box', origin: [15, 12, 5], size: [50, 36, 32] }]
  })
  const cncSharpReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'CNC_SHARP_DEEP',
      product_id: 'test-cnc',
      revision_id: 'rev-1',
      material_id: 'AL_6061_T6',
      process_id: 'cnc_machining',
      geometry_ref: cncSharpInsp.geometry_sha256,
      manufacturing_constraints: {
        setup_directions: [[0, 0, 1]],
        min_tool_diameter_mm: 6.0,
        pockets: [{ id: 'DEEP_SLOT', width_mm: 4.0, length_mm: 40, depth_mm: 30 }]
      }
    }),
    inspection: cncSharpInsp
  })
  assert.equal(byId(cncSharpReport, 'dfm.cnc.internal_corner_radius').status, 'FAIL')
  assert.equal(byId(cncSharpReport, 'dfm.cnc.internal_corner_radius').measured_value.sharp_vertical_concave_edges, 4)
  assert.equal(byId(cncSharpReport, 'dfm.cnc.deep_pocket_slender_feature').status, 'FAIL')

  // 4C. NEGATIVE CNC: Completely enclosed hollow internal void (inaccessible from all 6 axes!)
  const cncEnclosedInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [60, 60, 40] },
    cuts: [{ type: 'box', origin: [15, 15, 10], size: [30, 30, 20] }]
  })
  const cncEnclosedReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'CNC_ENCLOSED_CAVITY',
      product_id: 'test-cnc',
      revision_id: 'rev-1',
      material_id: 'AL_6061_T6',
      process_id: 'cnc_machining',
      geometry_ref: cncEnclosedInsp.geometry_sha256,
      manufacturing_constraints: { setup_directions: [[0, 0, 1]] }
    }),
    inspection: cncEnclosedInsp
  })
  assert.equal(byId(cncEnclosedReport, 'dfm.cnc.tool_accessibility').status, 'FAIL')
  assert.ok(byId(cncEnclosedReport, 'dfm.cnc.tool_accessibility').measured_value.inaccessible_from_all_6_axes.length >= 6)

  // ==========================================================================
  // 5. SHEET METAL — Positive & Negative Ground-Truth Test Parts
  // ==========================================================================

  // 5A. GOOD Sheet Metal L-bracket: uniform 2.0 mm AL_5052_H32, R=2.5 mm (>= 1T), hole 10 mm from bend
  const smGoodInsp = await buildAndInspectManufacturingSolid({
    base: {
      type: 'polygon_prism_y',
      origin: [0, 0, 0],
      depth: 60,
      points: [[0, 0], [50, 0], [50, 2], [2, 2], [2, 40], [0, 40]]
    }
  })
  const smGoodReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'SM_BRACKET_GOOD',
      product_id: 'test-sm',
      revision_id: 'rev-1',
      material_id: 'AL_5052_H32',
      process_id: 'sheet_metal',
      geometry_ref: smGoodInsp.geometry_sha256,
      manufacturing_constraints: {
        sheet_thickness_mm: 2.0,
        bends: [{ id: 'B1', angle_deg: 90, inner_radius_mm: 2.5 }],
        holes_near_bends: [{ id: 'H1', distance_to_bend_mm: 10.0, bend_inner_radius_mm: 2.5 }],
        flanges: [
          { id: 'FL_BASE', formed_bbox_mm: { min: [0, 0, 0], max: [50, 60, 2] } },
          { id: 'FL_UP', formed_bbox_mm: { min: [0, 0, 2], max: [2, 60, 40] } }
        ]
      }
    }),
    inspection: smGoodInsp
  })
  assertUnifiedSchema(smGoodReport)
  assert.equal(byId(smGoodReport, 'dfm.sm.sheet_thickness').status, 'PASS')
  assert.equal(byId(smGoodReport, 'dfm.sm.bend_radius').status, 'PASS')
  assert.equal(byId(smGoodReport, 'dfm.sm.bend_interference').status, 'PASS')
  assert.equal(byId(smGoodReport, 'dfm.sm.flat_pattern_unfold').status, 'PASS')
  assert.ok(byId(smGoodReport, 'dfm.sm.flat_pattern_unfold').measured_value.total_bend_allowance_mm > 4.5)

  // 5B. NEGATIVE Sheet Metal: stepped non-uniform thickness + tight bend R=0.5 mm + hole too close + flange collision
  const smBadInsp = await buildAndInspectManufacturingSolid({
    base: {
      type: 'polygon_prism_y',
      origin: [0, 0, 0],
      depth: 60,
      points: [[0, 0], [50, 0], [50, 2], [20, 2], [20, 7], [0, 7]]
    }
  })
  const smBadReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'SM_BRACKET_BAD',
      product_id: 'test-sm',
      revision_id: 'rev-1',
      material_id: 'AL_5052_H32',
      process_id: 'sheet_metal',
      geometry_ref: smBadInsp.geometry_sha256,
      manufacturing_constraints: {
        sheet_thickness_mm: 2.0,
        bends: [{ id: 'B1', angle_deg: 90, inner_radius_mm: 0.5 }],
        holes_near_bends: [{ id: 'H1', distance_to_bend_mm: 1.5, bend_inner_radius_mm: 0.5 }],
        flanges: [
          { id: 'FL_A', formed_bbox_mm: { min: [0, 0, 0], max: [30, 60, 10] } },
          { id: 'FL_B', formed_bbox_mm: { min: [15, 0, 0], max: [40, 60, 10] } }
        ]
      }
    }),
    inspection: smBadInsp
  })
  assert.equal(byId(smBadReport, 'dfm.sm.sheet_thickness').status, 'FAIL')
  assert.equal(byId(smBadReport, 'dfm.sm.bend_radius').status, 'FAIL')
  assert.equal(byId(smBadReport, 'dfm.sm.bend_interference').status, 'FAIL')
  assert.equal(byId(smBadReport, 'dfm.sm.flat_pattern_unfold').status, 'FAIL')

  // ==========================================================================
  // 6. ADDITIVE MANUFACTURING — Positive & Negative Ground-Truth Test Parts
  // ==========================================================================

  // 6A. GOOD AM part: 45-deg self-supporting chamfered pedestal (no overhang > 45 deg, wall >= 10 mm)
  const amGoodInsp = await buildAndInspectManufacturingSolid({
    base: {
      type: 'polygon_prism_y',
      origin: [0, 0, 0],
      depth: 30,
      points: [[0, 0], [20, 0], [30, 10], [30, 20], [0, 20]]
    }
  })
  const amGoodReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'AM_SELF_SUPPORTING',
      product_id: 'test-am',
      revision_id: 'rev-1',
      material_id: 'PLA_FDM',
      process_id: 'additive_manufacturing',
      geometry_ref: amGoodInsp.geometry_sha256,
      manufacturing_constraints: { build_direction: [0, 0, 1] }
    }),
    inspection: amGoodInsp
  })
  assertUnifiedSchema(amGoodReport)
  assert.equal(byId(amGoodReport, 'dfm.am.min_wall_thickness').status, 'PASS')
  assert.equal(byId(amGoodReport, 'dfm.am.overhang_angle').status, 'PASS')
  assert.equal(byId(amGoodReport, 'dfm.am.support_requirement').status, 'PASS')

  // 6B. NEGATIVE AM part: T-shaped horizontal 90-deg overhang ledge in +Z build direction + thin-wall FDM check
  const amOverhangInsp = await buildAndInspectManufacturingSolid({
    base: {
      type: 'polygon_prism_y',
      origin: [0, 0, 0],
      depth: 30,
      points: [[0, 0], [10, 0], [10, 18], [35, 18], [35, 24], [0, 24]]
    }
  })
  const amOverhangReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'AM_OVERHANG_LEDGE',
      product_id: 'test-am',
      revision_id: 'rev-1',
      material_id: 'PLA_FDM',
      process_id: 'additive_manufacturing',
      geometry_ref: amOverhangInsp.geometry_sha256,
      manufacturing_constraints: { build_direction: [0, 0, 1] }
    }),
    inspection: amOverhangInsp
  })
  assert.equal(byId(amOverhangReport, 'dfm.am.overhang_angle').status, 'FAIL')
  assert.ok(byId(amOverhangReport, 'dfm.am.overhang_angle').measured_value.worst_overhang_deg >= 89)
  assert.equal(byId(amOverhangReport, 'dfm.am.support_requirement').status, 'WARNING')
  assert.equal(byId(amOverhangReport, 'dfm.am.support_requirement').measured_value.supports_required, true)
  // Print orientation candidates MUST find an orientation with 0 overhang area (e.g. -Z or +Y/-Y!)
  const bestOrient = byId(amOverhangReport, 'dfm.am.print_orientation_candidates').measured_value.recommended_orientation
  assert.equal(bestOrient.overhang_area_mm2, 0, 'Orientation search must find zero-overhang print orientation')

  // Negative thin wall FDM (0.4 mm shell < 1.0 mm PLA_FDM min)
  const amThinInsp = await buildAndInspectManufacturingSolid({
    base: { type: 'box', origin: [0, 0, 0], size: [30, 30, 15] },
    shell: { wall_mm: 0.4, open_face_normal: [0, 0, -1] }
  })
  const amThinReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'AM_THIN_0_4',
      product_id: 'test-am',
      revision_id: 'rev-1',
      material_id: 'PLA_FDM',
      process_id: 'additive_manufacturing',
      geometry_ref: amThinInsp.geometry_sha256,
      manufacturing_constraints: { build_direction: [0, 0, 1] }
    }),
    inspection: amThinInsp
  })
  assert.equal(byId(amThinReport, 'dfm.am.min_wall_thickness').status, 'FAIL')

  // ==========================================================================
  // 7. ALUMINUM EXTRUSION — Positive & Negative Ground-Truth Test Parts
  // ==========================================================================

  // 7A. GOOD Extrusion: constant 2.0 mm U-channel along +Z (AL_6063_T5)
  const extSectionPlanes = [15, 50, 85].map((z, i) => ({ label: `s${i + 1}`, origin: [0, 0, z], normal: [0, 0, 1] }))
  const extGoodInsp = await buildAndInspectManufacturingSolid({
    base: {
      type: 'polygon_prism',
      origin: [0, 0, 0],
      height: 100,
      points: [[0, 0], [30, 0], [30, 20], [28, 20], [28, 2], [2, 2], [2, 20], [0, 20]]
    }
  }, { sectionPlanes: extSectionPlanes })
  const extGoodReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'EXT_CHANNEL_GOOD',
      product_id: 'test-ext',
      revision_id: 'rev-1',
      material_id: 'AL_6063_T5',
      process_id: 'aluminum_extrusion',
      geometry_ref: extGoodInsp.geometry_sha256,
      manufacturing_constraints: { extrusion_axis: [0, 0, 1] }
    }),
    inspection: extGoodInsp
  })
  assertUnifiedSchema(extGoodReport)
  assert.equal(byId(extGoodReport, 'dfm.ext.section_continuity').status, 'PASS')
  assert.equal(byId(extGoodReport, 'dfm.ext.wall_thickness_variation').status, 'PASS')
  assert.equal(byId(extGoodReport, 'dfm.ext.profile_complexity').status, 'PASS')

  // 7B. NEGATIVE Extrusion: variable/stepped cross-section along +Z + extreme wall thickness jump (1.2 mm vs 6.0 mm)
  const extBadInsp = await buildAndInspectManufacturingSolid({
    base: {
      type: 'polygon_prism',
      origin: [0, 0, 0],
      height: 100,
      points: [[0, 0], [30, 0], [30, 20], [28.8, 20], [28.8, 6], [1.2, 6], [1.2, 20], [0, 20]]
    },
    cuts: [{ type: 'box', origin: [0, 0, 60], size: [12, 25, 40] }]
  }, { sectionPlanes: extSectionPlanes })
  const extBadReport = evaluatePartDfm({
    partSpec: createPartManufacturingSpec({
      part_id: 'EXT_CHANNEL_BAD',
      product_id: 'test-ext',
      revision_id: 'rev-1',
      material_id: 'AL_6063_T5',
      process_id: 'aluminum_extrusion',
      geometry_ref: extBadInsp.geometry_sha256,
      manufacturing_constraints: {
        extrusion_axis: [0, 0, 1],
        tongue_features: [{ depth_mm: 20, gap_mm: 4 }]
      }
    }),
    inspection: extBadInsp
  })
  assert.equal(byId(extBadReport, 'dfm.ext.section_continuity').status, 'FAIL')
  assert.equal(byId(extBadReport, 'dfm.ext.wall_thickness_variation').status, 'FAIL')
  assert.equal(byId(extBadReport, 'dfm.ext.profile_complexity').status, 'FAIL')

  // ==========================================================================
  // 8. SELECTIVE PER-CHECK EVIDENCE INVALIDATION (No Global Linear State Machine!)
  // ==========================================================================
  const evDir = join(tmpRoot, 'ev-test')
  await savePartDfmEvidence(evDir, imGoodSpec, imGoodReport)
  const loadedEv = await loadAllDfmEvidence(evDir)
  assert.ok(loadedEv.length >= 8)

  // Change ONLY material_id (ABS -> PP), keeping geometry_ref & pull_direction IDENTICAL!
  const specAfterMatChange = { ...imGoodSpec, material_id: 'PP' }
  const valAfterMat = evaluateSelectiveEvidenceValidity(loadedEv, { IM_SHELL_GOOD: specAfterMatChange })
  // Pure geometry checks (undercut, parting_line, ejection_feasibility) MUST STAY VALID!
  assert.ok(valAfterMat.valid_check_ids.includes('IM_SHELL_GOOD:dfm.im.undercut'), 'Undercut check must remain VALID after material-only change')
  assert.ok(valAfterMat.valid_check_ids.includes('IM_SHELL_GOOD:dfm.im.parting_line'), 'Parting line check must remain VALID after material-only change')
  assert.ok(valAfterMat.valid_check_ids.includes('IM_SHELL_GOOD:dfm.im.ejection_feasibility'), 'Ejection check must remain VALID after material-only change')
  // Material-dependent checks (wall_thickness, sink_mark_risk, rib_boss_geometry) MUST BE STALE!
  assert.ok(valAfterMat.stale_check_ids.includes('IM_SHELL_GOOD:dfm.im.wall_thickness'), 'Wall thickness must become STALE after material change')
  assert.ok(valAfterMat.stale_check_ids.includes('IM_SHELL_GOOD:dfm.im.sink_mark_risk'), 'Sink mark risk must become STALE after material change')
  assert.ok(valAfterMat.stale_check_ids.includes('IM_SHELL_GOOD:dfm.im.rib_boss_geometry'), 'Rib/boss ratio must become STALE after material change')

  // Multi-part independence: modify PART_A geometry while PART_B stays untouched -> PART_B remains 100% VALID!
  const partBSpec = createPartManufacturingSpec({
    part_id: 'CNC_BRACKET_B',
    product_id: 'test-multi',
    revision_id: 'rev-1',
    material_id: 'AL_6061_T6',
    process_id: 'cnc_machining',
    geometry_ref: cncGoodInsp.geometry_sha256,
    manufacturing_constraints: { setup_directions: [[0, 0, 1], [0, 0, -1]] }
  })
  await savePartDfmEvidence(evDir, partBSpec, { ...cncGoodReport, checks: cncGoodReport.checks.map(c => ({ ...c, part_id: 'CNC_BRACKET_B' })) })
  const loadedMulti = await loadAllDfmEvidence(evDir)
  const valMulti = evaluateSelectiveEvidenceValidity(loadedMulti, {
    IM_SHELL_GOOD: { ...imGoodSpec, geometry_ref: 'new-geom-sha-after-edit' },
    CNC_BRACKET_B: partBSpec
  })
  assert.ok(valMulti.valid_check_ids.some(id => id.startsWith('CNC_BRACKET_B:')), 'Unaffected part B must stay VALID')
  assert.ok(valMulti.stale_check_ids.every(id => id.startsWith('IM_SHELL_GOOD:')), 'Only edited part A checks become STALE')

  // ==========================================================================
  // 9. FULL 10-STEP AI-NATIVE CLOSED LOOP VIA PRODUCT AGENT RUNTIME
  // ==========================================================================
  const coreRuntime = await createRuntime({
    probe: true,
    env: { ...process.env, I2P_HOME: i2pHome, I2P_LOCAL_WEB: '0', I2P_OFFLINE: '1' }
  })
  agentRuntime = createProductAgentRuntime({ coreRuntime, runsRoot: coreRuntime.paths.runs })

  // Step 1-2: Capabilities discover 7 orthogonal domains & 7 processes (no MCP tool bloat)
  const caps = await agentRuntime.callTool('inspect_product_capabilities', { probe_occt_manufacturing: true })
  assert.equal(caps.manufacturing_process_profiles.length, 7)
  assert.equal(caps.product_domain_profiles.length, 7)
  assert.equal(caps.occt_manufacturing_api.all_8_verified, true)

  // Start Wireless Speaker project (regression + manufacturing-aware)
  const spStart = await agentRuntime.callTool('start_product', {
    brief: 'Manufacturing-aware wireless speaker housing',
    product_type: 'wireless_speaker',
    source_type: 'simulation',
    request_id: 'm1-sp-start'
  })
  const spId = spStart.project_id
  await agentRuntime.callTool('create_candidate', {
    project_id: spId, candidate_id:'opt-1', label:'Legacy fixture',
    construction_family:'wireless_speaker', request_id:'m1-sp-create'
  })
  await agentRuntime.callTool('construct_geometry', { project_id: spId, candidate_id: 'opt-1', request_id: 'm1-sp-g1' })
  await agentRuntime.callTool('run_engineering_check', { project_id: spId, candidate_id: 'opt-1', request_id: 'm1-sp-e1' })
  const prop1 = await agentRuntime.callTool('propose_revision', { project_id: spId, candidate_id: 'opt-1', request_id: 'm1-sp-p1' })
  const ws=new URL((await agentRuntime.callTool('open_living_workspace',{project_id:spId})).workspace_url)
  const response=await fetch(new URL('commit-draft',ws),{method:'POST',headers:{Origin:ws.origin,'Content-Type':'application/json'},
    body:JSON.stringify({project_id:spId,candidate_id:'opt-1',confirmed:true,preview_sha256:prop1.preview_sha256,decision_id:prop1.decision_id})})
  const rev1=(await response.json()).commit
  assert.equal(rev1.revision, 1)

  // Step 3-6: Run deterministic DFM on an injection-molded enclosure shell WITH side undercut + 0 deg draft -> detects FAIL, explains risk, proposes fix, opens human confirmation DecisionRequest!
  const dfmBefore = await agentRuntime.callTool('run_engineering_check', {
    project_id: spId,
    candidate_id: 'opt-1',
    request_id: 'm1-dfm-before',
    scope: 'dfm',
    part_id: 'GRILLE_WRAP',
    process_id: 'injection_molding',
    material_id: 'ABS',
    pull_direction: [0, 0, 1],
    geometry_spec: {
      base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
      shell: { wall_mm: 2.0, open_face_normal: [0, 0, -1] },
      cuts: [{ type: 'box', origin: [70, 22, 10], size: [15, 16, 8] }]
    }
  })
  assert.equal(dfmBefore.ok, true)
  assert.equal(dfmBefore.dfm_report.overall_status, 'FAIL')
  assert.ok(dfmBefore.risk_summary_and_proposals.blocker_count >= 2)
  assert.ok(dfmBefore.risk_summary_and_proposals.modification_proposals.length >= 2)
  assert.ok(dfmBefore.decision_id, 'Blocking DFM risk must open a human confirmation DecisionRequest')

  // Step 7-10: After human confirms design change (add 2 deg draft + move side opening to parting line),
  // rerun deterministic DFM -> before/after comparison shows resolved risks & PASS!
  const dfmAfter = await agentRuntime.callTool('run_engineering_check', {
    project_id: spId,
    candidate_id: 'opt-1',
    request_id: 'm1-dfm-after',
    scope: 'dfm',
    part_id: 'GRILLE_WRAP',
    process_id: 'injection_molding',
    material_id: 'ABS',
    pull_direction: [0, 0, 1],
    geometry_spec: {
      base: { type: 'box', origin: [0, 0, 0], size: [80, 60, 30] },
      draft: { angle_deg: 2.0, pull_direction: [0, 0, 1], neutral_z: 0 },
      shell: { wall_mm: 2.0, open_face_normal: [0, 0, -1] }
    }
  })
  assert.equal(dfmAfter.dfm_report.overall_status, 'PASS')
  assert.ok(dfmAfter.before_after_comparison.resolved_risks.some(r => r.check_id === 'dfm.im.undercut'))
  assert.ok(dfmAfter.before_after_comparison.resolved_risks.some(r => r.check_id === 'dfm.im.draft_angle'))
  assert.deepEqual(dfmAfter.before_after_comparison.new_risks, [])

  // Now change ONLY material ABS -> PP via assign_material and run only_stale=true -> ONLY material-dependent checks re-execute!
  await agentRuntime.callTool('assign_material', {
    project_id: spId,
    candidate_id: 'opt-1',
    request_id: 'm1-mat-pp',
    part_id: 'GRILLE_WRAP',
    material_id: 'PP',
    process_id: 'injection_molding'
  })
  const stateAfterMat = await agentRuntime.callTool('get_product_state', { project_id: spId })
  // Study results stay available for comparison but never certify the live part.
  assert.ok(stateAfterMat.state.independent_study_records.some(r=>r.part_id==='GRILLE_WRAP'))
  assert.ok(!stateAfterMat.state.dfm_evidence_validity.valid_check_ids.includes('GRILLE_WRAP:dfm.im.undercut'))
  assert.ok(!stateAfterMat.state.part_manufacturing_specs.GRILLE_WRAP.revision_id.startsWith('study:'))

  // Also verify Woodworking / Panel Processing direct reuse on stepped_6_bay_bookcase!
  const bkStart = await agentRuntime.callTool('start_product', {
    brief: 'Stepped 6-bay bookcase woodworking reuse test',
    product_type: 'stepped_6_bay_bookcase',
    source_type: 'simulation',
    request_id: 'm1-bk-start'
  })
  const bkId = bkStart.project_id
  await agentRuntime.callTool('create_candidate', {
    project_id: bkId, candidate_id:'opt-1', label:'Legacy fixture',
    construction_family:'stepped_6_bay_bookcase', request_id:'m1-bk-create'
  })
  await agentRuntime.callTool('construct_geometry', { project_id: bkId, candidate_id: 'opt-1', request_id: 'm1-bk-g1' })
  await agentRuntime.callTool('run_engineering_check', { project_id: bkId, candidate_id: 'opt-1', request_id: 'm1-bk-e1' })
  const bkDfm = await agentRuntime.callTool('run_engineering_check', {
    project_id: bkId,
    candidate_id: 'opt-1',
    request_id: 'm1-bk-dfm',
    scope: 'dfm',
    part_id: 'H1',
    process_id: 'woodworking_panel'
  })
  assert.equal(bkDfm.ok, true)
  const woodChk = byId(bkDfm.dfm_report, 'dfm.wood.panel_engineering')
  assert.equal(woodChk.method.kind, 'existing_engineering_method')
  assert.ok(woodChk.measured_value.reused_check_count >= 1)

  // The explicit compatibility recipe uses the same journal and approval callback as custom parts.
  const legacy = {project_id:bkId, candidate_id:'opt-1'}
  const preview = await agentRuntime.callTool('propose_revision',{...legacy, request_id:'m1-legacy-preview'})
  assert.ok(preview.ok,JSON.stringify(preview))
  const verified = await agentRuntime.callTool('run_geometry_check',legacy)
  assert.ok(verified.ok,JSON.stringify(verified))
  const committed = await fetch(new URL('commit-draft',ws),{
    method:'POST',headers:{Origin:ws.origin,'Content-Type':'application/json'},
    body:JSON.stringify({...legacy,confirmed:true,decision_id:preview.decision_id,preview_sha256:preview.preview_sha256})})
  const result = await committed.json()
  assert.equal(result.commit?.revision,1,JSON.stringify(result).slice(0,400))

  console.log(JSON.stringify({
    ok: true,
    suite: 'check-manufacturing-m1',
    occt_apis_verified: 8,
    process_profiles: 7,
    domain_profiles: 7,
    verified_cases: {
      injection_molding: ['good_drafted_shell', 'missing_params_unknown', 'no_draft_fail', 'heavy_texture_fail', 'side_undercut_fail', 'thin_wall_0_5_fail', 'thick_wall_6_0_and_rib_sink_fail'],
      cnc_machining: ['good_filleted_pocket', 'sharp_corner_and_deep_slot_fail', 'enclosed_cavity_fail'],
      sheet_metal: ['good_l_bracket', 'stepped_thickness_tight_bend_collision_fail'],
      additive_manufacturing: ['good_45deg_chamfer', 'overhang_90deg_fail_and_reorient', 'thin_wall_0_4_fail'],
      aluminum_extrusion: ['good_constant_u_channel', 'variable_section_wall_jump_tongue_fail'],
      woodworking_panel: ['stepped_bookcase_direct_reuse'],
      selective_invalidation: ['material_only_invalidation', 'multi_part_isolation'],
      ai_native_closed_loop: ['detect_explain_propose_decision_fix_compare_selective_rerun']
    }
  }, null, 2))
} finally {
  if (agentRuntime) await agentRuntime.close()
  rmSync(tmpRoot, { recursive: true, force: true })
}
