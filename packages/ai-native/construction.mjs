import { readFileSync } from 'node:fs'

const SUPPLY_PATH = new URL('../../skills/image2product/scripts/i2p_domain/supply_catalog.json', import.meta.url)
const SUPPLY_CATALOG = JSON.parse(readFileSync(SUPPLY_PATH, 'utf8'))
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
      source: r.source
    }))
}

export function getCatalogMaterial(materialId) {
  const mat = listCatalogMaterials().find(m => m.id === materialId)
  if (!mat) throw new Error(`UNKNOWN_CATALOG_MATERIAL ${materialId}`)
  return mat
}
