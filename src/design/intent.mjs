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

export function buildProductIntent({
  natural_language = '',
  visual_observations = [],
  sketch_notes = [], requirements = {},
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

  // fields is only a short summary. Never discard scoped or conflicting evidence.
  const observations = new Map((existing_intent?.observations ?? []).map(o=>[o.id,o]))
  for (const obs of visual_observations) {
    if (typeof obs?.field!=='string'||!obs.field.trim()||Object.hasOwn(Object.prototype,obs.field)||
        obs.value===undefined) throw Error('INVALID_OBSERVATION')
    const field = createIntentField({
      value: obs.value,
      status: 'VISUALLY_OBSERVED',
      source: obs.source ?? 'host_visual_observation',
      confidence: obs.confidence ?? 0.75,
      scope: obs.scope ?? 'visual_reference',
      unit: obs.unit ?? null,
      note: obs.note ?? null,
      updated_at: ts
    })
    const {updated_at,...evidence}=field
    const item={field:obs.field,target:obs.target??null,feature:obs.feature??null,
      image_sha256:obs.image_sha256??null,...evidence}
    const id=stableHash(item)
    if (observations.has(id)) continue
    observations.set(id,{id,...item,updated_at})
    sources.push({kind:obs.modality==='sketch'?'sketch':'image',ref:field.source,
      observation_id:id,excerpt:String(obs.summary??obs.field).slice(0,240),recorded_at:ts})
    if (!isConfirmedRequirement(fields[obs.field])) fields[obs.field]=field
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


  // The host supplies interpretations. Only an explicit source quotation can
  // accompany a stated requirement. Approval is not an input status.
  for (const [key, entry] of Object.entries(requirements)) {
    if (!entry || typeof entry !== 'object' || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(key) || Object.hasOwn(Object.prototype,key)) throw Error('INVALID_REQUIREMENT')
    const {status='AI_PROPOSED', value=null, quote, unit, blocking, why_it_matters} = entry
    if (!['UNKNOWN','AI_PROPOSED','AI_INFERRED','USER_STATED'].includes(status)) throw Error('INVALID_REQUIREMENT_STATUS')
    if (status==='USER_STATED') {
      if (typeof quote!=='string'||!quote.trim()||!text.includes(quote)) throw Error('REQUIREMENT_QUOTE_REQUIRED')
      if (key.endsWith('_mm')) {
        const factor=new Map([['mm',1],['cm',10],['m',1000],['in',25.4]]).get(entry.source_unit??unit)
        const amount=entry.source_value??value
        if (unit!=='mm' || !factor || !Number.isFinite(value) || value<=0 || !Number.isFinite(amount))
          throw Error('REQUIREMENT_QUOTE_UNIT '+key)
        // Match the supplied numeric token only. The host interprets the text and declares units.
        const tokens=quote.split(/[^0-9.+-]+/).filter(Boolean)
        if (tokens.length!==1 || Number(tokens[0])!==amount || Math.abs(amount*factor-value)>1e-8)
          throw Error('REQUIREMENT_QUOTE_MISMATCH '+key)
      }
    }
    const before=prevFields[key]
    const revision=Object.hasOwn(dimensionKeys,key)&&status==='USER_STATED'
    if (!revision && isConfirmedRequirement(before) && JSON.stringify(before.value)!==JSON.stringify(value)) throw Error('REQUIREMENT_CONFLICT '+key)
    if (revision || !isConfirmedRequirement(before)) fields[key]=createIntentField({
      status,value,unit,blocking,why_it_matters,source:quote || 'host_proposal',scope:'requirement'
    })
  }

  const version = (existing_intent?.intent_version ?? 0) + 1
  return {
    schema_version: 'i2p-product-intent/1.0',
    intent_version: version,
    updated_at: ts,
    summary: text || existing_intent?.summary || 'Product intent',
    sources, observations:[...observations.values()],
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

export const dimensionKeys={max_width_mm:0,max_depth_mm:1,max_height_mm:2}
export function dimensionLimits(intent){
  return Object.fromEntries(Object.keys(dimensionKeys).flatMap(key=>{
    const field=intent?.fields?.[key]
    return isConfirmedRequirement(field)?[[key,field]]:[]
  }))
}
export function checkDimensions(limits,dimensions) {
  for (const [key,axis] of Object.entries(dimensionKeys)) {
    const limit=limits?.[key]
    if (limit && (!Number.isFinite(dimensions?.[axis]) || dimensions[axis]>limit.value+0.001))
      throw Error('PINNED_PARAMETER_VIOLATION '+key+' max_mm='+limit.value)
  }
}
