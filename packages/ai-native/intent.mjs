// Structured Product Intent Representation with strict epistemic provenance.
import { createHash } from 'node:crypto'

export const INTENT_STATUSES = Object.freeze([
  'USER_STATED',
  'VISUALLY_OBSERVED',
  'AI_INFERRED',
  'AI_PROPOSED',
  'USER_CONFIRMED',
  'UNKNOWN'
])

const CONFIRMED_SET = new Set(['USER_STATED', 'USER_CONFIRMED'])
const VALID_STATUS_SET = new Set(INTENT_STATUSES)

export function nowIso() {
  return new Date().toISOString()
}

export function stableHash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function createIntentField({
  value = null,
  status = 'UNKNOWN',
  source = 'unspecified',
  confidence = 0,
  scope = 'product',
  updated_at = nowIso(),
  note = null,
  unit = null,
  why_it_matters = null,
  blocking = false
} = {}) {
  if (!VALID_STATUS_SET.has(status)) {
    throw new Error(`INVALID_INTENT_STATUS ${status}`)
  }
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new Error(`INVALID_INTENT_CONFIDENCE ${confidence}`)
  }
  if (typeof source !== 'string' || !source.trim()) {
    throw new Error('INTENT_SOURCE_REQUIRED')
  }
  if (typeof scope !== 'string' || !scope.trim()) {
    throw new Error('INTENT_SCOPE_REQUIRED')
  }
  return {
    value,
    status,
    source: source.trim(),
    confidence: +confidence.toFixed(4),
    scope: scope.trim(),
    updated_at,
    ...(unit ? { unit } : {}),
    ...(note ? { note } : {}),
    ...(why_it_matters ? { why_it_matters } : {}),
    ...(blocking ? { blocking: true } : {})
  }
}

export function isConfirmedRequirement(field) {
  return Boolean(field && CONFIRMED_SET.has(field.status) && field.value !== null && field.value !== undefined)
}

export function confirmIntentField(field, { value, actor = 'user', source = 'user_confirmation', note = null } = {}) {
  if (!field) throw new Error('INTENT_FIELD_NOT_FOUND')
  const nextValue = value !== undefined ? value : field.value
  if (nextValue === null || nextValue === undefined) {
    throw new Error('CANNOT_CONFIRM_EMPTY_VALUE')
  }
  return createIntentField({
    ...field,
    value: nextValue,
    status: 'USER_CONFIRMED',
    source: `${source}:${actor}`,
    confidence: 1,
    updated_at: nowIso(),
    note: note ?? field.note ?? 'Confirmed explicitly by user',
    blocking: false
  })
}

function toMm(numText, unitText) {
  const n = Number(numText)
  if (!Number.isFinite(n) || n <= 0) return null
  const u = (unitText || 'mm').toLowerCase()
  if (u === 'cm' || u === '厘米') return +(n * 10).toFixed(3)
  if (u === 'm' || u === '米') return +(n * 1000).toFixed(3)
  return +n.toFixed(3)
}

function matchDim(text, patterns) {
  for (const re of patterns) {
    const m = re.exec(text)
    if (m) {
      const val = toMm(m[1], m[2])
      if (val !== null) return { value: val, matched: m[0] }
    }
  }
  return null
}

/**
 * Deterministically extracts structured Product Intent fields from natural language,
 * optional visual/sketch observations, and explicit user metadata.
 * AI inferences/proposals are strictly tagged AI_INFERRED / AI_PROPOSED and never promoted
 * into confirmed_requirements without explicit user confirmation.
 */
