/**
 * Recognition record contract.
 *
 * The Python implementation never loaded schema/recognition.schema.json; the
 * real contract was the hand-written validate() in recognition_import.py and
 * it is stricter in places (subject_count must equal len(subjects), bbox must
 * be ordered) and looser in others (confidence is not checked). This module is
 * the single source of truth for the plugin, and it reports field paths.
 */
export const RECOGNITION_SCHEMA_VERSION = 'i2p-recognition/1.0'

const REQUIRED_KEYS = [
  'schema_version', 'run_id', 'source', 'object_category', 'subject_scope',
  'subject_count', 'subjects', 'spatial_relations', 'key_structures',
  'visible_colors_textures', 'simplifiable', 'background_to_ignore',
  'unknown_or_invisible', 'provenance',
]

const ARRAY_KEYS = ['subjects', 'spatial_relations', 'key_structures', 'object_category',
  'visible_colors_textures', 'simplifiable', 'background_to_ignore', 'unknown_or_invisible']

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function validBbox(bbox) {
  return Array.isArray(bbox) && bbox.length === 4 &&
    bbox.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1) &&
    bbox[0] < bbox[2] && bbox[1] < bbox[3]
}

/** Validate a complete recognition record; returns a list of field-path errors. */
export function validateRecognition(data, runId) {
  if (!isPlainObject(data)) return ['recognition must be an object']
  const errors = []
  for (const key of REQUIRED_KEYS) {
    if (!(key in data)) errors.push('missing key: ' + key)
  }
  if (errors.length > 0) return errors
  for (const key of ARRAY_KEYS) {
    if (!Array.isArray(data[key])) errors.push(key + ' must be an array')
  }
  for (const key of ['source', 'subject_scope', 'provenance']) {
    if (!isPlainObject(data[key])) errors.push(key + ' must be an object')
  }
  if (errors.length > 0) return errors

  if (data.schema_version !== RECOGNITION_SCHEMA_VERSION) errors.push('schema_version must be ' + RECOGNITION_SCHEMA_VERSION)
  if (data.run_id !== runId) errors.push('run_id mismatch: ' + JSON.stringify(data.run_id))

  const src = data.source
  for (const key of ['filename', 'sha256', 'width', 'height', 'format']) {
    if (!(key in src)) errors.push('source.' + key + ' is required')
  }
  if (typeof src.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(src.sha256)) errors.push('source.sha256 must be 64 hex chars')
  for (const key of ['width', 'height']) {
    if (!Number.isInteger(src[key]) || src[key] <= 0) errors.push('source.' + key + ' must be a positive integer')
  }
  if (!Number.isInteger(data.subject_count) || data.subject_count !== data.subjects.length) {
    errors.push('subject_count must equal the number of subjects (' + data.subjects.length + ')')
  }

  const ids = []
  data.subjects.forEach((subject, index) => {
    const at = 'subjects[' + index + ']'
    if (!isPlainObject(subject)) { errors.push(at + ' must be an object'); return }
    for (const key of ['id', 'name', 'category', 'must_keep', 'components']) {
      if (!(key in subject)) errors.push(at + '.' + key + ' is required')
    }
    ids.push(subject.id)
    if (typeof subject.id !== 'string' || !subject.id.trim()) errors.push(at + '.id must be a non-empty string')
    if (typeof subject.must_keep !== 'boolean') errors.push(at + '.must_keep must be a boolean')
    if ('is_manmade' in subject && typeof subject.is_manmade !== 'boolean') errors.push(at + '.is_manmade must be a boolean')
    if ('bbox_normalized' in subject && !validBbox(subject.bbox_normalized)) errors.push(at + '.bbox_normalized must be [x0,y0,x1,y1] in 0..1 with x0<x1, y0<y1')
    if (!Array.isArray(subject.components)) {
      errors.push(at + '.components must be an array')
      return
    }
    subject.components.forEach((component, cIndex) => {
      const cat = at + '.components[' + cIndex + ']'
      if (!isPlainObject(component)) { errors.push(cat + ' must be an object'); return }
      for (const key of ['id', 'name', 'type', 'must_keep']) {
        if (!(key in component)) errors.push(cat + '.' + key + ' is required')
      }
    })
  })
  if (new Set(ids.map(String)).size !== ids.length) errors.push('subject ids must be unique')

  data.spatial_relations.forEach((relation, index) => {
    if (!isPlainObject(relation)) { errors.push('spatial_relations[' + index + '] must be an object'); return }
    for (const key of ['from', 'relation', 'to']) {
      if (!(key in relation)) errors.push('spatial_relations[' + index + '].' + key + ' is required')
    }
  })
  if (data.object_category.length === 0) errors.push('object_category must not be empty')
  if (!validBbox(data.subject_scope?.bbox_normalized)) {
    errors.push('subject_scope.bbox_normalized must be [x0,y0,x1,y1] in 0..1 with x0<x1, y0<y1')
  }
  if ('confidence' in (data.subject_scope ?? {}) &&
      !['low', 'medium', 'high'].includes(data.subject_scope.confidence)) {
    errors.push('subject_scope.confidence must be low|medium|high')
  }
  if (Array.isArray(data.feature_evidence)) {
    const statuses = ['VISIBLE', 'OCCLUDED', 'INFERRED', 'UNKNOWN', 'UNVERIFIED']
    data.feature_evidence.forEach((feature, index) => {
      if (!isPlainObject(feature)) return
      if ('evidence_status' in feature && !statuses.includes(String(feature.evidence_status).toUpperCase())) {
        errors.push('feature_evidence[' + index + '].evidence_status must be one of ' + statuses.join('|'))
      }
    })
  }
  return errors
}

