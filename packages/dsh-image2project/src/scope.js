/**
 * Object admission: is the selected subject a man-made physical object?
 *
 * Port of experiments/prompt-card/tools/object_scope.py. The rules matter:
 * a photo of a person holding a toy is still a person, while a toy shaped
 * like an animal is still a toy. Judgement uses the subject's own category
 * and name, never a scene-wide label, unless the subject has no category.
 */
const ALLOWED_TERMS = [
  'building', 'architecture', 'toy', 'doll', 'plush', 'figurine', 'furniture', 'chair', 'table', 'cabinet',
  'equipment', 'device', 'machine', 'instrument', 'product', 'industrial', 'container', 'cup', 'mug', 'vase',
  'bottle', 'sculpture', 'artificial', 'manufactured', 'manmade', 'man-made', 'craft', 'ceramic', 'porcelain',
  'glassware', 'utensil',
  '建筑', '楼', '房屋', '玩偶', '毛绒', '公仔', '手办', '摆件', '雕塑', '家具', '椅', '桌', '柜', '设备', '仪器',
  '产品', '工业', '容器', '杯', '马克杯', '瓶', '花瓶', '陶', '瓷', '器皿', '工艺品', '人工制品',
]

const NATURAL_TERMS = [
  'mountain', 'mountains', 'landscape', 'terrain', 'peak', 'ridge', 'cloud', 'sky', 'river', 'lake', 'sea',
  'forest', 'woodland', 'grassland', 'field', 'nature', 'scenery', 'scene',
  '山体', '山峰', '山脉', '自然景观', '风景区', '风景', '地貌', '校园', '园区', '城市街景', '街景', '纯场景',
]

const PERSON_ANIMAL_PLANT = [
  'person', 'people', 'human', 'man', 'woman', 'child', 'portrait', 'body',
  'animal', 'dog', 'cat', 'bird', 'horse', 'wildlife',
  'plant', 'tree', 'flower', 'vegetation', 'leaf', 'leaves',
  '真人', '人物', '人像', '人体', '真实动物', '野生动物', '动物', '植物', '树木', '花草', '植被',
]

const ARTIFICIAL_HINTS = [
  '玩偶', '公仔', '手办', '摆件', '雕塑', '玩具', 'toy', 'doll', 'plush', 'figurine', 'sculpture',
  'artificial', 'manufactured', 'manmade', 'man-made',
]

const CATEGORY_UNKNOWN = new Set(['', 'unknown', '未知', '不确定'])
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
    reason = '所选主体不在识别结果中，请重新选择：' + unknownIds.join('、')
  } else if (subjects.length === 0) {
    status = 'NEED_USER_SELECTION'
    reason = '识别结果没有可用主体；请选择或补充目标实物。'
  } else if (kinds.size === 1 && kinds.has('excluded')) {
    status = 'REJECT_OUT_OF_SCOPE'
    reason = '选定主体是自然物、真人、真实动物或植物；只处理人工制造/建造的实物。'
  } else if (subjects.length > 1 && recognition?.subject_scope?.single_object_assembly !== true) {
    status = 'NEED_USER_SELECTION'
    reason = '存在多个目标；请选择一个实物。紧密组件组合需明确记录为单一装配对象。'
  } else if (kinds.size === 1 && kinds.has('artificial')) {
    status = 'ACCEPT'
    reason = '选定主体的识别记录属于人工实物；背景不参与准入判定。'
  } else if (kinds.has('excluded')) {
    status = 'NEED_USER_SELECTION'
    reason = '选定目标中仍有自然物或真实生命体，请缩小到人工实物。'
  } else {
    status = 'NEED_USER_SELECTION'
    reason = '对象类别不足以确认是否为人工实物；请人工确认或补充说明。'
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
    note: '规则检查不等于视觉识别已核实，仍需核对原图与识别记录。',
    user_confirmation_required: status !== 'REJECT_OUT_OF_SCOPE',
  }
}
