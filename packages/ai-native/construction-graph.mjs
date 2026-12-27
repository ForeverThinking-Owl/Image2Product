// Universal Product Construction Graph (i2p-construction-graph/1.0) & Multi-Industry Builders.
// Preserves stepped_6_bay_bookcase (construction.mjs) as Phase 1 regression baseline and adds
// 6 representative multi-industry products compiling to real OCCT WASM B-Rep solids (STEP + GLB).
import { compileSteppedBookcaseRecipe, proposeSteppedCandidates, listCatalogMaterials } from './construction.mjs'
import { compute } from '../../skills/image2product/scripts/native/dispatch.mjs'
import { createPartManufacturingSpec, getProductDomainProfile } from './manufacturing-profiles.mjs'

export const CONSTRUCTION_GRAPH_SCHEMA = 'i2p-construction-graph/1.0'
const AXES = Object.freeze([[1, 0, 0], [0, 1, 0], [0, 0, 1]])
const r3 = v => +Number(v).toFixed(3)

export const MULTI_INDUSTRY_MATERIALS = Object.freeze({
  AL_6061_ANODIZED: {
    id: 'AL_6061_ANODIZED',
    name: '6061 Anodized Aluminum (Temper Unspecified)',
    base_alloy: 'AL_6061',
    temper: 'UNKNOWN',
    surface_treatment: 'ANODIZED_TYPE_II',
    coating_thickness_um: 15,
    industry: 'consumer_electronics',
    density_kg_m3: 2700,
    finish: 'BEAD_BLAST_ANODIZED',
    color_hex: '#8a929a',
    roughness: 0.35,
    metalness: 0.82,
    source: 'ASM 6061 nominal density; Type II anodize (temper UNKNOWN until specified/certified)'
  },
  AL_6061_ANODIZED_DARK_GREY: {
    id: 'AL_6061_ANODIZED_DARK_GREY',
    name: '6061 Dark Grey Bead-Blasted Anodized Aluminum (Temper Unspecified)',
    base_alloy: 'AL_6061',
    temper: 'UNKNOWN',
    surface_treatment: 'ANODIZED_TYPE_II',
    coating_thickness_um: 15,
    industry: 'consumer_electronics',
    density_kg_m3: 2700,
    finish: 'DARK_GREY_BEAD_BLAST_ANODIZED',
    color_hex: '#4b5057',
    roughness: 0.34,
    metalness: 0.84,
    clearcoat: 0.18,
    clearcoat_roughness: 0.25,
    surface_pattern: 'brushed_metal',
    source: 'ASM 6061 nominal density; Type II dark grey anodize (temper UNKNOWN until specified/certified)'
  },
  AL_6061_ANODIZED_TITANIUM_GREY: {
    id: 'AL_6061_ANODIZED_TITANIUM_GREY',
    name: '6061 Cool Titanium-Grey Anodized Aluminum (Temper Unspecified)',
    base_alloy: 'AL_6061',
    temper: 'UNKNOWN',
    surface_treatment: 'ANODIZED_TYPE_II',
    coating_thickness_um: 15,
    industry: 'consumer_electronics',
    density_kg_m3: 2700,
    finish: 'TITANIUM_GREY_BEAD_BLAST_ANODIZED',
    color_hex: '#7c8a96',
    roughness: 0.32,
    metalness: 0.86,
    clearcoat: 0.20,
    clearcoat_roughness: 0.24,
    surface_pattern: 'brushed_metal',
    source: 'ASM 6061 nominal density; Type II titanium-grey anodize (temper UNKNOWN until specified/certified)'
  },
  AL_6061_ANODIZED_OBSIDIAN: {
    id: 'AL_6061_ANODIZED_OBSIDIAN',
    name: '6061 Obsidian Deep-Grey Hard-Anodized Aluminum (Temper Unspecified)',
    base_alloy: 'AL_6061',
    temper: 'UNKNOWN',
    surface_treatment: 'OBSIDIAN_HARD_ANODIZED',
    coating_thickness_um: 25,
    industry: 'consumer_electronics',
    density_kg_m3: 2700,
    finish: 'OBSIDIAN_HARD_ANODIZED',
    color_hex: '#232830',
    roughness: 0.36,
    metalness: 0.82,
    clearcoat: 0.16,
    clearcoat_roughness: 0.28,
    surface_pattern: 'brushed_metal',
    source: 'ASM 6061 nominal density; Type III obsidian hard anodize (temper UNKNOWN until specified/certified)'
  },
  AL_6061_T6: {
    id: 'AL_6061_T6',
    name: '6061-T6 Machined Aluminum (Explicit T6 Temper)',
    base_alloy: 'AL_6061',
    temper: 'T6',
    surface_treatment: 'NONE',
    coating_thickness_um: 0,
    industry: 'consumer_electronics',
    density_kg_m3: 2700,
    finish: 'AS_MACHINED_SATIN',
    color_hex: '#aeb5bc',
    roughness: 0.28,
    metalness: 0.88,
    clearcoat: 0.1,
    clearcoat_roughness: 0.22,
    surface_pattern: 'brushed_metal',
    source: 'ASM 6061-T6 explicit temper specification (supplier cert required for production)'
  },
  FABRIC_CHARCOAL_WEAVE: {
    id: 'FABRIC_CHARCOAL_WEAVE',
    name: 'Charcoal Acoustic Woven Textile',
    industry: 'consumer_electronics',
    density_kg_m3: 460,
    finish: 'WOVEN_TEXTILE_CHARCOAL',
    color_hex: '#3b3f46',
    roughness: 0.93,
    metalness: 0.0,
    clearcoat: 0.0,
    surface_pattern: 'acoustic_weave',
    source: 'Provisional dark acoustic weave'
  },
  ABS_MATTE_CHARCOAL: {
    id: 'ABS_MATTE_CHARCOAL',
    name: 'ABS Matte Engineering Polymer',
    industry: 'consumer_products',
    density_kg_m3: 1050,
    finish: 'MATTE_TEXTURE',
    color_hex: '#2f343a',
    roughness: 0.65,
    metalness: 0.05,
    source: 'Nominal injection-molded ABS density (provisional)'
  },
  PC_ABS_YELLOW: {
    id: 'PC_ABS_YELLOW',
    name: 'PC/ABS Impact Polymer (Safety Yellow)',
    industry: 'power_tools',
    density_kg_m3: 1150,
    finish: 'TEXTURED_GRIP',
    color_hex: '#e0a81e',
    roughness: 0.58,
    metalness: 0.06,
    source: 'Nominal PC/ABS housing density (provisional)'
  },
  SS_304_BRUSHED: {
    id: 'SS_304_BRUSHED',
    name: '304 Stainless Steel (Brushed)',
    industry: 'drinkware',
    density_kg_m3: 7930,
    finish: 'BRUSHED_SATIN',
    color_hex: '#b9c0c7',
    roughness: 0.28,
    metalness: 0.9,
    source: 'AISI 304 nominal density (provisional)'
  },
  SILICONE_SHORE60: {
    id: 'SILICONE_SHORE60',
    name: 'Silicone Elastomer (Shore 60A)',
    industry: 'general',
    density_kg_m3: 1180,
    finish: 'SOFT_TOUCH',
    color_hex: '#3b3e42',
    roughness: 0.85,
    metalness: 0.0,
    source: 'Nominal Shore 60A silicone density (provisional)'
  },
  SHEET_AL_5052: {
    id: 'SHEET_AL_5052',
    name: '5052-H32 Sheet Aluminum (Powder Coated)',
    industry: 'industrial_instruments',
    density_kg_m3: 2680,
    finish: 'POWDER_COAT_SLATE',
    color_hex: '#4e5d6c',
    roughness: 0.5,
    metalness: 0.35,
    source: '5052-H32 nominal density (provisional)'
  },
  ACOUSTIC_FABRIC_GREY: {
    id: 'ACOUSTIC_FABRIC_GREY',
    name: 'Woven Acoustic Mesh',
    industry: 'consumer_electronics',
    density_kg_m3: 450,
    finish: 'WOVEN_TEXTILE',
    color_hex: '#596068',
    roughness: 0.92,
    metalness: 0.0,
    clearcoat: 0.0,
    surface_pattern: 'acoustic_weave',
    source: 'Provisional woven acoustic grille'
  },
  BRUSHED_BRASS_ACCENT: {
    id: 'BRUSHED_BRASS_ACCENT',
    name: 'C360 Brushed Brass Trim',
    industry: 'general',
    density_kg_m3: 8490,
    finish: 'SATIN_BRUSHED_BRASS',
    color_hex: '#c5a25b',
    roughness: 0.26,
    metalness: 0.92,
    clearcoat: 0.35,
    clearcoat_roughness: 0.18,
    surface_pattern: 'brushed_metal',
    source: 'C36000 nominal brass density (provisional)'
  },
  CHROME_POLISHED: {
    id: 'CHROME_POLISHED',
    name: 'Mirror Chrome-Plated Brass/Steel',
    industry: 'small_appliances',
    density_kg_m3: 7900,
    finish: 'MIRROR_CHROME',
    color_hex: '#dde2e7',
    roughness: 0.09,
    metalness: 0.98,
    clearcoat: 0.9,
    clearcoat_roughness: 0.05,
    surface_pattern: 'brushed_metal',
    source: 'Nominal chrome-plated steel/brass (provisional)'
  },
  TINTED_GLASS_RESERVOIR: {
    id: 'TINTED_GLASS_RESERVOIR',
    name: 'Smoked Tritan / Borosilicate Reservoir',
    industry: 'small_appliances',
    density_kg_m3: 1180,
    finish: 'GLOSS_TRANSLUCENT',
    color_hex: '#7ca8be',
    roughness: 0.08,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoat_roughness: 0.04,
    opacity: 0.72,
    surface_pattern: 'clear_glass',
    source: 'Nominal Tritan copolyester density (provisional)'
  },
  WALNUT_WOOD_TRIM: {
    id: 'WALNUT_WOOD_TRIM',
    name: 'Oiled American Walnut Handle',
    industry: 'small_appliances',
    density_kg_m3: 640,
    finish: 'SATIN_OIL_WOOD',
    color_hex: '#6d472c',
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.28,
    clearcoat_roughness: 0.35,
    surface_pattern: 'birch_wood',
    source: 'Nominal Juglans nigra kiln-dried density (provisional)'
  },
  WARM_LED_DIFFUSER: {
    id: 'WARM_LED_DIFFUSER',
    name: 'Frosted Polycarbonate Optical Diffuser',
    industry: 'lighting',
    density_kg_m3: 1200,
    finish: 'FROSTED_OPAL',
    color_hex: '#fff4d6',
    roughness: 0.32,
    metalness: 0.0,
    clearcoat: 0.4,
    emissive_hex: '#ffdf9e',
    emissive_intensity: 0.45,
    surface_pattern: 'matte_soft',
    source: 'Nominal optical polycarbonate (provisional)'
  },
  TEAL_LED_INDICATOR: {
    id: 'TEAL_LED_INDICATOR',
    name: 'Illuminated Status Light Ring',
    industry: 'consumer_electronics',
    density_kg_m3: 1200,
    finish: 'LIGHT_GUIDE',
    color_hex: '#36c9b4',
    roughness: 0.18,
    metalness: 0.05,
    clearcoat: 0.8,
    emissive_hex: '#22b8a3',
    emissive_intensity: 0.6,
    surface_pattern: 'clear_glass',
    source: 'Optical light pipe (provisional)'
  }
})

