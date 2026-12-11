/**
 * Object admission: is the selected subject a man-made physical object?
 *
 * The rules matter: a photo of a person holding a toy is still a person, while
 * a toy shaped like an animal is still a toy. Judgement uses the subject's own
 * category and name, never a scene-wide label, unless the subject has none.
 */
const ALLOWED_TERMS = [
  'building', 'architecture', 'toy', 'doll', 'plush', 'figurine', 'furniture', 'chair', 'table', 'cabinet',
  'equipment', 'device', 'machine', 'instrument', 'product', 'industrial', 'container', 'cup', 'mug', 'vase',
  'bottle', 'sculpture', 'artificial', 'manufactured', 'manmade', 'man-made', 'craft', 'ceramic', 'porcelain',
  'glassware', 'utensil',
  '\u5efa\u7b51', '\u697c', '\u623f\u5c4b', '\u73a9\u5076', '\u6bdb\u7ed2', '\u516c\u4ed4', '\u624b\u529e', '\u6446\u4ef6', '\u96d5\u5851', '\u5bb6\u5177', '\u6905', '\u684c', '\u67dc', '\u8bbe\u5907', '\u4eea\u5668',
  '\u4ea7\u54c1', '\u5de5\u4e1a', '\u5bb9\u5668', '\u676f', '\u9a6c\u514b\u676f', '\u74f6', '\u82b1\u74f6', '\u9676', '\u74f7', '\u5668\u76bf', '\u5de5\u827a\u54c1', '\u4eba\u5de5\u5236\u54c1',
]

const NATURAL_TERMS = [
  'mountain', 'mountains', 'landscape', 'terrain', 'peak', 'ridge', 'cloud', 'sky', 'river', 'lake', 'sea',
  'forest', 'woodland', 'grassland', 'field', 'nature', 'scenery', 'scene',
  '\u5c71\u4f53', '\u5c71\u5cf0', '\u5c71\u8109', '\u81ea\u7136\u666f\u89c2', '\u98ce\u666f\u533a', '\u98ce\u666f', '\u5730\u8c8c', '\u6821\u56ed', '\u56ed\u533a', '\u57ce\u5e02\u8857\u666f', '\u8857\u666f', '\u7eaf\u573a\u666f',
]

const PERSON_ANIMAL_PLANT = [
  'person', 'people', 'human', 'man', 'woman', 'child', 'portrait', 'body',
  'animal', 'dog', 'cat', 'bird', 'horse', 'wildlife',
  'plant', 'tree', 'flower', 'vegetation', 'leaf', 'leaves',
  '\u771f\u4eba', '\u4eba\u7269', '\u4eba\u50cf', '\u4eba\u4f53', '\u771f\u5b9e\u52a8\u7269', '\u91ce\u751f\u52a8\u7269', '\u52a8\u7269', '\u690d\u7269', '\u6811\u6728', '\u82b1\u8349', '\u690d\u88ab',
]

const ARTIFICIAL_HINTS = [
  '\u73a9\u5076', '\u516c\u4ed4', '\u624b\u529e', '\u6446\u4ef6', '\u96d5\u5851', '\u73a9\u5177', 'toy', 'doll', 'plush', 'figurine', 'sculpture',
  'artificial', 'manufactured', 'manmade', 'man-made',
]

const CATEGORY_UNKNOWN = new Set(['', 'unknown', '\u672a\u77e5', '\u4e0d\u786e\u5b9a'])
const REGEX_SPECIAL = '.+*?^$()[]{}|\\'

function escapeRegExp(value) {
  let out = ''
  for (const ch of String(value)) out += REGEX_SPECIAL.includes(ch) ? '\\' + ch : ch
  return out
}

function isAscii(value) {
  return /^[\x00-\x7f]*$/.test(value)
}

/** English terms need word boundaries so cat does not match category. */
export function matchTerms(text, terms) {
  const haystack = String(text ?? '')
  const found = new Set()
  for (const term of terms) {
    if (isAscii(term)) {
      const re = new RegExp('(?<![a-z0-9])' + escapeRegExp(term) + '(?![a-z0-9])', 'i')
      if (re.test(haystack)) found.add(term)
    } else if (haystack.includes(term)) {
      found.add(term)
    }
  }
  return [...found].sort()
}