export function buildProductIntent({
  natural_language = '',
  visual_observations = [],
  sketch_notes = [],
  existing_intent = null,
  source_ref = 'user_prompt'
} = {}) {
  const ts = nowIso()
  const text = String(natural_language || '').trim()
  const prevFields = existing_intent?.fields ? structuredClone(existing_intent.fields) : {}
  const fields = { ...prevFields }
  const sources = Array.isArray(existing_intent?.sources) ? [...existing_intent.sources] : []

  if (text) {
    sources.push({
      kind: 'natural_language',
      ref: source_ref,
      excerpt: text.slice(0, 400),
      recorded_at: ts
    })
  }

  for (const obs of visual_observations) {
    if (!obs || typeof obs !== 'object' || !obs.field) continue
    sources.push({
      kind: obs.modality === 'sketch' ? 'sketch' : 'image',
      ref: obs.source ?? 'host_visual_observation',
      excerpt: String(obs.summary ?? obs.field).slice(0, 240),
      recorded_at: ts
    })
    fields[obs.field] = createIntentField({
      value: obs.value,
      status: 'VISUALLY_OBSERVED',
      source: obs.source ?? 'host_visual_observation',
      confidence: obs.confidence ?? 0.75,
      scope: obs.scope ?? 'visual_reference',
      unit: obs.unit ?? null,
      note: obs.note ?? null,
      updated_at: ts
    })
  }

  for (const note of sketch_notes) {
    if (!note) continue
    sources.push({
      kind: 'sketch',
      ref: 'user_sketch_note',
      excerpt: String(note).slice(0, 240),
      recorded_at: ts
    })
  }

  // 1. Product family / topology cues
  const steppedCue = /阶梯|梯形|stepped|stair/i.test(text)
  const sixBayCue = /六格|6\s*格|six[- ]?bay|6[- ]?bay|3[- ]?2[- ]?1/i.test(text)
  if (steppedCue || sixBayCue) {
    fields.product_topology = createIntentField({
      value: 'stepped_6_bay_bookcase',
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'product_topology',
      note: 'User requested a stepped / 6-bay bookcase layout',
      updated_at: ts
    })
    fields.bay_layout = createIntentField({
      value: [3, 2, 1],
      status: sixBayCue ? 'USER_STATED' : 'AI_INFERRED',
      source: sixBayCue ? source_ref : 'intent_parser:stepped_default',
      confidence: sixBayCue ? 1 : 0.75,
      scope: 'product_topology',
      note: sixBayCue ? '6 bays arranged in 3-2-1 stepped rows' : 'Inferred 3-2-1 stepped 6-bay layout',
      updated_at: ts
    })
  } else if (!fields.product_topology) {
    fields.product_topology = createIntentField({
      value: 'stepped_6_bay_bookcase',
      status: 'AI_INFERRED',
      source: 'intent_parser:default_bookcase',
      confidence: 0.6,
      scope: 'product_topology',
      updated_at: ts
    })
  }

  // 2. Dimensional requirements (target item height, bay height, bay width, total width, depth, thickness)
  const binderHeight = matchDim(text, [
    /(?:文件夹|A4|书|binder|book)[^0-9]{0,16}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i,
    /(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)[^0-9]{0,10}(?:高(?:的)?(?:文件夹|书)|tall\s*(?:binder|book)|binder)/i
  ])
  if (binderHeight) {
    fields.target_item_height_mm = createIntentField({
      value: binderHeight.value,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'opening_clearance',
      unit: 'mm',
      note: `Extracted from "${binderHeight.matched}"`,
      updated_at: ts
    })
    // Propose bay clear height with practical hand clearance (+15 mm) — explicitly AI_PROPOSED, not confirmed.
    if (!fields.bay_height_mm || !isConfirmedRequirement(fields.bay_height_mm)) {
      fields.bay_height_mm = createIntentField({
        value: Math.ceil((binderHeight.value + 15) / 5) * 5,
        status: 'AI_PROPOSED',
        source: 'intent_parser:clearance_rule',
        confidence: 0.8,
        scope: 'opening_clearance',
        unit: 'mm',
        note: `Proposed clear bay height = item height (${binderHeight.value} mm) + >=15 mm clearance`,
        updated_at: ts
      })
    }
  }

  const explicitBayHeight = matchDim(text, [
    /(?:每格净高|格高|层高|bay\s*height|opening\s*height)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i
  ])
  if (explicitBayHeight) {
    fields.bay_height_mm = createIntentField({
      value: explicitBayHeight.value,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'opening_clearance',
      unit: 'mm',
      note: `Extracted from "${explicitBayHeight.matched}"`,
      updated_at: ts
    })
  }

  const bayWidth = matchDim(text, [
    /(?:每格净宽|格宽|bay\s*width|opening\s*width)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i
  ])
  if (bayWidth) {
    fields.bay_width_mm = createIntentField({
      value: bayWidth.value,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'opening_clearance',
      unit: 'mm',
      note: `Extracted from "${bayWidth.matched}"`,
      updated_at: ts
    })
  }

  const maxWidth = matchDim(text, [
    /(?:总宽|宽度|宽(?:不超过|限|约|为|改(?:成|到|为))?|max\s*width|total\s*width|width)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i,
    /(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)\s*(?:宽|wide)/i
  ])
  if (maxWidth) {
    fields.max_width_mm = createIntentField({
      value: maxWidth.value,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'envelope',
      unit: 'mm',
      note: `Extracted from "${maxWidth.matched}"`,
      updated_at: ts
    })
  }

  const depth = matchDim(text, [
    /(?:总深|深度|进深|深(?:度)?(?:改(?:成|到|为)|为|约)?|depth)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i,
    /(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)\s*(?:深|deep)/i
  ])
  if (depth) {
    fields.depth_mm = createIntentField({
      value: depth.value,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'envelope',
      unit: 'mm',
      note: `Extracted from "${depth.matched}"`,
      updated_at: ts
    })
  }

  const thickness = matchDim(text, [
    /(?:板厚|厚度|panel\s*thickness|thickness)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i,
    /(\d+(?:\.\d+)?)\s*(mm|毫米)\s*(?:厚|桦木|多层板|实木板|密度板|刨花板|birch|plywood|mdf)/i
  ])
  if (thickness) {
    fields.thickness_mm = createIntentField({
      value: thickness.value,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'stock_material',
      unit: 'mm',
      note: `Extracted from "${thickness.matched}"`,
      updated_at: ts
    })
  }

  // 3. Material cues
  if (/桦木|birch|plywood|多层板/i.test(text)) {
    const tVal = fields.thickness_mm?.value ?? 18
    const matId = tVal >= 21 ? 'METSA_BIRCH_21' : tVal <= 15 ? 'METSA_BIRCH_15' : 'METSA_BIRCH_18'
    fields.material_preference = createIntentField({
      value: matId,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 0.95,
      scope: 'stock_material',
      note: 'User specified birch plywood',
      updated_at: ts
    })
  } else if (/密度板|MDF/i.test(text)) {
    fields.material_preference = createIntentField({
      value: 'EGGER_MDF_18',
      status: 'USER_STATED',
      source: source_ref,
      confidence: 0.95,
      scope: 'stock_material',
      note: 'User specified MDF board',
      updated_at: ts
    })
  } else if (/刨花板|颗粒板|particleboard|P2/i.test(text)) {
    fields.material_preference = createIntentField({
      value: 'EGGER_P2_18',
      status: 'USER_STATED',
      source: source_ref,
      confidence: 0.95,
      scope: 'stock_material',
      note: 'User specified P2 particleboard',
      updated_at: ts
    })
  }

  // 4. Load & deflection cues
  const loadMatch = /(?:每格|单格|层板|承重|载荷|load)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(kg|公斤|N|牛)/i.exec(text)
  if (loadMatch) {
    const raw = Number(loadMatch[1])
    const isKg = /kg|公斤/i.test(loadMatch[2])
    const loadN = isKg ? +(raw * 9.80665).toFixed(3) : +raw.toFixed(3)
    fields.shelf_load_N = createIntentField({
      value: loadN,
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'engineering_load',
      unit: 'N',
      note: `Extracted from "${loadMatch[0]}"`,
      updated_at: ts
    })
  }

  const deflMatch = /(?:挠度|弯曲|deflection)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|毫米)/i.exec(text)
  if (deflMatch) {
    fields.deflection_limit_mm = createIntentField({
      value: Number(deflMatch[1]),
      status: 'USER_STATED',
      source: source_ref,
      confidence: 1,
      scope: 'engineering_limit',
      unit: 'mm',
      note: `Extracted from "${deflMatch[0]}"`,
      updated_at: ts
    })
  }

  // 5. Explicit UNKNOWN markers for critical unstated engineering/product inputs
  const requiredUnknownDefs = [
    {
      key: 'shelf_load_N',
      scope: 'engineering_load',
      unit: 'N',
      why_it_matters: 'Required to verify shelf bending and deflection limits per bay without assuming loads',
      blocking: true
    },
    {
      key: 'deflection_limit_mm',
      scope: 'engineering_limit',
      unit: 'mm',
      why_it_matters: 'Required to evaluate whether computed shelf deflection is acceptable',
      blocking: true
    },
    {
      key: 'depth_mm',
      scope: 'envelope',
      unit: 'mm',
      why_it_matters: 'Controls usable shelf depth for books/binders and tipping stability footprint',
      blocking: false
    },
    {
      key: 'material_preference',
      scope: 'stock_material',
      unit: null,
      why_it_matters: 'Determines board density, elastic modulus, mass, and machining tolerances',
      blocking: false
    },
    {
      key: 'wall_anchoring',
      scope: 'stability_restraint',
      unit: null,
      why_it_matters: 'Determines whether freestanding floor equilibrium alone must carry horizontal push loads',
      blocking: false
    }
  ]

  for (const def of requiredUnknownDefs) {
    if (!fields[def.key]) {
      fields[def.key] = createIntentField({
        value: null,
        status: 'UNKNOWN',
        source: 'intent_gap_detector',
        confidence: 0,
        scope: def.scope,
        unit: def.unit,
        why_it_matters: def.why_it_matters,
        blocking: def.blocking,
        updated_at: ts
      })
    }
  }

  // 6. Propose default envelope parameters where not stated — strictly AI_PROPOSED
  if (!fields.bay_height_mm) {
    fields.bay_height_mm = createIntentField({
      value: 330,
      status: 'AI_PROPOSED',
      source: 'intent_parser:default_bookcase_proportion',
      confidence: 0.65,
      scope: 'opening_clearance',
      unit: 'mm',
      note: 'Proposed nominal bay clear height when not specified by user',
      updated_at: ts
    })
  }
  if (!fields.bay_width_mm) {
    const tVal = fields.thickness_mm?.value ?? 18
    const fromMax = fields.max_width_mm?.value
      ? Math.floor((fields.max_width_mm.value - 4 * tVal) / 3)
      : 280
    fields.bay_width_mm = createIntentField({
      value: Math.max(220, Math.min(360, fromMax)),
      status: 'AI_PROPOSED',
      source: fields.max_width_mm?.value ? 'intent_parser:derived_from_max_width' : 'intent_parser:default_proportion',
      confidence: fields.max_width_mm?.value ? 0.85 : 0.65,
      scope: 'opening_clearance',
      unit: 'mm',
      note: fields.max_width_mm?.value
        ? `Derived 3-bay clear width to stay within ${fields.max_width_mm.value} mm width`
        : 'Proposed nominal bay clear width',
      updated_at: ts
    })
  }

  const version = (existing_intent?.intent_version ?? 0) + 1
  return {
    schema_version: 'i2p-product-intent/1.0',
    intent_version: version,
    updated_at: ts,
    summary: text || existing_intent?.summary || 'Product intent',
    sources,
    fields
  }
}