export function resolveAnyMaterial(materialId) {
  if (MULTI_INDUSTRY_MATERIALS[materialId]) return MULTI_INDUSTRY_MATERIALS[materialId]
  const wood = listCatalogMaterials().find(m => m.id === materialId)
  if (wood) {
    return {
      id: wood.id,
      name: wood.specification,
      industry: 'panel_furniture',
      density_kg_m3: wood.density_kg_m3,
      thickness_mm: wood.thickness_mm,
      elastic_modulus_MPa: wood.elastic_modulus_MPa,
      finish: 'CLEAR_MATTE',
      color_hex: '#c7aa84',
      roughness: 0.76,
      metalness: 0.02,
      source: wood.source
    }
  }
  throw new Error(`UNKNOWN_MATERIAL ${materialId}`)
}

export function listAllMaterials() {
  return [
    ...listCatalogMaterials().map(w => resolveAnyMaterial(w.id)),
    ...Object.values(MULTI_INDUSTRY_MATERIALS)
  ]
}

const AXES_Y_NEG = Object.freeze([[1, 0, 0], [0, 0, 1], [0, -1, 0]])
const AXES_Y_POS = Object.freeze([[-1, 0, 0], [0, 0, 1], [0, 1, 0]])
const AXES_X_POS = Object.freeze([[0, 1, 0], [0, 0, 1], [1, 0, 0]])
const AXES_X_NEG = Object.freeze([[0, -1, 0], [0, 0, 1], [-1, 0, 0]])
const axesTiltedXZ = deg => {
  const rad = (deg * Math.PI) / 180
  const c = Math.cos(rad), s = Math.sin(rad)
  return [[c, 0, -s], [0, 1, 0], [s, 0, c]]
}
const axesTiltedYZ = deg => {
  const rad = (deg * Math.PI) / 180
  const c = Math.cos(rad), s = Math.sin(rad)
  return [[1, 0, 0], [0, c, s], [0, -s, c]]
}

function resolveOrientationAxes(orientation, explicitAxes) {
  if (Array.isArray(explicitAxes) && explicitAxes.length === 3) return explicitAxes
  const o = String(orientation || 'Z').toUpperCase()
  if (o === 'Y_NEG' || o === 'FRONT') return AXES_Y_NEG
  if (o === 'Y_POS' || o === 'BACK' || o === 'REAR') return AXES_Y_POS
  if (o === 'X_POS' || o === 'RIGHT') return AXES_X_POS
  if (o === 'X_NEG' || o === 'LEFT') return AXES_X_NEG
  const mXZ = /^TILT_XZ:(-?\d+(?:\.\d+)?)$/.exec(o)
  if (mXZ) return axesTiltedXZ(Number(mXZ[1]))
  const mYZ = /^TILT_YZ:(-?\d+(?:\.\d+)?)$/.exec(o)
  if (mYZ) return axesTiltedYZ(Number(mYZ[1]))
  return AXES
}

/**
 * Generates a closed 25-point normalized [0..1] cubic Bezier rounded-rectangle wire
 * accepted directly by solid-worker.mjs (profile.type === 'bezier').
 */
function bezierRoundedRectPath(radiusRatio = 0.22) {
  const r = Math.max(0.04, Math.min(0.46, radiusRatio))
  const k = r * 0.55228475
  const L = (a, b, t) => +(a + (b - a) * t).toFixed(6)
  const seg = (x0, y0, x1, y1) => [
    [L(x0, x1, 1 / 3), L(y0, y1, 1 / 3)],
    [L(x0, x1, 2 / 3), L(y0, y1, 2 / 3)],
    [+x1.toFixed(6), +y1.toFixed(6)]
  ]
  const arc = (cx0, cy0, cx1, cy1, x1, y1) => [
    [+cx0.toFixed(6), +cy0.toFixed(6)],
    [+cx1.toFixed(6), +cy1.toFixed(6)],
    [+x1.toFixed(6), +y1.toFixed(6)]
  ]
  return [
    [+r.toFixed(6), 0],
    ...seg(r, 0, 1 - r, 0),
    ...arc(1 - r + k, 0, 1, r - k, 1, r),
    ...seg(1, r, 1, 1 - r),
    ...arc(1, 1 - r + k, 1 - r + k, 1, 1 - r, 1),
    ...seg(1 - r, 1, r, 1),
    ...arc(r - k, 1, 0, 1 - r + k, 0, 1 - r),
    ...seg(0, 1 - r, 0, r),
    ...arc(0, r - k, r - k, 0, r, 0)
  ]
}

const bezierZPart = (id, role, material, process, x0, y0, z0, dx, dy, dz, radiusRatio, cmf, extra = {}) => ({
  id,
  role,
  material,
  process,
  origin_mm: [r3(x0), r3(y0), r3(z0)],
  size_mm: [r3(dx), r3(dy), r3(dz)],
  axes: AXES,
  profile: { type: 'bezier', path: bezierRoundedRectPath(radiusRatio) },
  cmf,
  ...extra
})

const orientedCylPart = (id, role, material, process, origin, dia, h, axes, cmf) => ({
  id,
  role,
  material,
  process,
  origin_mm: origin.map(r3),
  size_mm: [r3(dia), r3(dia), r3(h)],
  axes,
  profile: { type: 'cylinder' },
  cmf
})

const orientedBoxPart = (id, role, material, process, origin, size, axes, cmf) => ({
  id,
  role,
  material,
  process,
  origin_mm: origin.map(r3),
  size_mm: size.map(r3),
  axes,
  profile: { type: 'box' },
  cmf
})

const cylPart = (id, role, material, process, cx, cy, z0, dia, h, cmf) => ({
  id,
  role,
  material,
  process,
  // solid-worker.mjs places cylinder center at origin + [dia/2, dia/2, 0]
  origin_mm: [r3(cx - dia / 2), r3(cy - dia / 2), r3(z0)],
  size_mm: [r3(dia), r3(dia), r3(h)],
  axes: AXES,
  profile: { type: 'cylinder' },
  cmf
})

const boxPart = (id, role, material, process, x0, y0, z0, dx, dy, dz, cmf) => ({
  id,
  role,
  material,
  process,
  origin_mm: [r3(x0), r3(y0), r3(z0)],
  size_mm: [r3(dx), r3(dy), r3(dz)],
  axes: AXES,
  profile: { type: 'box' },
  cmf
})

const polyZPart = (id, role, material, process, x0, y0, z0, pts2d, thickness, cmf) => {
  const minX = Math.min(...pts2d.map(p => p[0]))
  const minY = Math.min(...pts2d.map(p => p[1]))
  const norm = pts2d.map(([x, y]) => [r3(x - minX), r3(y - minY)])
  const maxX = Math.max(...norm.map(p => p[0]))
  const maxY = Math.max(...norm.map(p => p[1]))
  return {
    id,
    role,
    material,
    process,
    origin_mm: [r3(x0 + minX), r3(y0 + minY), r3(z0)],
    size_mm: [r3(maxX), r3(maxY), r3(thickness)],
    axes: AXES,
    profile: { type: 'polygon', points_mm: norm },
    cmf
  }
}

function finalizeGenericGraph({
  product_type,
  industry,
  display_name,
  parameters,
  default_material_id,
  partsList,
  interfaces,
  tolerances,
  datums,
  floor_push_N = 5,
  floor_friction = 0.4,
  floor_margin_mm = 5,
  extraMetrics = {}
}) {
  const parts = {}
  const cmfMap = {}
  for (const p of partsList) {
    const { cmf, role, is_protrusion, ...cadSpec } = p
    parts[p.id] = cadSpec
    cmfMap[p.id] = {
      role,
      material_id: p.material,
      is_protrusion: Boolean(is_protrusion),
      ...(cmf ?? resolveAnyMaterial(p.material))
    }
  }
  const job = { parts }

  // Compute approximate overall & body-only envelopes + mass from part specs for pre-OCCT preview
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity
  let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity
  const bodiesForBalance = []
  const supportMap = new Map()
  for (const p of partsList) {
    const isCyl = p.profile.type === 'cylinder'
    const ux = p.axes[0], uy = p.axes[1], uz = p.axes[2]
    const corners = []
    for (const a of [0, p.size_mm[0]]) {
      for (const b of [0, p.size_mm[1]]) {
        for (const c of [0, p.size_mm[2]]) {
          corners.push([
            p.origin_mm[0] + a * ux[0] + b * uy[0] + c * uz[0],
            p.origin_mm[1] + a * ux[1] + b * uy[1] + c * uz[1],
            p.origin_mm[2] + a * ux[2] + b * uy[2] + c * uz[2]
          ])
        }
      }
    }
    const loX = Math.min(...corners.map(c => c[0])), hiX = Math.max(...corners.map(c => c[0]))
    const loY = Math.min(...corners.map(c => c[1])), hiY = Math.max(...corners.map(c => c[1]))
    const loZ = Math.min(...corners.map(c => c[2])), hiZ = Math.max(...corners.map(c => c[2]))
    minX = Math.min(minX, loX); maxX = Math.max(maxX, hiX)
    minY = Math.min(minY, loY); maxY = Math.max(maxY, hiY)
    minZ = Math.min(minZ, loZ); maxZ = Math.max(maxZ, hiZ)
    if (!p.is_protrusion) {
      bMinX = Math.min(bMinX, loX); bMaxX = Math.max(bMaxX, hiX)
      bMinY = Math.min(bMinY, loY); bMaxY = Math.max(bMaxY, hiY)
      bMinZ = Math.min(bMinZ, loZ); bMaxZ = Math.max(bMaxZ, hiZ)
    }

    const mat = resolveAnyMaterial(p.material)
    const volMm3 = isCyl
      ? Math.PI * (p.size_mm[0] / 2) ** 2 * p.size_mm[2]
      : p.size_mm[0] * p.size_mm[1] * p.size_mm[2]
    const massKg = Math.max(0.005, (volMm3 / 1e9) * mat.density_kg_m3)
    bodiesForBalance.push({
      id: p.id,
      mass_kg: String(r3(massKg)),
      center_of_mass_mm: [String(r3((loX + hiX) / 2)), String(r3((loY + hiY) / 2)), String(r3((loZ + hiZ) / 2))]
    })
    if (loZ <= 0.5) {
      for (const [sx, sy] of [[loX, loY], [hiX, loY], [hiX, hiY], [loX, hiY]]) {
        const key = `${r3(sx)}/${r3(sy)}`
        if (!supportMap.has(key)) {
          supportMap.set(key, { id: `S_${supportMap.size + 1}`, part_id: p.id, point_mm: [String(r3(sx)), String(r3(sy)), '0'] })
        }
      }
    }
  }
  const supports = [...supportMap.values()]

  const envelope_mm = [r3(maxX - minX), r3(maxY - minY), r3(maxZ - minZ)]
  const body_envelope_mm = Number.isFinite(bMinX)
    ? [r3(bMaxX - bMinX), r3(bMaxY - bMinY), r3(bMaxZ - bMinZ)]
    : [...envelope_mm]
  const topPushPoint = [String(r3((minX + maxX) / 2)), String(r3((minY + maxY) / 2)), String(r3(maxZ))]

  // Deterministic floor equilibrium check inputs (reusing real engineering.floor_equilibrium!)
  const floorCheckInputs = supports.length >= 3
    ? {
        bodies: bodiesForBalance,
        supports: supports.slice(0, 16),
        load_cases: [
          { id: 'Empty', point_loads: [] },
          { id: 'XPos', point_loads: [{ id: 'PushX', part_id: partsList[partsList.length - 1].id, point_mm: topPushPoint, force_N: [String(floor_push_N), '0', '0'] }] },
          { id: 'YPos', point_loads: [{ id: 'PushY', part_id: partsList[partsList.length - 1].id, point_mm: topPushPoint, force_N: ['0', String(floor_push_N), '0'] }] }
        ],
        gravity_m_s2: '9.80665',
        friction_coefficient: String(floor_friction),
        min_tipping_margin_mm: String(floor_margin_mm)
      }
    : null

  return {
    schema_version: CONSTRUCTION_GRAPH_SCHEMA,
    product_type,
    industry,
    display_name,
    method: 'profile.design',
    use_profile_assembly: false,
    parameters,
    default_material_id,
    inputs: job,
    fabrication: undefined,
    cmf_by_part: cmfMap,
    parts_manifest: partsList,
    interfaces,
    tolerances,
    datums,
    envelope_mm,
    body_envelope_mm,
    floor_check_inputs: floorCheckInputs,
    extra_metrics: extraMetrics,
    summary: {
      topology: product_type,
      industry,
      part_count: partsList.length,
      joint_count: interfaces.length,
      envelope_mm,
      body_envelope_mm,
      material_id: default_material_id,
      ...extraMetrics
    }
  }
}