function subjectEvidence(subject, fallbackCategories) {
  const category = String(subject?.category ?? '').trim().toLowerCase()
  const name = String(subject?.name ?? '').trim().toLowerCase()
  let categoryText = category
  const nameNatural = matchTerms(name, NATURAL_TERMS.concat(PERSON_ANIMAL_PLANT))
  if (CATEGORY_UNKNOWN.has(category) && fallbackCategories && nameNatural.length === 0) {
    const values = Array.isArray(fallbackCategories) ? fallbackCategories : [fallbackCategories]
    categoryText = values.map((v) => String(v).toLowerCase()).join(' ')
  }
  const text = categoryText + ' ' + name
  const allowed = matchTerms(text, ALLOWED_TERMS)
  const natural = matchTerms(text, NATURAL_TERMS)
  const living = matchTerms(text, PERSON_ANIMAL_PLANT)
  const artificial = matchTerms(text, ARTIFICIAL_HINTS)
  const explicit = subject?.is_manmade
  const categoryNatural = matchTerms(categoryText, NATURAL_TERMS.concat(PERSON_ANIMAL_PLANT))
  const categoryArtificial = matchTerms(categoryText, ALLOWED_TERMS)

  let kind
  if (explicit === false) kind = 'excluded'
  else if (categoryNatural.length > 0 && categoryArtificial.length === 0) kind = 'excluded'
  else if (explicit === true) kind = 'artificial'
  else if (categoryArtificial.length > 0) kind = 'artificial'
  else if (nameNatural.length > 0 && allowed.length === 0 && artificial.length === 0) kind = 'excluded'
  else if (nameNatural.length > 0) kind = 'unknown'
  else if (artificial.length > 0) kind = 'artificial'
  else if (allowed.length > 0 && natural.length === 0 && living.length === 0) kind = 'artificial'
  else if ((natural.length > 0 || living.length > 0) && allowed.length === 0) kind = 'excluded'
  else kind = 'unknown'

  return { id: subject?.id ?? null, kind, allowed, natural, living, artificial }
}

/** Classify the selected subjects; never look at background or scene labels. */
export function classify(recognition, selectedIds) {
  const allSubjects = (recognition?.subjects ?? []).filter((s) => s && typeof s === 'object' && !Array.isArray(s))
  const selected = [...new Set((selectedIds ?? []).map((x) => String(x)).filter((x) => x))]
  const knownIds = new Set(allSubjects.map((s) => String(s?.id)))
  const unknownIds = selected.filter((x) => !knownIds.has(x))

  let subjects
  let selectionMode
  if (selected.length > 0) {
    subjects = allSubjects.filter((s) => selected.includes(String(s?.id)))
    selectionMode = 'user_selected'
  } else {
    subjects = allSubjects.filter((s) => s?.must_keep !== false)
    selectionMode = 'auto'
  }

  const fallback = allSubjects.length === 1 ? recognition?.object_category : undefined
  const evidence = subjects.map((s) => subjectEvidence(s, fallback))
  const gather = (key) => [...new Set(evidence.flatMap((e) => e[key]))].sort()
  const kinds = new Set(evidence.map((e) => e.kind))

  let status
  let reason
  if (unknownIds.length > 0) {
    status = 'NEED_USER_SELECTION'
    reason = 'Selected subjects are missing; select again:' + unknownIds.join(', ')
  } else if (subjects.length === 0) {
    status = 'NEED_USER_SELECTION'
    reason = 'Recognition contains no eligible subject; select or identify the target object.'
  } else if (kinds.size === 1 && kinds.has('excluded')) {
    status = 'REJECT_OUT_OF_SCOPE'
    reason = 'Only manufactured or built physical objects are supported, not natural or living subjects.'
  } else if (subjects.length > 1 && recognition?.subject_scope?.single_object_assembly !== true) {
    status = 'NEED_USER_SELECTION'
    reason = 'Multiple targets; select one object or explicitly record one assembly.'
  } else if (kinds.size === 1 && kinds.has('artificial')) {
    status = 'ACCEPT'
    reason = 'Selected recognition describes a manufactured object; background is excluded.'
  } else if (kinds.has('excluded')) {
    status = 'NEED_USER_SELECTION'
    reason = 'Selection includes natural or living subjects; narrow it to manufactured objects.'
  } else {
    status = 'NEED_USER_SELECTION'
    reason = 'Object category is insufficient to establish manufactured origin; request confirmation.'
  }

  return {
    status,
    reason,
    policy: 'Image2Project V1.0',
    selection_mode: selectionMode,
    selected_subject_ids: selected,
    subjects_seen: allSubjects.map((s) => ({ id: s?.id ?? null, name: s?.name ?? null, category: s?.category ?? null })),
    matched_allowed_terms: gather('allowed'),
    matched_natural_terms: gather('natural'),
    matched_person_animal_plant_terms: gather('living'),
    matched_artificial_terms: gather('artificial'),
    subject_count: allSubjects.length,
    target_subject_count: subjects.length,
    target_subject_ids: subjects.map((s) => String(s?.id)),
    requires_target_crop: status === 'ACCEPT' && subjects.length < allSubjects.length,
    subject_evidence: evidence,
    evidence_status: 'INFERRED_FROM_RECOGNITION_RECORD',
    note: 'Rule checks do not independently verify vision; review the image and recognition.',
    user_confirmation_required: status !== 'REJECT_OUT_OF_SCOPE',
  }
}