export function extractConfirmedRequirements(intent) {
  const out = {}
  for (const [k, field] of Object.entries(intent?.fields ?? {})) {
    if (isConfirmedRequirement(field)) out[k] = field
  }
  return out
}

export function extractProposedParameters(intent, activeCandidate = null) {
  const out = {}
  for (const [k, field] of Object.entries(intent?.fields ?? {})) {
    if (field && ['AI_INFERRED', 'AI_PROPOSED', 'VISUALLY_OBSERVED'].includes(field.status)) {
      out[k] = field
    }
  }
  if (activeCandidate?.parameters) {
    for (const [k, val] of Object.entries(activeCandidate.parameters)) {
      if (!out[k] && !isConfirmedRequirement(intent?.fields?.[k])) {
        out[k] = createIntentField({
          value: val,
          status: 'AI_PROPOSED',
          source: `candidate:${activeCandidate.candidate_id}`,
          confidence: 0.75,
          scope: 'candidate_parameter',
          updated_at: activeCandidate.updated_at ?? nowIso()
        })
      }
    }
  }
  return out
}

export function extractUnknowns(intent) {
  const list = []
  for (const [key, field] of Object.entries(intent?.fields ?? {})) {
    if (field?.status === 'UNKNOWN') {
      list.push({
        unknown_id: `UNK_${key.toUpperCase()}`,
        field: key,
        scope: field.scope,
        unit: field.unit ?? null,
        blocking: Boolean(field.blocking),
        why_it_matters: field.why_it_matters ?? 'Parameter not confirmed by user or evidence',
        updated_at: field.updated_at
      })
    }
  }
  return list
}