export const PRODUCT_FAMILIES = Object.freeze({
  stepped_6_bay_bookcase: {
    product_type: 'stepped_6_bay_bookcase',
    industry: 'panel_furniture',
    display_name: 'Stepped 6-Bay Bookcase',
    default_params: {
      bay_width_mm: 280,
      bay_height_mm: 335,
      depth_mm: 300,
      thickness_mm: 18,
      material_id: 'METSA_BIRCH_18',
      shelf_load_N: 80,
      deflection_limit_mm: 2.0
    },
    compile(params, opts = {}) {
      const compiled = compileSteppedBookcaseRecipe(params, opts)
      const mat = resolveAnyMaterial(compiled.summary.material_id)
      const cmf_by_part = Object.fromEntries(
        Object.keys(compiled.inputs.panels).map(id => [
          id,
          { role: compiled.inputs.panels[id].role, material_id: mat.id, ...mat }
        ])
      )
      return {
        schema_version: CONSTRUCTION_GRAPH_SCHEMA,
        product_type: 'stepped_6_bay_bookcase',
        industry: 'panel_furniture',
        display_name: 'Stepped 6-Bay Bookcase',
        method: 'profile.design',
        use_profile_assembly: true,
        parameters: { ...this.default_params, ...params },
        default_material_id: mat.id,
        inputs: compiled.inputs,
        fabrication: compiled.fabrication,
        stage: compiled.stage,
        cmf_by_part,
        interfaces: compiled.stage.interfaces,
        tolerances: [
          { scope: 'panel_cut', nominal: 'sheet_cut', tolerance_mm: '±0.2', basis: 'fabrication.cut_tol_mm' },
          { scope: 'bore_position', nominal: 'dowel/screw_grid', tolerance_mm: '±0.03', basis: 'fabrication.tol_mm' }
        ],
        datums: [
          { id: 'A', feature: 'H0 bottom face (Z=0)', role: 'Primary floor datum' },
          { id: 'B', feature: 'V10 outer left face (X=0)', role: 'Secondary lateral datum' },
          { id: 'C', feature: 'Front opening plane (Y=0)', role: 'Tertiary front datum' }
        ],
        envelope_mm: compiled.envelope_mm,
        summary: compiled.summary
      }
    },
    proposeCandidates(intent) {
      return proposeSteppedCandidates(intent).map(c => ({ ...c, construction_family: 'stepped_6_bay_bookcase' }))
    }
  },

  wireless_speaker: {
    product_type: 'wireless_speaker',
    industry: 'consumer_electronics',
    display_name: 'Wireless Acoustic Speaker',
    default_params: {
      diameter_mm: 116,
      height_mm: 196,
      base_height_mm: 12,
      top_cap_height_mm: 14,
      material_id: 'AL_6061_ANODIZED',
      grille_material_id: 'ACOUSTIC_FABRIC_GREY',
      push_N: 2.5
    },
    compile(raw = {}) {
      const p = { ...this.default_params, ...raw }
      const D = r3(p.diameter_mm), H = r3(p.height_mm)
      const hBase = r3(p.base_height_mm), hCap = r3(p.top_cap_height_mm)
      if (!(D >= 72 && D <= 260)) throw new Error('INVALID_SPEAKER_DIAMETER_MM')
      if (!(H >= 110 && H <= 400)) throw new Error('INVALID_SPEAKER_HEIGHT_MM')
      const zPlinthTop = r3(hBase + 22)
      const zSeam1Top = r3(zPlinthTop + 2.5)
      const zGrilleTop = r3(H - hCap - 4.5)
      if (!(zGrilleTop - zSeam1Top >= 36)) throw new Error('INVALID_SPEAKER_BODY_HEIGHT')

      const mainMat = resolveAnyMaterial(p.material_id)
      const grilleMat = resolveAnyMaterial(p.grille_material_id)
      const padMat = resolveAnyMaterial('SILICONE_SHORE60')
      const absMat = resolveAnyMaterial('ABS_MATTE_CHARCOAL')
      const brassMat = resolveAnyMaterial('BRUSHED_BRASS_ACCENT')
      const ledMat = resolveAnyMaterial('TEAL_LED_INDICATOR')

      // Smooth soft-squircle (Bezier r=0.40) multi-tier industrial design housing with real
      // chamfer transitions, dark parting reveal seams, front brand badge, tactile rotary dial & buttons.
      const sq = (id, role, mat, proc, scale, z0, z1, rRatio = 0.40) => {
        const w = r3(D * scale)
        return bezierZPart(id, role, mat.id, proc, -w / 2, -w / 2, z0, w, w, r3(z1 - z0), rRatio, mat)
      }

      const grilleW = r3(D * 0.99)
      const badgeDia = r3(Math.min(22, D * 0.17))
      const dialDia = r3(D * 0.34)
      const btnOffset = r3(D * 0.27)

      const partsList = [
        sq('BASE_PAD', 'ANTI_SLIP_FOOT', padMat, 'MOLD', 0.85, 0, 4),
        sq('LOWER_CHAMFER', 'BEVEL_TRANSITION', mainMat, 'CNC_TURN', 0.94, 4, 8),
        sq('LOWER_PLINTH', 'ACOUSTIC_PLINTH', mainMat, 'CNC_MILL', 1.0, 8, zPlinthTop),
        sq('LOWER_SEAM', 'PARTING_REVEAL', absMat, 'INJECTION_MOLD', 0.955, zPlinthTop, zSeam1Top),
        sq('GRILLE_WRAP', 'ACOUSTIC_GRILLE', grilleMat, 'WRAP_TEXTILE', 0.99, zSeam1Top, zGrilleTop),
        // Front machined brass acoustic medallion protruding from front face (-Y)
        orientedCylPart(
          'FRONT_BADGE', 'BRAND_MEDALLION', brassMat.id, 'CNC_TURN',
          [-badgeDia / 2, -grilleW / 2 - 0.1, zSeam1Top + 26 - badgeDia / 2],
          badgeDia, 2.4, AXES_Y_NEG, brassMat
        ),
        sq('UPPER_SEAM', 'PARTING_REVEAL', absMat, 'INJECTION_MOLD', 0.955, zGrilleTop, zGrilleTop + 2.5),
        sq('TOP_BEZEL', 'UPPER_CHASSIS_RING', mainMat, 'CNC_MILL', 0.99, zGrilleTop + 2.5, H - 6),
        sq('TOP_CHAMFER', 'UPPER_BEVEL', mainMat, 'CNC_MILL', 0.92, H - 6, H - 2.2),
        sq('CONTROL_DECK', 'TOP_INTERFACE_DECK', absMat, 'INJECTION_MOLD', 0.84, H - 2.2, H),
        cylPart('VOLUME_DIAL', 'ROTARY_VOLUME_KNOB', brassMat.id, 'CNC_KNURL', 0, 0, H, dialDia, 8.5, brassMat),
        cylPart('STATUS_RING', 'LED_LIGHT_GUIDE', ledMat.id, 'INJECTION_MOLD', 0, 0, H + 8.5, dialDia * 0.72, 1.8, ledMat),
        cylPart('BTN_LEFT', 'TACTILE_BUTTON', mainMat.id, 'CNC_TURN', -btnOffset, -D * 0.15, H, 9, 3.2, mainMat),
        cylPart('BTN_RIGHT', 'TACTILE_BUTTON', mainMat.id, 'CNC_TURN', btnOffset, -D * 0.15, H, 9, 3.2, mainMat)
      ]

      const internalVolCc = r3((0.92 * (D - 12) ** 2 * (zGrilleTop - zSeam1Top)) / 1000)
      return finalizeGenericGraph({
        product_type: 'wireless_speaker',
        industry: 'consumer_electronics',
        display_name: 'Wireless Acoustic Speaker',
        parameters: p,
        default_material_id: mainMat.id,
        partsList,
        interfaces: [
          { id: 'IF_FOOT_PLINTH', parts: ['BASE_PAD', 'LOWER_CHAMFER'], method: 'PSA_BOND_AND_LOCATING_PINS', axis: 'Z' },
          { id: 'IF_PLINTH_SEAM', parts: ['LOWER_PLINTH', 'LOWER_SEAM'], method: 'STEPPED_REVEAL_GROOVE', axis: 'Z' },
          { id: 'IF_SEAM_GRILLE', parts: ['LOWER_SEAM', 'GRILLE_WRAP'], method: 'ACOUSTIC_SNAP_FRAME', axis: 'Z' },
          { id: 'IF_GRILLE_BEZEL', parts: ['GRILLE_WRAP', 'TOP_BEZEL'], method: 'INTERNAL_TIE_ROD_STACK', axis: 'Z' },
          { id: 'IF_DECK_DIAL', parts: ['CONTROL_DECK', 'VOLUME_DIAL'], method: 'ROTARY_ENCODER_SHAFT', axis: 'Z' }
        ],
        tolerances: [
          { scope: 'parting_seam_reveal', nominal: '2.5 mm', tolerance_mm: '±0.10', basis: 'Cosmetic gap & flushness control (provisional)' },
          { scope: 'dial_concentricity', nominal: 'coaxial Z', tolerance_mm: '±0.08', basis: 'Rotary encoder radial play limit (provisional)' }
        ],
        datums: [
          { id: 'A', feature: 'BASE_PAD bottom plane (Z=0)', role: 'Primary resting datum' },
          { id: 'B', feature: 'VOLUME_DIAL / housing center axis (X=0, Y=0)', role: 'Coaxial symmetry datum' }
        ],
        floor_push_N: p.push_N,
        floor_friction: 0.6,
        floor_margin_mm: 5,
        extraMetrics: { estimated_acoustic_volume_cc: internalVolCc, seam_count: 2 }
      })
    },
    proposeCandidates() {
      return [
        {
          label: 'Soft-Squircle Desktop Speaker (116 × 196 mm, Anodized + Brass)',
          summary: 'Chamfered anodized aluminum plinth, acoustic mesh body, dual parting seams, and brass rotary volume dial.',
          tradeoffs: ['Compact desk footprint', 'Balanced ~1.18 L provisional acoustic chamber'],
          construction_family: 'wireless_speaker',
          parameters: { ...this.default_params }
        },
        {
          label: 'Studio Tall Acoustic Speaker (132 × 236 mm, Extended Chamber)',
          summary: 'Wider soft-squircle housing with deeper acoustic bass volume and larger tactile dial.',
          tradeoffs: ['~1.95 L provisional internal acoustic volume', 'Heavier anodized housing and larger footprint'],
          construction_family: 'wireless_speaker',
          parameters: { ...this.default_params, diameter_mm: 132, height_mm: 236 }
        }
      ]
    }
  },

  desk_lamp: {
    product_type: 'desk_lamp',
    industry: 'lighting',
    display_name: 'Architectural Desk Lamp',
    default_params: {
      base_diameter_mm: 168,
      base_height_mm: 20,
      stem_height_mm: 340,
      arm_length_mm: 230,
      shade_diameter_mm: 116,
      material_id: 'AL_6061_ANODIZED',
      push_N: 2.0
    },
    compile(raw = {}) {
      const p = { ...this.default_params, ...raw }
      const Db = r3(p.base_diameter_mm), Hb = r3(p.base_height_mm)
      const Hs = r3(p.stem_height_mm), La = r3(p.arm_length_mm), Ds = r3(p.shade_diameter_mm)
      if (!(Db >= 110 && Db <= 280)) throw new Error('INVALID_LAMP_BASE_DIAMETER')
      if (!(Hs >= 200 && Hs <= 600)) throw new Error('INVALID_LAMP_STEM_HEIGHT')
      if (!(La >= 120 && La <= 400)) throw new Error('INVALID_LAMP_ARM_LENGTH')

      const al = resolveAnyMaterial(p.material_id)
      const pad = resolveAnyMaterial('SILICONE_SHORE60')
      const steel = resolveAnyMaterial('SS_304_BRUSHED')
      const brass = resolveAnyMaterial('BRUSHED_BRASS_ACCENT')
      const abs = resolveAnyMaterial('ABS_MATTE_CHARCOAL')
      const led = resolveAnyMaterial('WARM_LED_DIFFUSER')

      // Real articulated architect lamp kinematics with tilted orthonormal OCCT frames
      const zBaseTop = r3(3 + Hb)
      const xYoke = r3(-Db * 0.16)
      const zYokeTop = r3(zBaseTop + 22)

      // Lower arm tilted gracefully backward (-11 deg from +Z)
      const deg1 = -11
      const ax1 = axesTiltedXZ(deg1)
      const [u1, v1, n1] = ax1
      const L1 = r3(Hs * 0.62)
      const arm1W = 16, arm1T = 13
      const o1 = [r3(xYoke - arm1W / 2), r3(-arm1T / 2), r3(zYokeTop + 1.2)]
      const p1End = [
        o1[0] + (arm1W / 2) * u1[0] + (arm1T / 2) * v1[0] + L1 * n1[0],
        o1[1] + (arm1W / 2) * u1[1] + (arm1T / 2) * v1[1] + L1 * n1[1],
        o1[2] + (arm1W / 2) * u1[2] + (arm1T / 2) * v1[2] + L1 * n1[2]
      ]

      // Machined brass elbow friction joint cylinder (axis along +Y), clear of arm1 by 1.2 mm
      const elbowDia = 28
      const elbowC = [p1End[0] + 15.5 * n1[0], 0, p1End[2] + 15.5 * n1[2]]
      const elbowOrigin = [r3(elbowC[0] + elbowDia / 2), -13, r3(elbowC[2] - elbowDia / 2)]

      // Upper cantilever arm tilted forward (+64 deg from +Z) clear of elbow cylinder
      const deg2 = 64
      const ax2 = axesTiltedXZ(deg2)
      const [u2, v2, n2] = ax2
      const arm2W = 14, arm2T = 11
      const L2 = r3(La)
      const o2 = [
        r3(elbowC[0] + 16.5 * n2[0] - (arm2W / 2) * u2[0]),
        r3(-arm2T / 2),
        r3(elbowC[2] + 16.5 * n2[2] - (arm2W / 2) * u2[2])
      ]
      const p2End = [
        elbowC[0] + (16.5 + L2) * n2[0],
        0,
        elbowC[2] + (16.5 + L2) * n2[2]
      ]

      // Swivel head knuckle + finned heatsink + stepped spun shade + glowing LED diffuser
      const headX = r3(p2End[0] + 16)
      const zHeadTop = r3(p2End[2] - 2)
      const zKnuckleBot = r3(zHeadTop - 16)
      const zHeatBot = r3(zKnuckleBot - 16)
      const zCrownBot = r3(zHeatBot - 14)
      const zBellBot = r3(zCrownBot - 32)
      const zDiffBot = r3(zBellBot - 4)

      const partsList = [
        cylPart('BASE_PAD', 'ANTI_SLIP_FOOT', pad.id, 'DIE_CUT', 0, 0, 0, Db * 0.94, 3, pad),
        cylPart('WEIGHT_BASE', 'COUNTERWEIGHT_BASE', steel.id, 'CNC_TURN', 0, 0, 3, Db, Hb * 0.72, steel),
        cylPart('BASE_CROWN', 'CHAMFERED_BASE_TOP', al.id, 'CNC_TURN', 0, 0, 3 + Hb * 0.72, Db * 0.92, Hb * 0.28, al),
        cylPart('DIMMER_KNOB', 'ROTARY_DIMMER_DIAL', brass.id, 'CNC_KNURL', Db * 0.28, 0, zBaseTop, 24, 10, brass),
        cylPart('BASE_YOKE', 'STEM_MOUNT_COLLAR', al.id, 'CNC_TURN', xYoke, 0, zBaseTop, 30, 22, al),
        orientedBoxPart('LOWER_ARM', 'ARTICULATED_LOWER_ARM', al.id, 'CNC_EXTRUDE', o1, [arm1W, arm1T, L1], ax1, al),
        orientedCylPart('ELBOW_JOINT', 'BRASS_FRICTION_HINGE', brass.id, 'CNC_TURN', elbowOrigin, elbowDia, 26, AXES_Y_POS, brass),
        orientedBoxPart('UPPER_ARM', 'CANTILEVER_UPPER_ARM', al.id, 'CNC_EXTRUDE', o2, [arm2W, arm2T, L2], ax2, al),
        cylPart('HEAD_KNUCKLE', 'SWIVEL_NECK_JOINT', brass.id, 'CNC_TURN', headX, 0, zKnuckleBot, 24, 16, brass),
        cylPart('HEATSINK', 'THERMAL_COLLAR', abs.id, 'DIE_CAST', headX, 0, zHeatBot, Ds * 0.54, 16, abs),
        cylPart('SHADE_CROWN', 'UPPER_SHADE_STEP', al.id, 'SPIN_FORM', headX, 0, zCrownBot, Ds * 0.78, 14, al),
        cylPart('SHADE_BELL', 'OPTICAL_SHADE_HOUSING', abs.id, 'SPIN_FORM', headX, 0, zBellBot, Ds, 32, { ...abs, clearcoat: 0.55, roughness: 0.35 }),
        cylPart('DIFFUSER_LENS', 'WARM_LED_OPTICS', led.id, 'INJECTION_MOLD', headX, 0, zDiffBot, Ds * 0.86, 4, led)
      ]

      return finalizeGenericGraph({
        product_type: 'desk_lamp',
        industry: 'lighting',
        display_name: 'Architectural Desk Lamp',
        parameters: p,
        default_material_id: al.id,
        partsList,
        interfaces: [
          { id: 'IF_BASE_YOKE', parts: ['BASE_CROWN', 'BASE_YOKE'], method: 'M10_LOCKING_STUD', axis: 'Z' },
          { id: 'IF_LOWER_ELBOW', parts: ['LOWER_ARM', 'ELBOW_JOINT'], method: 'FRICTION_CLUTCH_PIN', axis: 'Y' },
          { id: 'IF_ELBOW_UPPER', parts: ['ELBOW_JOINT', 'UPPER_ARM'], method: 'FRICTION_CLUTCH_PIN', axis: 'Y' },
          { id: 'IF_ARM_HEAD', parts: ['UPPER_ARM', 'HEAD_KNUCKLE'], method: 'SWIVEL_BALL_JOINT', axis: 'Z' },
          { id: 'IF_HEAT_SHADE', parts: ['HEATSINK', 'SHADE_BELL'], method: 'BAYONET_TWIST_LOCK', axis: 'Z' }
        ],
        tolerances: [
          { scope: 'elbow_friction_fit', nominal: 'Ø28 mm brass clutch', tolerance_mm: '±0.05', basis: 'Provisional constant-torque articulation' },
          { scope: 'base_flatness', nominal: 'Z=0 resting pad', tolerance_mm: '±0.20', basis: 'No-wobble desk contact' }
        ],
        datums: [
          { id: 'A', feature: 'BASE_PAD floor plane (Z=0)', role: 'Tipping stability datum' },
          { id: 'B', feature: 'BASE_YOKE vertical axis', role: 'Primary column datum' }
        ],
        floor_push_N: p.push_N,
        floor_friction: 0.5,
        floor_margin_mm: 8,
        extraMetrics: { head_clearance_mm: zDiffBot, articulated_joints: 2 }
      })
    },
    proposeCandidates() {
      return [
        {
          label: 'Articulated Architect Lamp (340 mm Stem, Brass Joints)',
          summary: 'Weighted steel base with brass rotary dimmer, tilted anodized arms, brass friction elbow, and stepped matte shade.',
          tradeoffs: ['Balanced overhang & tipping margin', 'Compact 230 mm cantilever reach'],
          construction_family: 'desk_lamp',
          parameters: { ...this.default_params }
        },
        {
          label: 'Studio Wide-Reach Task Lamp (400 mm Stem, 280 mm Arm)',
          summary: 'Extended articulated reach with enlarged Ø196 mm weighted base for large drafting/studio desks.',
          tradeoffs: ['Wider illuminated work zone', 'Larger Ø196 mm base footprint'],
          construction_family: 'desk_lamp',
          parameters: { ...this.default_params, base_diameter_mm: 196, stem_height_mm: 400, arm_length_mm: 280 }
        }
      ]
    }
  },

  insulated_tumbler: {
    product_type: 'insulated_tumbler',
    industry: 'drinkware',
    display_name: 'Insulated Stainless Tumbler',
    default_params: {
      diameter_mm: 78,
      height_mm: 195,
      wall_allowance_mm: 5.5,
      material_id: 'SS_304_BRUSHED',
      push_N: 1.5
    },
    compile(raw = {}) {
      const p = { ...this.default_params, ...raw }
      const D = r3(p.diameter_mm), H = r3(p.height_mm), w = r3(p.wall_allowance_mm)
      if (!(D >= 58 && D <= 110)) throw new Error('INVALID_TUMBLER_DIAMETER')
      if (!(H >= 110 && H <= 300)) throw new Error('INVALID_TUMBLER_HEIGHT')

      const ss = resolveAnyMaterial(p.material_id)
      const pad = resolveAnyMaterial('SILICONE_SHORE60')
      const abs = resolveAnyMaterial('ABS_MATTE_CHARCOAL')

      const hPad = 4, hCollar = 16, hLid = 18
      const hBody = r3(H - hPad - hCollar - hLid)
      const partsList = [
        cylPart('BASE_PAD', 'SILICONE_BOOT', pad.id, 'MOLD', 0, 0, 0, D * 0.94, hPad, pad),
        cylPart('OUTER_SHELL', 'VACUUM_VESSEL', ss.id, 'DEEP_DRAW', 0, 0, hPad, D, hBody, ss),
        cylPart('COLLAR', 'THREAD_NECK', ss.id, 'ROLL_FORM', 0, 0, hPad + hBody, D * 0.9, hCollar, { ...ss, color_hex: '#cfd6dc' }),
        cylPart('LID_CAP', 'DRINK_LID', abs.id, 'INJECTION_MOLD', 0, 0, hPad + hBody + hCollar, D * 0.94, hLid, abs)
      ]
      const estCapacityMl = r3((Math.PI * ((D - 2 * w) / 2) ** 2 * (hBody - 10)) / 1000)

      return finalizeGenericGraph({
        product_type: 'insulated_tumbler',
        industry: 'drinkware',
        display_name: 'Insulated Stainless Tumbler',
        parameters: p,
        default_material_id: ss.id,
        partsList,
        interfaces: [
          { id: 'IF_SHELL_COLLAR', parts: ['OUTER_SHELL', 'COLLAR'], method: 'LASER_WELD', axis: 'Z' },
          { id: 'IF_COLLAR_LID', parts: ['COLLAR', 'LID_CAP'], method: 'THREAD_WITH_SILICONE_O_RING', axis: 'Z' }
        ],
        tolerances: [
          { scope: 'cupholder_fit', nominal: `Ø${D} mm`, tolerance_mm: '±0.3', basis: 'Standard automotive cupholder clearance' }
        ],
        datums: [
          { id: 'A', feature: 'BASE_PAD bottom plane (Z=0)', role: 'Resting plane' },
          { id: 'B', feature: 'OUTER_SHELL axis', role: 'Vessel axis' }
        ],
        floor_push_N: p.push_N,
        floor_friction: 0.55,
        floor_margin_mm: 5,
        extraMetrics: { estimated_capacity_ml: estCapacityMl }
      })
    },
    proposeCandidates() {
      return [
        {
          label: 'Commuter 500 mL Tumbler (Ø78 × 195 mm)',
          summary: 'Fits standard 80 mm cupholders with brushed 304 stainless shell and matte sip lid.',
          tradeoffs: ['Cupholder compatible', '~500 mL provisional capacity'],
          construction_family: 'insulated_tumbler',
          parameters: { ...this.default_params }
        },
        {
          label: 'Desktop 680 mL Wide Tumbler (Ø86 × 215 mm)',
          summary: 'Higher capacity wide-mouth vessel for extended desk hydration.',
          tradeoffs: ['~680 mL provisional capacity', 'May exceed narrow car cupholders'],
          construction_family: 'insulated_tumbler',
          parameters: { ...this.default_params, diameter_mm: 86, height_mm: 215 }
        }
      ]
    }
  },

  coffee_machine: {
    product_type: 'coffee_machine',
    industry: 'small_appliances',
    display_name: 'Compact Espresso Coffee Machine',
    default_params: {
      width_mm: 188,
      depth_mm: 308,
      height_mm: 300,
      cup_clearance_mm: 115,
      material_id: 'SS_304_BRUSHED',
      push_N: 8.0
    },
    compile(raw = {}) {
      const p = { ...this.default_params, ...raw }
      const W = r3(p.width_mm), D = r3(p.depth_mm), H = r3(p.height_mm), cupH = r3(p.cup_clearance_mm)
      if (!(W >= 150 && W <= 360)) throw new Error('INVALID_COFFEE_WIDTH')
      if (!(D >= 230 && D <= 450)) throw new Error('INVALID_COFFEE_DEPTH')
      if (!(H >= 240 && H <= 420)) throw new Error('INVALID_COFFEE_HEIGHT')

      const ss = resolveAnyMaterial(p.material_id)
      const abs = resolveAnyMaterial('ABS_MATTE_CHARCOAL')
      const pad = resolveAnyMaterial('SILICONE_SHORE60')
      const chrome = resolveAnyMaterial('CHROME_POLISHED')
      const glass = resolveAnyMaterial('TINTED_GLASS_RESERVOIR')
      const walnut = resolveAnyMaterial('WALNUT_WOOD_TRIM')
      const brass = resolveAnyMaterial('BRUSHED_BRASS_ACCENT')

      const zPlinth = 6, zTrayTop = 36, zGrateTop = 41
      const zHeadBot = r3(zGrateTop + cupH)
      const zSeamBot = r3(H - 26), zDeckBot = r3(H - 23.5), zRailBot = r3(H - 10)
      if (!(zDeckBot - zHeadBot >= 55)) throw new Error('INSUFFICIENT_BREW_HEAD_HEIGHT')

      const rearD = r3(D * 0.56), frontD = r3(D - rearD)
      const tankD = r3(rearD * 0.36), chassisD = r3(rearD - tankD)
      const cx = r3(W / 2), cyGroup = r3(14 + (frontD - 14) / 2)

      // Real boolean drainage slots in stainless CUP_GRATE
      const grateW = r3(W - 22), grateD = r3(frontD - 18)
      const grateMachining = [0.25, 0.5, 0.75].map(f => ({
        kind: 'slot',
        face: 'z_max',
        center_mm: [r3(grateW * f), r3(grateD / 2)],
        size_mm: [r3(grateW * 0.14), r3(grateD * 0.62)],
        depth_mm: 3.5
      }))

      const partsList = [
        bezierZPart('BASE_PLINTH', 'ANTI_SLIP_PLINTH', pad.id, 'MOLD', 6, 6, 0, W - 12, D - 12, zPlinth, 0.14, pad),
        bezierZPart('DRIP_TRAY', 'REMOVABLE_DRIP_TRAY', abs.id, 'INJECTION_MOLD', 2, 0, zPlinth, W - 4, frontD - 1, zTrayTop - zPlinth, 0.14, abs),
        {
          ...boxPart('CUP_GRATE', 'SLOTTED_CUP_PLATFORM', ss.id, 'STAMP_PERF', 11, 9, zTrayTop, grateW, grateD, zGrateTop - zTrayTop, ss),
          machining: grateMachining
        },
        bezierZPart('CHASSIS', 'BRUSHED_MAIN_HOUSING', ss.id, 'SHEET_FORM', 0, frontD, zPlinth, W, chassisD, zSeamBot - zPlinth, 0.12, ss),
        bezierZPart('UPPER_SEAM', 'PARTING_REVEAL', abs.id, 'INJECTION_MOLD', 2, frontD + 2, zSeamBot, W - 4, chassisD - 4, zDeckBot - zSeamBot, 0.12, abs),
        bezierZPart('WATER_TANK', 'REMOVABLE_RESERVOIR', glass.id, 'INJECTION_MOLD', 8, frontD + chassisD + 1, zPlinth + 4, W - 16, tankD - 3, zSeamBot - zPlinth - 4, 0.16, glass),
        bezierZPart('TOP_DECK', 'CUP_WARMER_DECK', ss.id, 'SHEET_FORM', 0, frontD, zDeckBot, W, rearD, zRailBot - zDeckBot, 0.12, ss),
        bezierZPart('CUP_RAIL', 'CUP_WARMER_RIM', chrome.id, 'CNC_MILL', 10, frontD + 10, zRailBot, W - 20, rearD - 20, H - zRailBot, 0.16, chrome),
        bezierZPart('BREW_HEAD', 'GROUP_HEAD_HOUSING', abs.id, 'DIE_CAST', 12, 12, zHeadBot, W - 24, frontD - 12, zRailBot - zHeadBot, 0.16, abs),
        // Iconic front pressure gauge & brew dial protruding forward (-Y)
        orientedCylPart('PRESSURE_GAUGE', 'ANALOG_PRESSURE_GAUGE', chrome.id, 'CNC_TURN', [cx - 20, 11.8, zHeadBot + (zRailBot - zHeadBot) * 0.52 - 20], 40, 10, AXES_Y_NEG, chrome),
        orientedCylPart('BREW_DIAL', 'ROTARY_STEAM_KNOB', brass.id, 'CNC_KNURL', [W - 36, 11.8, zHeadBot + 16], 20, 14, AXES_Y_NEG, brass),
        // Chrome 58 mm group collar, portafilter basket & walnut ergonomic handle
        cylPart('GROUP_COLLAR', 'CHROME_GROUP_RING', chrome.id, 'CNC_TURN', cx, cyGroup, zHeadBot - 14, 66, 14, chrome),
        cylPart('PORTAFILTER_BASKET', 'PORTAFILTER_HEAD', chrome.id, 'CNC_TURN', cx, cyGroup, zHeadBot - 36, 58, 22, chrome),
        orientedCylPart('PORTAFILTER_HANDLE', 'WALNUT_HANDLE', walnut.id, 'WOOD_TURN', [cx - 10, cyGroup - 29.5, zHeadBot - 35], 20, 86, AXES_Y_NEG, walnut),
        cylPart('STEAM_WAND', 'MILK_STEAM_WAND', chrome.id, 'TUBE_BEND', W - 28, frontD - 24, zGrateTop + 26, 9, zHeadBot - zGrateTop - 26, chrome)
      ]

      return finalizeGenericGraph({
        product_type: 'coffee_machine',
        industry: 'small_appliances',
        display_name: 'Compact Espresso Coffee Machine',
        parameters: p,
        default_material_id: ss.id,
        partsList,
        interfaces: [
          { id: 'IF_CHASSIS_TRAY', parts: ['CHASSIS', 'DRIP_TRAY'], method: 'MAGNETIC_SLIDE_DETENT', axis: 'Y' },
          { id: 'IF_CHASSIS_HEAD', parts: ['CHASSIS', 'BREW_HEAD'], method: 'BOLTED_THERMOBLOCK_FRAME', axis: 'Y' },
          { id: 'IF_HEAD_PORTAFILTER', parts: ['GROUP_COLLAR', 'PORTAFILTER_BASKET'], method: 'BAYONET_58MM_EARS', axis: 'Z' },
          { id: 'IF_BASKET_HANDLE', parts: ['PORTAFILTER_BASKET', 'PORTAFILTER_HANDLE'], method: 'M10_THREADED_STUD', axis: 'Y' },
          { id: 'IF_CHASSIS_TANK', parts: ['CHASSIS', 'WATER_TANK'], method: 'BOTTOM_SPRING_VALVE_DOCK', axis: 'Z' }
        ],
        tolerances: [
          { scope: 'group_head_bayonet', nominal: 'Ø58 mm portafilter', tolerance_mm: '±0.10', basis: 'Commercial 58 mm gasket compression (provisional)' },
          { scope: 'cup_clearance', nominal: `${cupH} mm`, tolerance_mm: '±1.0', basis: 'Tall latte mug clearance' }
        ],
        datums: [
          { id: 'A', feature: 'BASE_PLINTH bottom plane (Z=0)', role: 'Countertop datum' },
          { id: 'B', feature: 'GROUP_COLLAR axis', role: 'Extraction coaxial datum' }
        ],
        floor_push_N: p.push_N,
        floor_friction: 0.45,
        floor_margin_mm: 10,
        extraMetrics: { cup_clearance_mm: cupH, portafilter_mm: 58, grate_slots: 3 }
      })
    },
    proposeCandidates() {
      return [
        {
          label: 'Slim Italian Espresso (188 × 308 × 300 mm, 58 mm Portafilter)',
          summary: 'Brushed 304 stainless chassis, smoked reservoir, slotted drip grate, analog pressure gauge, steam wand & walnut portafilter.',
          tradeoffs: ['Fits narrow kitchen counters', 'Commercial 58 mm group compatibility'],
          construction_family: 'coffee_machine',
          parameters: { ...this.default_params }
        },
        {
          label: 'Dual-Cup Barista Espresso (228 × 330 × 325 mm)',
          summary: 'Wider stainless platform for dual-spout simultaneous shots and larger removable water tank.',
          tradeoffs: ['Wider cup warmer and reservoir', '+40 mm countertop width'],
          construction_family: 'coffee_machine',
          parameters: { ...this.default_params, width_mm: 228, depth_mm: 330, height_mm: 325, cup_clearance_mm: 130 }
        }
      ]
    }
  },

  power_tool_housing: {
    product_type: 'power_tool_housing',
    industry: 'power_tools',
    display_name: 'Cordless Drill Driver Housing',
    default_params: {
      barrel_length_mm: 155,
      barrel_diameter_mm: 58,
      handle_height_mm: 120,
      battery_length_mm: 112,
      material_id: 'PC_ABS_YELLOW',
      push_N: 3.0
    },
    compile(raw = {}) {
      const p = { ...this.default_params, ...raw }
      const Lb = r3(p.barrel_length_mm), Db = r3(p.barrel_diameter_mm)
      const Hh = r3(p.handle_height_mm), Lbat = r3(p.battery_length_mm)
      if (!(Lb >= 110 && Lb <= 240)) throw new Error('INVALID_BARREL_LENGTH')
      if (!(Db >= 44 && Db <= 85)) throw new Error('INVALID_BARREL_DIAMETER')

      const bodyMat = resolveAnyMaterial(p.material_id)
      const gripMat = resolveAnyMaterial('SILICONE_SHORE60')
      const steel = resolveAnyMaterial('SS_304_BRUSHED')
      const abs = resolveAnyMaterial('ABS_MATTE_CHARCOAL')

      const batH = 44
      const partsList = [
        boxPart('BATTERY_FOOT', 'BATTERY_PACK', abs.id, 'INJECTION_MOLD', 0, 0, 0, Lbat, 74, batH, abs),
        boxPart('HANDLE', 'ERGONOMIC_GRIP', gripMat.id, 'OVERMOLD_TPE', 34, 17, batH, 48, 40, Hh, gripMat),
        boxPart('MOTOR_BARREL', 'CLAMSHELL_BODY', bodyMat.id, 'INJECTION_MOLD', 12, 8, batH + Hh, Lb, Db, Db, bodyMat),
        boxPart('CHUCK_COLLAR', 'KEYLESS_CHUCK', steel.id, 'CNC_TURN', 12 + Lb, 8 + (Db - 42) / 2, batH + Hh + (Db - 42) / 2, 46, 42, 42, steel),
        boxPart('END_CAP', 'VENT_CAP', abs.id, 'INJECTION_MOLD', 0, 12, batH + Hh + 4, 12, Db - 8, Db - 8, abs)
      ]

      return finalizeGenericGraph({
        product_type: 'power_tool_housing',
        industry: 'power_tools',
        display_name: 'Cordless Drill Driver Housing',
        parameters: p,
        default_material_id: bodyMat.id,
        partsList,
        interfaces: [
          { id: 'IF_BAT_HANDLE', parts: ['BATTERY_FOOT', 'HANDLE'], method: 'SLIDE_LOCK_RAIL', axis: 'X' },
          { id: 'IF_HANDLE_BARREL', parts: ['HANDLE', 'MOTOR_BARREL'], method: 'CLAMSHELL_BOSS_SCREWS', axis: 'Y' },
          { id: 'IF_BARREL_CHUCK', parts: ['MOTOR_BARREL', 'CHUCK_COLLAR'], method: 'GEARBOX_SPINDLE', axis: 'X' }
        ],
        tolerances: [
          { scope: 'clamshell_parting', nominal: 'Y center plane', tolerance_mm: '±0.15', basis: 'Provisional injection mold parting line' }
        ],
        datums: [
          { id: 'A', feature: 'BATTERY_FOOT bottom plane (Z=0)', role: 'Standing datum' },
          { id: 'B', feature: 'MOTOR_BARREL spindle axis', role: 'Drilling axis' }
        ],
        floor_push_N: p.push_N,
        floor_friction: 0.45,
        floor_margin_mm: 5,
        extraMetrics: { overall_tool_length_mm: r3(12 + Lb + 46) }
      })
    },
    proposeCandidates() {
      return [
        {
          label: 'Compact Brushless 12V Housing (155 mm Barrel)',
          summary: 'Short head length for cabinet/tight-space driving with overmolded grip.',
          tradeoffs: ['Compact tight-space clearance', 'Smaller battery base'],
          construction_family: 'power_tool_housing',
          parameters: { ...this.default_params }
        },
        {
          label: 'Heavy-Duty 18V Hammer Housing (185 mm Barrel)',
          summary: 'Longer gearbox barrel and larger battery foot for higher torque stability.',
          tradeoffs: ['Higher torque envelope', '+30 mm head length'],
          construction_family: 'power_tool_housing',
          parameters: { ...this.default_params, barrel_length_mm: 185, barrel_diameter_mm: 64, battery_length_mm: 126 }
        }
      ]
    }
  },

  industrial_enclosure: {
    product_type: 'industrial_enclosure',
    industry: 'industrial_instruments',
    display_name: 'Industrial Instrument Enclosure',
    default_params: {
      width_mm: 240,
      depth_mm: 180,
      height_mm: 95,
      flange_width_mm: 24,
      material_id: 'SHEET_AL_5052',
      push_N: 10.0
    },
    compile(raw = {}) {
      const p = { ...this.default_params, ...raw }
      const W = r3(p.width_mm), D = r3(p.depth_mm), H = r3(p.height_mm), F = r3(p.flange_width_mm)
      if (!(W >= 100 && W <= 600)) throw new Error('INVALID_ENCLOSURE_WIDTH')
      if (!(D >= 80 && D <= 500)) throw new Error('INVALID_ENCLOSURE_DEPTH')
      if (!(H >= 40 && H <= 300)) throw new Error('INVALID_ENCLOSURE_HEIGHT')

      const mainMat = resolveAnyMaterial(p.material_id)
      const bezelMat = resolveAnyMaterial('ABS_MATTE_CHARCOAL')
      const alMat = resolveAnyMaterial('AL_6061_ANODIZED')

      const partsList = [
        boxPart('MOUNT_L', 'MOUNTING_FLANGE', alMat.id, 'SHEET_BEND', 0, 10, 0, F, D - 20, 4, alMat),
        boxPart('CHASSIS', 'MAIN_ENCLOSURE', mainMat.id, 'EXTRUDE_OR_BEND', F, 0, 0, W, D, H, mainMat),
        boxPart('MOUNT_R', 'MOUNTING_FLANGE', alMat.id, 'SHEET_BEND', F + W, 10, 0, F, D - 20, 4, alMat),
        boxPart('FRONT_BEZEL', 'DISPLAY_FRONT_PANEL', bezelMat.id, 'CNC_PANEL', F + 4, -8, 4, W - 8, 8, H - 8, bezelMat),
        boxPart('REAR_BULKHEAD', 'CONNECTOR_PLATE', alMat.id, 'CNC_PANEL', F + 4, D, 4, W - 8, 6, H - 8, alMat)
      ]

      const internalVolL = r3(((W - 8) * (D - 8) * (H - 8)) / 1e6)
      return finalizeGenericGraph({
        product_type: 'industrial_enclosure',
        industry: 'industrial_instruments',
        display_name: 'Industrial Instrument Enclosure',
        parameters: p,
        default_material_id: mainMat.id,
        partsList,
        interfaces: [
          { id: 'IF_FRONT_GASKET', parts: ['CHASSIS', 'FRONT_BEZEL'], method: 'M4_SCREWS_WITH_GASKET', axis: 'Y' },
          { id: 'IF_REAR_BULKHEAD', parts: ['CHASSIS', 'REAR_BULKHEAD'], method: 'M4_SCREWS', axis: 'Y' },
          { id: 'IF_MOUNT_EARS', parts: ['CHASSIS', 'MOUNT_L'], method: 'PEM_STUDS', axis: 'X' }
        ],
        tolerances: [
          { scope: 'panel_cutout', nominal: 'Front/Rear plate', tolerance_mm: '±0.2', basis: 'ISO 2768-m provisional' },
          { scope: 'mounting_pitch', nominal: `${W + F} mm`, tolerance_mm: '±0.25', basis: 'Panel mount hole tolerance' }
        ],
        datums: [
          { id: 'A', feature: 'CHASSIS + MOUNT bottom plane (Z=0)', role: 'Bench/DIN mounting datum' },
          { id: 'B', feature: 'FRONT_BEZEL face', role: 'Operator interface plane' }
        ],
        floor_push_N: p.push_N,
        floor_friction: 0.4,
        floor_margin_mm: 5,
        extraMetrics: { internal_volume_liters: internalVolL }
      })
    },
    proposeCandidates() {
      return [
        {
          label: 'Benchtop Compact Enclosure (240 × 180 × 95 mm)',
          summary: 'Powder-coated 5052 aluminum chassis with front bezel and bolted mounting ears.',
          tradeoffs: ['Compact benchtop footprint (~3.5 L internal)', 'Tighter thermal envelope'],
          construction_family: 'industrial_enclosure',
          parameters: { ...this.default_params }
        },
        {
          label: 'Half-Rack High-Volume Enclosure (280 × 220 × 130 mm)',
          summary: 'Expanded internal PCB/power-supply volume (~7.2 L) with wider mounting base.',
          tradeoffs: ['Generous internal clearance for power modules', 'Larger panel/bench footprint'],
          construction_family: 'industrial_enclosure',
          parameters: { ...this.default_params, width_mm: 280, depth_mm: 220, height_mm: 130 }
        }
      ]
    }
  },

  custom_product: {
    product_type: 'custom_product',
    industry: 'general',
    display_name: 'Feature-Driven Custom Product',
    default_params: {
      product_category: 'custom_product',
      industry: 'consumer_electronics',
      display_name: 'Feature-Driven Custom Product',
      design_intent: '',
      form_style: 'custom',
      material_id: 'AL_6061_ANODIZED',
      housing_cmf_override: null,
      max_overall_height_mm: null,
      max_overall_width_mm: null,
      max_overall_depth_mm: null,
      height_scale: 1.0,
      width_scale: 1.0,
      depth_scale: 1.0,
      push_N: 2.5,
      feature_mapping: [],
      parts_spec: [],
      part_patches: {},
      interfaces: [],
      tolerances: [],
      datums: []
    },
    compile(raw = {}) {
      const p = { ...this.default_params, ...raw }
      const rawSpecs = Array.isArray(p.parts_spec) ? p.parts_spec : []
      if (!rawSpecs.length) {
        throw new Error('CUSTOM_PRODUCT_PARTS_SPEC_REQUIRED: Provide at least one declarative OCCT part in parts_spec')
      }
      if (rawSpecs.length > 32) {
        throw new Error('CUSTOM_PRODUCT_MAX_32_PARTS_EXCEEDED')
      }

      const defaultMat = resolveAnyMaterial(p.material_id || 'AL_6061_ANODIZED')
      const patches = p.part_patches && typeof p.part_patches === 'object' ? p.part_patches : {}

      // Apply part-level patches (modify/remove/add parts cleanly across natural-language edits)
      const mergedSpecs = []
      const seenIds = new Set()
      for (const spec of rawSpecs) {
        if (!spec || !spec.id) throw new Error('CUSTOM_PART_ID_REQUIRED')
        const patch = patches[spec.id]
        if (patch && patch._remove) continue
        const next = patch ? { ...spec, ...patch } : { ...spec }
        seenIds.add(next.id)
        mergedSpecs.push(next)
      }
      for (const [patchId, patch] of Object.entries(patches)) {
        if (!patch || patch._remove || seenIds.has(patchId)) continue
        if (patch.shape || patch.size_mm) {
          mergedSpecs.push({ id: patchId, ...patch })
          seenIds.add(patchId)
        }
      }
      if (!mergedSpecs.length) throw new Error('CUSTOM_PRODUCT_EMPTY_AFTER_PATCHES')

      // Compute raw Z bounds and protrusion height to support exact max_overall_height_mm constraint
      const computePartZ = sp => {
        const axes = resolveOrientationAxes(sp.orientation, sp.axes)
        const o = sp.origin_mm ?? [0, 0, 0]
        const s = sp.size_mm ?? [20, 20, 20]
        let loZ = Infinity, hiZ = -Infinity
        for (const a of [0, s[0]]) for (const b of [0, s[1]]) for (const c of [0, s[2]]) {
          const z = o[2] + a * axes[0][2] + b * axes[1][2] + c * axes[2][2]
          if (z < loZ) loZ = z
          if (z > hiZ) hiZ = z
        }
        return { loZ, hiZ }
      }

      let rawMinZ = Infinity, rawMaxZ = -Infinity, bodyMaxZ = -Infinity
      for (const sp of mergedSpecs) {
        const { loZ, hiZ } = computePartZ(sp)
        rawMinZ = Math.min(rawMinZ, loZ)
        rawMaxZ = Math.max(rawMaxZ, hiZ)
        if (!sp.is_protrusion) bodyMaxZ = Math.max(bodyMaxZ, hiZ)
      }
      if (!Number.isFinite(bodyMaxZ)) bodyMaxZ = rawMaxZ
      const rawOverallH = rawMaxZ - rawMinZ
      const topProtrusionH = Math.max(0, rawMaxZ - bodyMaxZ)

      // Determine effective Z scale so overall height (including top protrusions!) strictly respects max_overall_height_mm or overall_height_mm
      let sx = Number(p.width_scale ?? 1.0)
      let sy = Number(p.depth_scale ?? 1.0)
      let sz = Number(p.height_scale ?? 1.0)
      const targetMaxH = p.overall_height_mm != null
        ? Number(p.overall_height_mm)
        : p.max_overall_height_mm != null && rawOverallH * sz > Number(p.max_overall_height_mm)
          ? Number(p.max_overall_height_mm)
          : null

      let bodyZScale = sz
      let topProtrusionShiftZ = 0
      if (targetMaxH != null && targetMaxH > 0 && rawOverallH > 0) {
        const rawBodySpan = Math.max(10, bodyMaxZ - rawMinZ)
        if (targetMaxH > topProtrusionH + 10) {
          // Keep top protrusion heights intact (e.g., buttons/knobs stay ergonomic) and scale body Z cleanly
          bodyZScale = (targetMaxH - topProtrusionH) / rawBodySpan
          topProtrusionShiftZ = (bodyMaxZ - rawMinZ) * (bodyZScale - 1)
        } else {
          bodyZScale = targetMaxH / rawOverallH
          topProtrusionShiftZ = 0
        }
      }
      if (!(sx > 0.2 && sx <= 4 && sy > 0.2 && sy <= 4 && bodyZScale > 0.2 && bodyZScale <= 4)) {
        throw new Error('INVALID_CUSTOM_PRODUCT_SCALE')
      }

      const housingRoles = new Set([
        'MAIN_HOUSING', 'HOUSING', 'SHELL', 'CHASSIS', 'BODY', 'LOWER_PLINTH',
        'UPPER_CHASSIS', 'TOP_BEZEL', 'FRONT_FRAME', 'REAR_SHELL', 'ENCLOSURE'
      ])

      const partsList = mergedSpecs.map(sp => {
        const id = String(sp.id).trim()
        if (!/^[\w-]{1,64}$/.test(id)) throw new Error(`INVALID_CUSTOM_PART_ID ${id}`)
        const role = String(sp.role || 'PART').toUpperCase()
        const isHousingPart = Boolean(sp.is_housing) || housingRoles.has(role) || /HOUSING|SHELL|CHASSIS|BODY|PLINTH|BEZEL/i.test(id)
        const baseMatId = isHousingPart && p.override_housing_material
          ? p.material_id
          : (sp.material_id || sp.material || p.material_id || defaultMat.id)
        const resolvedMat = resolveAnyMaterial(baseMatId)
        const rawPartPatchCmf = patches[id]?.cmf && typeof patches[id].cmf === 'object' ? patches[id].cmf : null
        const cmfOverride = {
          ...(sp.cmf && typeof sp.cmf === 'object' ? sp.cmf : {}),
          ...(isHousingPart && p.housing_cmf_override ? p.housing_cmf_override : {}),
          ...(rawPartPatchCmf ? rawPartPatchCmf : {})
        }
        const finalCmf = { ...resolvedMat, ...cmfOverride, material_id: resolvedMat.id }

        const axes = resolveOrientationAxes(sp.orientation, sp.axes)
        const rawO = (sp.origin_mm ?? [0, 0, 0]).map(Number)
        const rawS = (sp.size_mm ?? [20, 20, 20]).map(Number)
        const shape = String(sp.shape || sp.profile?.type || 'box').toLowerCase()
        const isTopProtrusion = Boolean(sp.is_protrusion) && computePartZ(sp).loZ >= bodyMaxZ - 0.5

        let o, s
        if (isTopProtrusion && targetMaxH != null && targetMaxH > topProtrusionH + 10) {
          o = [r3(rawO[0] * sx), r3(rawO[1] * sy), r3(rawMinZ + (rawO[2] - rawMinZ) + topProtrusionShiftZ)]
          s = shape === 'cylinder'
            ? [r3(rawS[0] * Math.min(sx, sy)), r3(rawS[0] * Math.min(sx, sy)), r3(rawS[2])]
            : [r3(rawS[0] * sx), r3(rawS[1] * sy), r3(rawS[2])]
        } else {
          const zAligned = Math.abs(axes[2][2]) > 0.9
          o = [r3(rawO[0] * sx), r3(rawO[1] * sy), r3(rawMinZ + (rawO[2] - rawMinZ) * bodyZScale)]
          if (shape === 'cylinder') {
            const dScale = zAligned ? Math.min(sx, sy) : bodyZScale
            const hScale = zAligned ? bodyZScale : sy
            const dVal = r3(rawS[0] * dScale)
            s = [dVal, dVal, r3(rawS[2] * hScale)]
          } else {
            s = zAligned
              ? [r3(rawS[0] * sx), r3(rawS[1] * sy), r3(rawS[2] * bodyZScale)]
              : [r3(rawS[0] * sx), r3(rawS[1] * bodyZScale), r3(rawS[2] * sy)]
          }
        }

        let profile
        let roundedBoxFilletMm = null
        if (shape === 'rounded_box' || shape === 'bezier') {
          const rr = Number(sp.corner_radius_ratio ?? 0.22)
          profile = sp.profile?.type === 'bezier' && Array.isArray(sp.profile.path)
            ? sp.profile
            : { type: 'bezier', path: bezierRoundedRectPath(rr) }
          if (shape === 'rounded_box' && rr > 0 && mergedSpecs.length === 1) {
            const maxR = Math.min(s[0], s[1]) * 0.48
            roundedBoxFilletMm = r3(Math.min(Math.min(s[0], s[1]) * rr, maxR))
          }
        } else if (shape === 'cylinder') {
          profile = { type: 'cylinder' }
          if (s[0] !== s[1]) s[1] = s[0]
        } else if (shape === 'polygon') {
          const pts = sp.points_mm ?? sp.profile?.points_mm
          if (!Array.isArray(pts) || pts.length < 3) throw new Error(`INVALID_POLYGON_PART ${id}`)
          const scaledPts = pts.map(([px, py]) => [r3(px * sx), r3(py * sy)])
          const minPx = Math.min(...scaledPts.map(pt => pt[0]))
          const minPy = Math.min(...scaledPts.map(pt => pt[1]))
          const normPts = scaledPts.map(([px, py]) => [r3(px - minPx), r3(py - minPy)])
          s[0] = r3(Math.max(...normPts.map(pt => pt[0])))
          s[1] = r3(Math.max(...normPts.map(pt => pt[1])))
          profile = { type: 'polygon', points_mm: normPts }
        } else {
          profile = { type: 'box' }
        }

        const partObj = {
          id,
          role,
          material: resolvedMat.id,
          process: sp.process || 'CNC_MILL',
          origin_mm: o,
          size_mm: s,
          axes,
          profile,
          cmf: finalCmf,
          is_protrusion: Boolean(sp.is_protrusion)
        }
        if (Array.isArray(sp.holes) && sp.holes.length) {
          const zAlignedPart = Math.abs(axes[2][2]) > 0.9
          const hxScale = s[0] / Math.max(1e-6, rawS[0])
          const hyScale = s[1] / Math.max(1e-6, rawS[1])
          const hdScale = Math.min(hxScale, hyScale)
          partObj.holes = sp.holes.map(h => {
            const isThrough = Boolean(h.through)
            const nextDepth = isThrough ? s[2] : Math.min(s[2] - 0.1, r3(Number(h.depth ?? s[2]) * (zAlignedPart ? bodyZScale : sy)))
            const rawDia = Number(h.diameter ?? h.d ?? 6)
            return {
              ...h,
              x: r3(Number(h.x) * hxScale),
              y: r3(Number(h.y) * hyScale),
              ...(h.diameter !== undefined ? { diameter: r3(rawDia * Math.min(1, hdScale)) } : {}),
              ...(h.d !== undefined && h.diameter === undefined ? { d: r3(rawDia * Math.min(1, hdScale)) } : {}),
              depth: nextDepth
            }
          })
        }
        if (Array.isArray(sp.hole_arrays) && sp.hole_arrays.length) partObj.hole_arrays = sp.hole_arrays
        if (Array.isArray(sp.fillet_edges) && sp.fillet_edges.length) partObj.fillet_edges = sp.fillet_edges
        if (sp.fillet_mm != null && Number(sp.fillet_mm) > 0) partObj.fillet_mm = Number(sp.fillet_mm)
        else if (roundedBoxFilletMm != null && roundedBoxFilletMm > 0) partObj.fillet_mm = roundedBoxFilletMm
        if (sp.shell_spec && typeof sp.shell_spec === 'object') partObj.shell_spec = sp.shell_spec
        if (Array.isArray(sp.machining) && sp.machining.length) partObj.machining = sp.machining
        if (Array.isArray(sp.drills) && sp.drills.length) partObj.drills = sp.drills
        return partObj
      })

      const featureMapping = Array.isArray(p.feature_mapping) ? p.feature_mapping : []
      const interfaces = Array.isArray(p.interfaces) && p.interfaces.length
        ? p.interfaces
        : partsList.slice(1).map((pt, idx) => ({
            id: `IF_${idx + 1}`,
            parts: [partsList[idx].id, pt.id],
            method: 'STRUCTURAL_INTERFACE',
            axis: 'Z'
          }))

      const tolerances = Array.isArray(p.tolerances) && p.tolerances.length
        ? p.tolerances
        : [{ scope: 'general_prototype', nominal: 'nominal_parts', tolerance_mm: '±0.15', basis: 'Provisional prototype tolerance (confirm before tooling)' }]

      const datums = Array.isArray(p.datums) && p.datums.length
        ? p.datums
        : [{ id: 'A', feature: `${partsList[0].id} bottom plane (Z=0)`, role: 'Primary resting datum' }]

      const graph = finalizeGenericGraph({
        product_type: 'custom_product',
        industry: p.industry || 'consumer_electronics',
        display_name: p.display_name || 'Feature-Driven Custom Product',
        parameters: p,
        default_material_id: defaultMat.id,
        partsList,
        interfaces,
        tolerances,
        datums,
        floor_push_N: Number(p.push_N ?? 2.5),
        floor_friction: 0.55,
        floor_margin_mm: 4,
        extraMetrics: {
          product_category: p.product_category || 'custom_product',
          form_style: p.form_style || 'custom',
          mapped_visual_features: featureMapping.length,
          anti_template_custom_graph: true
        }
      })
      graph.feature_mapping = featureMapping
      return graph
    },
    proposeCandidates() {
      return []
    }
  }
})

