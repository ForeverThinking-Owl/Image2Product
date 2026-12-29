import { readFileSync } from 'node:fs'

const SUPPLY_PATH = new URL('./data/materials.json', import.meta.url)
const SUPPLY_CATALOG = JSON.parse(readFileSync(SUPPLY_PATH, 'utf8'))
function listCatalogMaterials() {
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
      source: r.source
    }))
}
import { resolveMaterialProcessability, listMaterialProcessability } from './processes.mjs'
export const MATERIALS = Object.freeze({
  AL_6061_ANODIZED: {
    id: 'AL_6061_ANODIZED',
    name: '6061 Anodized Aluminum (Temper Unspecified)',
    base_alloy: 'AL_6061',
    temper: 'UNKNOWN',
    surface_treatment: 'ANODIZED_TYPE_II',
    coating_thickness_um: 15,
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
    name: 'Oiled American Walnut',
    density_kg_m3: 640,
    finish: 'SATIN_OIL_WOOD',
    color_hex: '#6d472c',
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.28,
    clearcoat_roughness: 0.35,
    surface_pattern: 'walnut_wood',
    source: 'Nominal Juglans nigra kiln-dried density (provisional)'
  },
  WARM_LED_DIFFUSER: {
    id: 'WARM_LED_DIFFUSER',
    name: 'Frosted Polycarbonate Optical Diffuser',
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

export function visualFields(input,{reset=false}={}){
  if(input==null)return {}
  if(typeof input!=='object'||Array.isArray(input))throw Error('INVALID_CMF')
  const fields={}
  for(const [key,v] of Object.entries(input)){
    let valid=false
    if(key==='color_hex'||key==='emissive_hex')valid=typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)
    else if(['roughness','metalness','clearcoat','clearcoat_roughness','emissive_intensity'].includes(key))
      valid=Number.isFinite(v)&&v>=0&&v<=1
    else if(key==='grain_angle_deg')valid=Number.isFinite(v)&&Math.abs(v)<=360
    else if(key==='grain_scale_mm')valid=Number.isFinite(v)&&v>=1&&v<=10000
    else if(key==='grain_seed')valid=Number.isSafeInteger(v)&&v>=0&&v<=65535
    else if(key==='finish')valid=typeof v==='string'&&v.trim()&&v.length<=120
    else if(key==='surface_pattern')valid=['neutral','wood','birch_wood','walnut_wood','brushed_metal','acoustic_weave','fabric','matte_soft','clear_glass'].includes(v)
    else throw Error('NOT_A_VISUAL_FIELD '+key)
    if(!valid&&!(reset&&v===null))throw Error('INVALID_CMF '+key)
    fields[key]=v&&key.endsWith('_hex')?v.toUpperCase():v
  }
  return fields
}

export function resolveAnyMaterial(materialId) {
  if (materialId === 'UNSPECIFIED') return { id: materialId, name: 'Unspecified', density_kg_m3: null, source: 'UNKNOWN', color_source:'PLACEHOLDER', color_hex: '#aaaaaa' }
  if (Object.hasOwn(MATERIALS, materialId)) return MATERIALS[materialId]
  const wood = listCatalogMaterials().find(m => m.id === materialId)
  if (wood) {
    return {
      id: wood.id,
      name: wood.specification,
      density_kg_m3: wood.density_kg_m3,
      thickness_mm: wood.thickness_mm,
      surface_pattern:'wood',
      finish: 'CLEAR_MATTE',
      color_hex: '#c7aa84',
      roughness: 0.76,
      metalness: 0.02,
      source: wood.source
    }
  }
  const material=resolveMaterialProcessability(materialId)
  if (material) return {id:materialId,name:material.material_id,source:material.source,
    density_kg_m3:material.density_kg_m3 ?? null,color_source:'PLACEHOLDER',color_hex:'#aaaaaa'}
  throw Error('UNKNOWN_MATERIAL '+materialId)
}

export function listAllMaterials() {
  return [
    ...listCatalogMaterials().map(w => resolveAnyMaterial(w.id)),
    ...Object.values(MATERIALS),
    ...listMaterialProcessability().filter(m=>!Object.hasOwn(MATERIALS,m.material_id))
      .map(m=>resolveAnyMaterial(m.material_id))
  ]
}