export function parseModificationRequest(text) {
  const s = String(text || '').trim()
  const changes = {}
  const notes = []

  const bayH = matchDim(s, [
    /(?:每格净高|格高|层高|bay\s*height|opening\s*height)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i
  ])
  if (bayH) {
    changes.bay_height_mm = bayH.value
    notes.push(`bay_height_mm=${bayH.value}`)
  }

  const bayW = matchDim(s, [
    /(?:每格净宽|格宽|bay\s*width|opening\s*width)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i
  ])
  if (bayW) {
    changes.bay_width_mm = bayW.value
    notes.push(`bay_width_mm=${bayW.value}`)
  }

  const depth = matchDim(s, [
    /(?:总深|深度|进深|depth)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|cm|m|毫米|厘米|米)/i
  ])
  if (depth) {
    changes.depth_mm = depth.value
    notes.push(`depth_mm=${depth.value}`)
  }

  const thick = matchDim(s, [
    /(?:板厚|厚度|thickness)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i,
    /(\d+(?:\.\d+)?)\s*(mm|毫米)\s*(?:桦木|多层板|密度板|刨花板|birch|plywood|mdf)/i
  ])
  if (thick) {
    changes.thickness_mm = thick.value
    notes.push(`thickness_mm=${thick.value}`)
  }

  let material_id = null
  if (/桦木|birch|plywood|多层板/i.test(s)) {
    const tVal = changes.thickness_mm ?? 18
    material_id = tVal >= 21 ? 'METSA_BIRCH_21' : tVal <= 15 ? 'METSA_BIRCH_15' : 'METSA_BIRCH_18'
    notes.push(`material_id=${material_id}`)
  } else if (/密度板|MDF/i.test(s)) {
    material_id = 'EGGER_MDF_18'
    notes.push(`material_id=${material_id}`)
  } else if (/刨花板|颗粒板|particleboard|P2/i.test(s)) {
    material_id = 'EGGER_P2_18'
    notes.push(`material_id=${material_id}`)
  }

  const loadMatch = /(?:每格|单格|层板|承重|载荷|load)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(kg|公斤|N|牛)/i.exec(s)
  if (loadMatch) {
    const raw = Number(loadMatch[1])
    changes.shelf_load_N = /kg|公斤/i.test(loadMatch[2]) ? +(raw * 9.80665).toFixed(3) : +raw.toFixed(3)
    notes.push(`shelf_load_N=${changes.shelf_load_N}`)
  }

  const deflMatch = /(?:挠度|弯曲|deflection)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*(mm|毫米)/i.exec(s)
  if (deflMatch) {
    changes.deflection_limit_mm = Number(deflMatch[1])
    notes.push(`deflection_limit_mm=${changes.deflection_limit_mm}`)
  }

  return { changes, material_id, summary: notes.join(', ') }
}