export function listProductFamilies({ includeCustom = false } = {}) {
  return Object.values(PRODUCT_FAMILIES)
    .filter(f => includeCustom || f.product_type !== 'custom_product')
    .map(f => ({
      product_type: f.product_type,
      industry: f.industry,
      display_name: f.display_name,
      default_params: f.default_params
    }))
}

const INDUSTRY_PRODUCT_TYPE_ALIASES = Object.freeze({
  panel_furniture: 'stepped_6_bay_bookcase',
  bookcase: 'stepped_6_bay_bookcase',
  consumer_electronics: 'wireless_speaker',
  lighting: 'desk_lamp',
  drinkware: 'insulated_tumbler',
  small_appliances: 'coffee_machine',
  power_tools: 'power_tool_housing',
  industrial_instruments: 'industrial_enclosure'
})

export function normalizeProductType(productType) {
  if (!productType) return productType
  const key = String(productType).trim()
  if (PRODUCT_FAMILIES[key]) return key
  const mapped = INDUSTRY_PRODUCT_TYPE_ALIASES[key.toLowerCase()]
  return mapped || key
}

export function compileProductGraph(productType, params = {}, opts = {}) {
  const resolved = normalizeProductType(productType)
  const family = PRODUCT_FAMILIES[resolved]
  if (!family) throw new Error(`UNSUPPORTED_PRODUCT_TYPE ${productType}`)
  return family.compile(params, opts)
}

