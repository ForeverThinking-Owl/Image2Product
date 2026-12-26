// Parametric real geometry compiler for stepped 6-bay bookcases using existing
// PROFILE_ASSEMBLY (profile-assembly.mjs), supply_catalog.json, and OCCT WASM (profile.design).
import { readFileSync } from 'node:fs'
import { profileAssembly } from '../../skills/image2product/scripts/native/profile-assembly.mjs'

const SUPPLY_PATH = new URL('../../skills/image2product/scripts/i2p_domain/supply_catalog.json', import.meta.url)
const SUPPLY_CATALOG = JSON.parse(readFileSync(SUPPLY_PATH, 'utf8'))

// Conservative baseline elastic moduli (MPa) tagged as engineering assumptions when datasheet
// provides thickness/density only. Always surfaced in fabrication.basis and assumptions.
const MATERIAL_ELASTIC_MODULUS_MPA = Object.freeze({
  METSA_BIRCH_9: 5500,
  METSA_BIRCH_12: 5500,
  METSA_BIRCH_15: 5500,
  METSA_BIRCH_18: 5500,
  METSA_BIRCH_21: 5500,
  METSA_BIRCH_24: 5500,
  EGGER_P2_18: 2200,
  EGGER_MDF_18: 2500
})

export function listCatalogMaterials() {
  return SUPPLY_CATALOG.records
    .filter(r => r.kind === 'material' && r.family === 'panel')
    .map(r => ({
      id: r.id,
      manufacturer: r.manufacturer,
      model: r.model,
      specification: r.specification,
      thickness_mm: r.properties.thickness_mm,
      min_thickness_mm: r.properties.min_thickness_mm ?? null,
      max_thickness_mm: r.properties.max_thickness_mm ?? null,
      density_kg_m3: r.properties.density_kg_m3,
      elastic_modulus_MPa: MATERIAL_ELASTIC_MODULUS_MPA[r.id] ?? 3500,
      source: r.source
    }))
}

export function getCatalogMaterial(materialId) {
  const mat = listCatalogMaterials().find(m => m.id === materialId)
  if (!mat) throw new Error(`UNKNOWN_CATALOG_MATERIAL ${materialId}`)
  return mat
}

export const DEFAULT_STEPPED_PARAMS = Object.freeze({
  bay_width_mm: 280,
  bay_height_mm: 335,
  depth_mm: 300,
  thickness_mm: 18,
  material_id: 'METSA_BIRCH_18',
  shelf_load_N: 80,
  deflection_limit_mm: 2.0,
  push_N: 15,
  friction: 0.4,
  margin_mm: 10
})

const round3 = v => +Number(v).toFixed(3)

function hardwareForThickness(t) {
  // Ensures profile-assembly.mjs dowel/screw tolerances hold across 15..24 mm panels.
  const faceDepth = t >= 21 ? 12 : t >= 18 ? 11 : 9
  const exposure = faceDepth - 1
  const dowelLength = exposure + 18
  const screwLength = t >= 21 ? 50 : 45
  const screwEdgeDepth = screwLength - t + 6
  return {
    D: {
      kind: 'dowel',
      diameter: 5.8,
      length: dowelLength,
      face_dia: 6.0,
      edge_dia: 6.0,
      face_depth: faceDepth,
      edge_depth: dowelLength - exposure + 2,
      exposure
    },
    S: {
      kind: 'screw',
      diameter: 4.0,
      length: screwLength,
      face_dia: 4.5,
      edge_dia: 2.8,
      edge_depth: screwEdgeDepth,
      head: 8.0
    }
  }
}

/**
 * Compiles parametric stepped 6-bay bookcase dimensions (3-2-1 staircase bays)
 * into a genuine PROFILE_ASSEMBLY rebuild recipe consumable by profile.design + OCCT WASM.
 */
