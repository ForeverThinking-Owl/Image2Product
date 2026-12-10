/**
 * Parts plan: the durable description of what an object is made of.
 *
 * The plan is data. The mesh is a build product, reproducible from the plan;
 * the plan is what a person edits when they want a different ear. Everything
 * here is validated before a single Blender byte is spent.
 */
export const PARTS_SCHEMA_VERSION = 'i2p-parts/1.0'
export const PRIMITIVES = ['ellipsoid', 'box', 'curve']
export const MAX_PARTS = 200
export const NAME_PATTERN = /^[a-z][a-z0-9_]{0,40}$/

const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value)
const isVector = (value, length) => Array.isArray(value) && value.length === length && value.every(isFiniteNumber)
const isPositive = (value, length) => isVector(value, length) && value.every((entry) => entry > 0)

function checkColour(text) {
  return typeof text === 'string' && /^#[0-9a-fA-F]{6}$/.test(text)
}

/** Validate a plan; returns field-path errors (empty means usable). */
export function validateParts(input) {
  const errors = []
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return ['plan must be an object']
  }
  const materials = input.materials
  if (!materials || typeof materials !== 'object' || Array.isArray(materials)) {
    errors.push('materials must be an object of name -> {color, roughness}')
  } else {
    for (const [name, spec] of Object.entries(materials)) {
      if (!spec || typeof spec !== 'object') {
        errors.push('materials.' + name + ' must be an object')
        continue
      }
      if (!checkColour(spec.color)) errors.push('materials.' + name + '.color must be #rrggbb')
      if (spec.roughness !== undefined && (!isFiniteNumber(spec.roughness) || spec.roughness < 0 || spec.roughness > 1)) {
        errors.push('materials.' + name + '.roughness must be 0..1')
      }
    }
  }
  if (input.texture !== undefined && !['flat', 'photo'].includes(input.texture)) {
    errors.push('texture must be "flat" or "photo"')
  }
  if (input.fur_material !== undefined && (typeof input.fur_material !== 'string' || !(materials && input.fur_material in materials))) {
    errors.push('fur_material must name a material')
  }

  const parts = input.parts
  if (!Array.isArray(parts) || parts.length === 0) {
    errors.push('parts must be a non-empty array')
    return errors
  }
  if (parts.length > MAX_PARTS) errors.push('parts must contain at most ' + MAX_PARTS + ' entries')

  const seen = new Set()
  parts.forEach((part, index) => {
    const at = 'parts[' + index + ']'
    if (!part || typeof part !== 'object' || Array.isArray(part)) {
      errors.push(at + ' must be an object')
      return
    }
    if (typeof part.name !== 'string' || !NAME_PATTERN.test(part.name)) {
      errors.push(at + '.name must match ' + NAME_PATTERN)
    } else if (seen.has(part.name)) {
      errors.push(at + '.name is a duplicate: ' + part.name)
    } else {
      seen.add(part.name)
    }
    const primitive = part.primitive ?? 'ellipsoid'
    if (!PRIMITIVES.includes(primitive)) {
      errors.push(at + '.primitive must be one of ' + PRIMITIVES.join(', '))
      return
    }
    if (typeof part.material !== 'string' || !(materials && part.material in materials)) {
      errors.push(at + '.material must name a material')
    }
    if (part.surface !== undefined && !['fur', 'skin'].includes(part.surface)) {
      errors.push(at + '.surface must be "fur" or "skin"')
    }
    if (primitive === 'curve') {
      if (!Array.isArray(part.points) || part.points.length < 2 || part.points.length > 16) {
        errors.push(at + '.points must contain 2..16 entries')
      } else {
        part.points.forEach((point, pIndex) => {
          if (!point || typeof point !== 'object' || !isVector(point.at, 3)) {
            errors.push(at + '.points[' + pIndex + '].at must be [x, y, z]')
          }
          if (point.radius !== undefined && (!isFiniteNumber(point.radius) || point.radius <= 0)) {
            errors.push(at + '.points[' + pIndex + '].radius must be positive')
          }
        })
      }
      if (!isFiniteNumber(part.width) || part.width <= 0) errors.push(at + '.width must be positive')
      if (part.flatten !== undefined && (!isFiniteNumber(part.flatten) || part.flatten <= 0)) {
        errors.push(at + '.flatten must be positive')
      }
    } else {
      if (!isVector(part.position, 3)) errors.push(at + '.position must be [x, y, z]')
      if (!isPositive(part.size, 3)) errors.push(at + '.size must be three positive numbers')
      if (part.rotation !== undefined && !isVector(part.rotation, 3)) errors.push(at + '.rotation must be [x, y, z]')
    }
  })
  return errors
}

/** Fill defaults and drop nothing silently: what is kept is exactly what was sent. */
export function normalizeParts(input) {
  return {
    schema_version: PARTS_SCHEMA_VERSION,
    texture: input.texture === 'photo' ? 'photo' : 'flat',
    fur_material: input.fur_material ?? null,
    materials: Object.fromEntries(Object.entries(input.materials ?? {}).map(([name, spec]) => [name, {
      color: spec.color,
      roughness: spec.roughness ?? 0.9,
    }])),
    parts: input.parts.map((part) => {
      const primitive = part.primitive ?? 'ellipsoid'
      if (primitive === 'curve') {
        return {
          name: part.name,
          primitive,
          material: part.material,
          surface: part.surface ?? 'skin',
          width: part.width,
          flatten: part.flatten ?? 1,
          points: part.points.map((point) => ({ at: point.at, radius: point.radius ?? 1 })),
        }
      }
      return {
        name: part.name,
        primitive,
        material: part.material,
        surface: part.surface ?? 'skin',
        position: part.position,
        size: part.size,
        rotation: part.rotation ?? [0, 0, 0],
      }
    }),
  }
}