function normalizeProcessId(rawProcess, industry) {
  const s = String(rawProcess ?? '').toLowerCase()
  if (s.includes('injection') || s.includes('mold')) return 'injection_molding'
  if (s.includes('sheet') || s.includes('bend') || s.includes('stamp') || s.includes('laser')) return 'sheet_metal'
  if (s.includes('cnc') || s.includes('mill') || s.includes('turn') || s.includes('machin')) return 'cnc_machining'
  if (s.includes('extru')) return 'aluminum_extrusion'
  if (s.includes('additive') || s.includes('3d_print') || s.includes('fdm') || s.includes('sla') || s.includes('sls')) return 'additive_manufacturing'
  if (s.includes('die_cast') || s.includes('cast')) return 'die_casting'
  if (s.includes('panel') || s.includes('wood') || industry === 'panel_furniture') return 'woodworking_panel'
  return null
}

/**
 * Derive orthogonal PartManufacturingSpec records for every part in a compiled construction graph.
 * Explicit partOverrides take precedence; unknown/undeclared process stays null (never guessed).
 */
export function extractPartManufacturingSpecs(compiledGraph, {
  product_id = null,
  revision_id = null,
  geometry_ref = null,
  part_overrides = {}
} = {}) {
  const domain = getProductDomainProfile(compiledGraph.product_type)
  const specs = {}
  if (compiledGraph.use_profile_assembly) {
    const matId = compiledGraph.default_material_id ?? compiledGraph.parameters?.material_id ?? null
    for (const [partId, panel] of Object.entries(compiledGraph.inputs?.panels ?? {})) {
      const ov = part_overrides[partId] ?? {}
      specs[partId] = createPartManufacturingSpec({
        part_id: partId,
        product_id,
        revision_id,
        functional_role: 'panel_member',
        material_id: ov.material_id ?? matId,
        process_id: ov.process_id ?? 'woodworking_panel',
        geometry_ref: ov.geometry_ref ?? geometry_ref,
        dimensional_constraints: {
          thickness_mm: panel.thickness_mm ?? compiledGraph.parameters?.thickness_mm ?? null,
          ...(ov.dimensional_constraints ?? {})
        },
        manufacturing_constraints: {
          shelf_load_N: compiledGraph.parameters?.shelf_load_N ?? null,
          deflection_limit_mm: compiledGraph.parameters?.deflection_limit_mm ?? null,
          ...(ov.manufacturing_constraints ?? {})
        }
      })
    }
    return { domain_id: domain?.domain_id ?? null, parts: specs }
  }

  for (const part of compiledGraph.parts_manifest ?? []) {
    const ov = part_overrides[part.id] ?? {}
    const partCmf = compiledGraph.cmf_by_part?.[part.id] ?? {}
    specs[part.id] = createPartManufacturingSpec({
      part_id: part.id,
      product_id,
      revision_id,
      functional_role: part.role ?? null,
      material_id: ov.material_id ?? part.material ?? compiledGraph.default_material_id ?? null,
      process_id: ov.process_id ?? normalizeProcessId(part.process, compiledGraph.industry),
      geometry_ref: ov.geometry_ref ?? geometry_ref,
      temper: ov.temper ?? null,
      surface_treatment: ov.surface_treatment ?? partCmf.surface_treatment ?? null,
      coating_thickness_um: ov.coating_thickness_um ?? partCmf.coating_thickness_um ?? null,
      appearance_color_hex: ov.color_hex ?? partCmf.color_hex ?? null,
      dimensional_constraints: {
        size_mm: part.size_mm ?? null,
        ...(ov.dimensional_constraints ?? {})
      },
      manufacturing_constraints: {
        ...(ov.manufacturing_constraints ?? {})
      }
    })
  }
  // Include any explicitly declared part overrides not in the default manifest
  for (const [ovPartId, ov] of Object.entries(part_overrides ?? {})) {
    if (ovPartId === '__DEFAULT__' || specs[ovPartId]) continue
    specs[ovPartId] = createPartManufacturingSpec({
      part_id: ovPartId,
      product_id,
      revision_id,
      functional_role: ov.functional_role ?? null,
      material_id: ov.material_id ?? compiledGraph.default_material_id ?? null,
      process_id: ov.process_id ?? null,
      geometry_ref: ov.geometry_ref ?? geometry_ref,
      temper: ov.temper ?? null,
      surface_treatment: ov.surface_treatment ?? null,
      coating_thickness_um: ov.coating_thickness_um ?? null,
      appearance_color_hex: ov.color_hex ?? null,
      dimensional_constraints: { ...(ov.dimensional_constraints ?? {}) },
      manufacturing_constraints: { ...(ov.manufacturing_constraints ?? {}) }
    })
  }
  return { domain_id: domain?.domain_id ?? null, parts: specs }
}