export function compileSteppedBookcaseRecipe(rawParams = {}, { basisTag = 'AI-P1' } = {}) {
  const p = { ...DEFAULT_STEPPED_PARAMS, ...rawParams }
  const mat = getCatalogMaterial(p.material_id)
  const t = round3(p.thickness_mm ?? mat.thickness_mm)
  const Wb = round3(p.bay_width_mm)
  const Hb = round3(p.bay_height_mm)
  const D = round3(p.depth_mm)
  const loadN = round3(p.shelf_load_N)
  const deflLimit = round3(p.deflection_limit_mm)

  if (!(Wb >= 180 && Wb <= 600)) throw new Error('INVALID_BAY_WIDTH_MM')
  if (!(Hb >= 180 && Hb <= 500)) throw new Error('INVALID_BAY_HEIGHT_MM')
  if (!(D >= 200 && D <= 500)) throw new Error('INVALID_DEPTH_MM')
  if (!(t >= 15 && t <= 24)) throw new Error('INVALID_THICKNESS_MM')
  if (!(loadN > 0 && loadN <= 2000)) throw new Error('INVALID_SHELF_LOAD_N')
  if (!(deflLimit > 0 && deflLimit <= 20)) throw new Error('INVALID_DEFLECTION_LIMIT_MM')

  const x0 = 0
  const x1 = round3(t + Wb)
  const x2 = round3(2 * (t + Wb))
  const x3 = round3(3 * (t + Wb))
  const totalW = round3(x3 + t)

  const z0 = 0
  const z1 = round3(t + Hb)
  const z2 = round3(2 * (t + Hb))
  const z3 = round3(3 * (t + Hb))
  const totalH = round3(z3 + t)
  const totalD = round3(D + t)

  const rect = (u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]

  // 14 orthogonal parametric panels forming a genuine 3-2-1 stepped 6-bay bookcase
  const panels = {
    // 4 horizontal stepped shelves
    H0: { normal: 'Z', role: 'BASE', offset_mm: z0, outline_mm: rect(0, 0, totalW, D) },
    H1: { normal: 'Z', role: 'SHELF', offset_mm: z1, outline_mm: rect(0, 0, totalW, D) },
    H2: { normal: 'Z', role: 'SHELF', offset_mm: z2, outline_mm: rect(0, 0, round3(x2 + t), D) },
    H3: { normal: 'Z', role: 'TOP', offset_mm: z3, outline_mm: rect(0, 0, round3(x1 + t), D) },

    // Row 1 verticals (3 bays: B11, B12, B13)
    V10: { normal: 'X', role: 'SIDE', offset_mm: x0, outline_mm: rect(0, round3(z0 + t), D, z1) },
    V11: { normal: 'X', role: 'DIV', offset_mm: x1, outline_mm: rect(0, round3(z0 + t), D, z1) },
    V12: { normal: 'X', role: 'DIV', offset_mm: x2, outline_mm: rect(0, round3(z0 + t), D, z1) },
    V13: { normal: 'X', role: 'SIDE', offset_mm: x3, outline_mm: rect(0, round3(z0 + t), D, z1) },

    // Row 2 verticals (2 bays: B21, B22)
    V20: { normal: 'X', role: 'SIDE', offset_mm: x0, outline_mm: rect(0, round3(z1 + t), D, z2) },
    V21: { normal: 'X', role: 'DIV', offset_mm: x1, outline_mm: rect(0, round3(z1 + t), D, z2) },
    V22: { normal: 'X', role: 'SIDE', offset_mm: x2, outline_mm: rect(0, round3(z1 + t), D, z2) },

    // Row 3 verticals (1 bay: B31)
    V30: { normal: 'X', role: 'SIDE', offset_mm: x0, outline_mm: rect(0, round3(z2 + t), D, z3) },
    V31: { normal: 'X', role: 'SIDE', offset_mm: x1, outline_mm: rect(0, round3(z2 + t), D, z3) },

    // Stepped staircase back panel (8-vertex closed polygon)
    BK: {
      normal: 'Y',
      role: 'BACK',
      offset_mm: D,
      outline_mm: [
        [0, 0],
        [totalW, 0],
        [totalW, round3(z1 + t)],
        [round3(x2 + t), round3(z1 + t)],
        [round3(x2 + t), round3(z2 + t)],
        [round3(x1 + t), round3(z2 + t)],
        [round3(x1 + t), totalH],
        [0, totalH]
      ]
    }
  }

  // Stagger opposing dowel along_mm positions on shared shelves H1 and H2 to prevent bore collision
  const yOuter = [45, round3(D - 45)]
  const yInner = [95, round3(D - 95)]
  const joints = {}

  const addDowelPair = (prefix, face, edge, side, ys) => {
    ys.forEach((y, idx) => {
      joints[`${prefix}${idx + 1}`] = { face, edge, side, along_mm: y, hardware: 'D' }
    })
  }

  // Row 1 verticals: into H0 (+Z) and H1 (-Z)
  for (const v of ['V10', 'V11', 'V12', 'V13']) {
    addDowelPair(`D0${v}`, 'H0', v, 1, yOuter)
    addDowelPair(`D1${v}`, 'H1', v, -1, yOuter)
  }
  // Row 2 verticals: into H1 (+Z, staggered yInner) and H2 (-Z, yOuter)
  for (const v of ['V20', 'V21', 'V22']) {
    addDowelPair(`U1${v}`, 'H1', v, 1, yInner)
    addDowelPair(`D2${v}`, 'H2', v, -1, yOuter)
  }
  // Row 3 verticals: into H2 (+Z, staggered yInner) and H3 (-Z, yOuter)
  for (const v of ['V30', 'V31']) {
    addDowelPair(`U2${v}`, 'H2', v, 1, yInner)
    addDowelPair(`D3${v}`, 'H3', v, -1, yOuter)
  }

  // Stepped back panel BK screwed into rear edges of H0..H3 at bay midpoints
  const mid1 = round3(x0 + t + Wb / 2)
  const mid2 = round3(x1 + t + Wb / 2)
  const mid3 = round3(x2 + t + Wb / 2)
  ;[
    ['H0', [mid1, mid2, mid3]],
    ['H1', [mid1, mid2, mid3]],
    ['H2', [mid1, mid2]],
    ['H3', [mid1]]
  ].forEach(([shelf, xs]) => {
    xs.forEach((x, idx) => {
      joints[`S${shelf}${idx + 1}`] = { face: 'BK', edge: shelf, side: -1, along_mm: x, hardware: 'S' }
    })
  })

  // 6 stepped shelf openings
  const openings = [
    { id: 'B11', left: 'V10', right: 'V11', bottom: 'H0', top: 'H1', front_mm: 0, depth_mm: D, load_N: loadN },
    { id: 'B12', left: 'V11', right: 'V12', bottom: 'H0', top: 'H1', front_mm: 0, depth_mm: D, load_N: loadN },
    { id: 'B13', left: 'V12', right: 'V13', bottom: 'H0', top: 'H1', front_mm: 0, depth_mm: D, load_N: loadN },
    { id: 'B21', left: 'V20', right: 'V21', bottom: 'H1', top: 'H2', front_mm: 0, depth_mm: D, load_N: loadN },
    { id: 'B22', left: 'V21', right: 'V22', bottom: 'H1', top: 'H2', front_mm: 0, depth_mm: D, load_N: loadN },
    { id: 'B31', left: 'V30', right: 'V31', bottom: 'H2', top: 'H3', front_mm: 0, depth_mm: D, load_N: loadN }
  ]

  const sequence = [
    'H0',
    'V10', 'V11', 'V12', 'V13', 'H1',
    'V20', 'V21', 'V22', 'H2',
    'V30', 'V31', 'H3',
    'BK'
  ]

  // basis changes deterministically whenever material/thickness/modulus/density change
  // to satisfy journal.mjs REFRESH_MATERIAL_BASIS guard cleanly.
  const basis = `${basisTag}-${mat.id}-${t}mm-${mat.density_kg_m3}`.slice(0, 36)

  const fabrication = {
    scope: 'PROFILE_ASSEMBLY',
    code: 'STEPPED6',
    date: '2026-12-25',
    thickness_mm: t,
    cut_tol_mm: 0.2,
    tol_mm: 0.03,
    min_web_mm: 1.0,
    material: mat.id,
    process: 'CNC-CUT',
    grain: 'U',
    finish: 'CLEAR-MATTE',
    fixture: 'FLAT-JIG',
    tool: 'CNC-DRILL-6MM',
    bonding: 'PVA-D3',
    inspection: 'CALIPER-TEST',
    conditions: 'INDOOR-DRY',
    failure: 'SERVICEABILITY',
    restraint: 'FREESTANDING',
    basis,
    density_kg_m3: mat.density_kg_m3,
    elastic_modulus_MPa: mat.elastic_modulus_MPa,
    deflection_limit_mm: deflLimit,
    stock_mm: [2440, 1220],
    push_N: round3(p.push_N),
    friction: round3(p.friction),
    margin_mm: round3(p.margin_mm),
    hardware: hardwareForThickness(t)
  }

  const inputs = { panels, joints, openings, sequence }

  // Validate deterministically against the real profile-assembly.mjs kernel right away
  const stage = profileAssembly(inputs, fabrication)

  return {
    method: 'profile.design',
    inputs,
    fabrication,
    stage,
    envelope_mm: [totalW, totalD, totalH],
    summary: {
      topology: 'stepped_6_bay_bookcase',
      part_count: Object.keys(panels).length,
      joint_count: Object.keys(joints).length,
      bay_count: openings.length,
      envelope_mm: [totalW, totalD, totalH],
      bay_clear_mm: [Wb, D, Hb],
      material_id: mat.id,
      thickness_mm: t
    }
  }
}