const asArray = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value])

/**
 * Assemble the machine-owned fields around what the model observed.
 * Only semantic fields come from the model; identity fields are derived.
 */
export function assembleRecognition(authored, { runId, input, observation, visionModel }) {
  const normalized = []
  const subjects = asArray(authored?.subjects).map((subject) => {
    if (!isPlainObject(subject)) return subject
    if (!Array.isArray(subject.components)) {
      normalized.push('subjects[' + String(subject.id) + '].components defaulted to []')
      return { ...subject, components: [] }
    }
    return subject
  })
  const record = {
    schema_version: RECOGNITION_SCHEMA_VERSION,
    run_id: runId,
    source: {
      filename: input.filename,
      sha256: input.sha256,
      width: input.width,
      height: input.height,
      format: input.format,
    },
    object_category: asArray(authored?.object_category),
    subject_scope: isPlainObject(authored?.subject_scope) ? authored.subject_scope : {},
    subject_count: subjects.length,
    subjects,
    spatial_relations: asArray(authored?.spatial_relations),
    key_structures: asArray(authored?.key_structures),
    visible_colors_textures: asArray(authored?.visible_colors_textures),
    simplifiable: asArray(authored?.simplifiable),
    background_to_ignore: asArray(authored?.background_to_ignore),
    unknown_or_invisible: asArray(authored?.unknown_or_invisible),
    provenance: {
      vision_model: visionModel || 'host_session_model_unspecified',
      vision_model_source: visionModel ? 'HOST_DECLARED' : 'UNSPECIFIED',
      vision_raw_file: observation?.file ?? null,
      vision_raw_sha256: observation?.sha256 ?? null,
      authored_at: observation?.at ?? new Date().toISOString(),
      review: { status: 'pending_user_review', reviewer: null, reviewed_at: null, changes: [] },
    },
  }
  if (Array.isArray(authored?.feature_evidence)) record.feature_evidence = authored.feature_evidence
  if (Array.isArray(authored?.selected_subject_ids)) record.selected_subject_ids = authored.selected_subject_ids
  return { record, normalized }
}

/** Semantic identity of a record, ignoring provenance timestamps. */
export function semanticKey(record) {
  const pick = {
    object_category: record.object_category,
    subject_scope: record.subject_scope,
    subjects: record.subjects,
    spatial_relations: record.spatial_relations,
    key_structures: record.key_structures,
    visible_colors_textures: record.visible_colors_textures,
    simplifiable: record.simplifiable,
    background_to_ignore: record.background_to_ignore,
    unknown_or_invisible: record.unknown_or_invisible,
    feature_evidence: record.feature_evidence ?? null,
  }
  return JSON.stringify(pick)
}