export function proposeProductCandidates(productType, intent = null) {
  const family = PRODUCT_FAMILIES[productType]
  if (!family) throw new Error(`UNSUPPORTED_PRODUCT_TYPE ${productType}`)
  return family.proposeCandidates(intent)
}

export function runGenericEngineeringChecks(graph) {
  const checks = []
  if (graph.floor_check_inputs) {
    const receipt = compute('engineering.floor_equilibrium', graph.floor_check_inputs)
    const cases = receipt.result.load_cases
    const fails = Object.entries(cases).filter(([, c]) => c.status !== 'WITHIN_ASSUMPTIONS')
    checks.push({
      check_id: 'FLOOR_EQUILIBRIUM',
      target: 'floor',
      algorithm: receipt.algorithm,
      status: fails.length ? 'FAIL' : 'PASS',
      load_cases: Object.fromEntries(
        Object.entries(cases).map(([k, v]) => [k, { status: v.status, min_edge_mm: v.minimum_edge_distance_mm }])
      ),
      input_sha256: receipt.input_sha256,
      result_sha256: receipt.result_sha256,
      implementation_sha256: receipt.backend.implementation_sha256
    })
  }
  // Explicitly record L3 domain checks not yet implemented for non-furniture industries (honest INCOMPLETE)
  checks.push({
    check_id: 'DOMAIN_L3_MANUFACTURING_CHECKS',
    target: graph.product_type,
    algorithm: 'domain_completeness_guard',
    status: 'INCOMPLETE',
    note: `Industry "${graph.industry}" L3 domain-specific process/thermal/drop/regulatory checks are not yet implemented; prototype geometry and stability only.`
  })
  return checks
}