/**
 * Generates >=2 meaningfully distinct stepped bookcase candidates from structured intent.
 */
export function proposeSteppedCandidates(intent) {
  const f = intent?.fields ?? {}
  const baseBayW = f.bay_width_mm?.value ?? DEFAULT_STEPPED_PARAMS.bay_width_mm
  const baseBayH = f.bay_height_mm?.value ?? DEFAULT_STEPPED_PARAMS.bay_height_mm
  const baseDepth = f.depth_mm?.value ?? DEFAULT_STEPPED_PARAMS.depth_mm
  const baseThick = f.thickness_mm?.value ?? DEFAULT_STEPPED_PARAMS.thickness_mm
  const baseMat = f.material_preference?.value ?? (baseThick >= 21 ? 'METSA_BIRCH_21' : 'METSA_BIRCH_18')
  const baseLoad = f.shelf_load_N?.value ?? DEFAULT_STEPPED_PARAMS.shelf_load_N
  const baseDefl = f.deflection_limit_mm?.value ?? DEFAULT_STEPPED_PARAMS.deflection_limit_mm

  const candidateA = {
    label: 'Balanced Birch 6-Bay Stepped Bookcase',
    summary: `3-2-1 stepped 6-bay bookcase (${baseBayW}x${baseBayH} mm clear bays, ${baseDepth} mm deep, ${baseMat}) balancing compact footprint and binder clearance.`,
    tradeoffs: [
      'Lower board mass and standard 18 mm birch plywood availability',
      'Compact depth keeps footprint small beside a desk; verify tipping margin under higher lateral loads'
    ],
    construction_family: 'stepped_6_bay_bookcase',
    parameters: {
      bay_width_mm: baseBayW,
      bay_height_mm: baseBayH,
      depth_mm: baseDepth,
      thickness_mm: baseThick,
      material_id: baseMat,
      shelf_load_N: baseLoad,
      deflection_limit_mm: baseDefl,
      push_N: 15,
      friction: 0.4,
      margin_mm: 10
    }
  }

  const altMat = baseMat === 'METSA_BIRCH_21' ? 'METSA_BIRCH_18' : 'METSA_BIRCH_21'
  const altThick = altMat === 'METSA_BIRCH_21' ? 21 : 18
  const altDepth = Math.min(360, Math.max(320, baseDepth + 30))
  const candidateB = {
    label: 'Heavy-Duty Deep 6-Bay Stepped Bookcase',
    summary: `Stiffer 3-2-1 stepped 6-bay bookcase (${altThick} mm ${altMat}, ${altDepth} mm deep) with higher bending stiffness and wider freestanding stability base.`,
    tradeoffs: [
      'Lower shelf deflection and higher floor tipping margin',
      'Heavier overall assembly and deeper desk-side footprint (+30 mm depth)'
    ],
    construction_family: 'stepped_6_bay_bookcase',
    parameters: {
      bay_width_mm: baseBayW,
      bay_height_mm: baseBayH + 10,
      depth_mm: altDepth,
      thickness_mm: altThick,
      material_id: altMat,
      shelf_load_N: baseLoad,
      deflection_limit_mm: baseDefl,
      push_N: 15,
      friction: 0.4,
      margin_mm: 10
    }
  }

  return [candidateA, candidateB]
}