/**
 * Evaluates the three frozen Product Vision v1.0 completion states strictly from real evidence:
 * - NOT_READY
 * - PROTOTYPE_COMPLETE
 * - ENGINEERING_COMPLETE
 * - PRODUCTION_READY (never granted automatically from digital checks alone)
 */
export function evaluateCompletionState(livingState) {
  const hasCommittedRev = (livingState?.current_revision?.revision ?? 0) > 0 && Boolean(livingState?.current_revision?.revision_sha256)
  const hasParts = (livingState?.product_structure?.committed?.part_ids?.length ?? 0) > 0
  const geomPass = livingState?.verification_status?.active_candidate_geometry === 'PASS'
  const engStatus = livingState?.verification_status?.active_candidate_engineering
  const blockingUnknowns = (livingState?.unknowns ?? []).filter(u => u.blocking)
  const blockingIssues = (livingState?.known_issues ?? []).filter(i => i.severity === 'BLOCKER' && i.status === 'FAIL')
  const hasProductionSignoff = (livingState?.decision_records ?? []).some(
    r => r.kind === 'PRODUCTION_RELEASE_APPROVAL' && r.approved === true && r.revision_sha256 === livingState?.current_revision?.revision_sha256
  )

  if (!hasCommittedRev || !hasParts || !geomPass) {
    return {
      state: 'IN_PROGRESS',
      label: 'In Progress (Exploration)',
      prototype_complete: false,
      engineering_complete: false,
      production_ready: false,
      reasons: ['Requires committed parametric DesignRevision with verified OCCT geometry']
    }
  }

  const engComplete =
    engStatus === 'PASS_WITHIN_ASSUMPTIONS' &&
    blockingUnknowns.length === 0 &&
    blockingIssues.length === 0 &&
    !livingState?.verification_status?.active_candidate_stale

  if (!engComplete) {
    const reasons = []
    if (blockingUnknowns.length) reasons.push(`${blockingUnknowns.length} blocking UNKNOWN engineering parameter(s)`)
    if (blockingIssues.length) reasons.push(`${blockingIssues.length} failing engineering/geometry blocker(s)`)
    if (engStatus !== 'PASS_WITHIN_ASSUMPTIONS') reasons.push(`Engineering verification status is ${engStatus ?? 'INCOMPLETE'}`)
    return {
      state: 'PROTOTYPE_COMPLETE',
      label: 'Prototype Complete',
      prototype_complete: true,
      engineering_complete: false,
      production_ready: false,
      reasons
    }
  }

  if (hasProductionSignoff) {
    return {
      state: 'PRODUCTION_READY',
      label: 'Production Ready',
      prototype_complete: true,
      engineering_complete: true,
      production_ready: true,
      reasons: ['Verified engineering closure plus explicit human production release sign-off']
    }
  }

  return {
    state: 'ENGINEERING_COMPLETE',
    label: 'Engineering Complete',
    prototype_complete: true,
    engineering_complete: true,
    production_ready: false,
    reasons: ['Digital engineering checks verified; physical stock/sample check and human production sign-off remain outside digital scope']
  }
}
