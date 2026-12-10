/**
 * Reconstruction-constraint prompt builder.
 *
 * The output is deterministic on purpose: identical recognition, selection and
 * mode must reproduce the same text and the same sha256, so a reviewed prompt
 * can never silently drift. test/parity.mjs checks that guarantee against real
 * recordings.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { nowIso, readJson, sha256File, sha256Text, writeJson, writeTextFile } from './paths.js'
import { classify } from './scope.js'

export const MODES = ['STRUCTURE', 'TEXTURE']
export const MODE_LABEL = { STRUCTURE: 'Structure priority', TEXTURE: 'Texture priority' }
// Compatibility name for older importers; new labels are English.
export const MODE_ZH = MODE_LABEL
export const PROMPT_VERSION = 'object-v4-en'

export const CATEGORY_RULES = {
  building: ['Main mass and silhouette', 'Roof/eaves, walls and major openings', 'Columns, balconies, cantilevers, steps and attachments'],
  container: ['Container silhouette, rim and base', 'Actual openings, cavities and handle holes', 'Retain wall thickness only when supported by evidence'],
  toy: ['Toy silhouette and visible parts', 'Head, body, accessories and relative positions', 'Visible seam and division evidence; do not invent original patterns'],
  furniture: ['Main components and counts', 'Support, joints, seating/backrest and tabletop relationships', 'Visible cross-sections and clearances'],
  equipment: ['Housing silhouette and visible divisions', 'Interfaces, holes, buttons and seams', 'Reconstruct visible exterior structure; do not invent hidden mechanisms'],
  product: ['Product silhouette and principal components', 'Holes, openings, connections and assembly relationships', 'Visible functional features and relative positions'],
  sculpture: ['Main silhouette, raised and recessed features', 'Base and connections', 'Visible patterns and details'],
}

const CATEGORY_ALIASES = [
  ['building', ['building', 'architecture', '\u5efa\u7b51', '\u623f\u5c4b']],
  ['container', ['cup', 'mug', 'vase', 'bottle', 'container', '\u676f', '\u74f6', '\u82b1\u74f6', '\u5bb9\u5668']],
  ['toy', ['toy', 'doll', 'plush', '\u73a9\u5076', '\u73a9\u5177', '\u6bdb\u7ed2']],
  ['furniture', ['furniture', 'chair', 'table', 'cabinet', '\u5bb6\u5177', '\u6905', '\u684c', '\u67dc']],
  ['equipment', ['equipment', 'device', 'machine', 'instrument', '\u8bbe\u5907', '\u4eea\u5668', '\u673a\u5668']],
  ['sculpture', ['sculpture', 'figurine', '\u96d5\u5851', '\u6446\u4ef6', '\u624b\u529e']],
  ['product', ['product', 'industrial', '\u4ea7\u54c1', '\u5de5\u4e1a']],
]

const REGEX_SPECIAL = '.+*?^$()[]{}|\\'

function escapeRegExp(value) {
  let out = ''
  for (const ch of String(value)) out += REGEX_SPECIAL.includes(ch) ? '\\' + ch : ch
  return out
}

function isAscii(value) {
  return /^[\x00-\x7f]*$/.test(value)
}

function items(value) {
  if (!value) return []
  if (Array.isArray(value)) return value.map((x) => String(x).trim()).filter((x) => x)
  return [String(value).trim()]
}

function categoryOf(rec, subjects) {
  const chosen = subjects ?? rec?.subjects ?? []
  const values = chosen.map((s) => s?.category ?? '')
  const all = rec?.subjects ?? []
  if (all.length === 1) values.push(...items(rec?.object_category))
  const text = values.map((x) => String(x).toLowerCase()).join(' ')
  for (const [key, words] of CATEGORY_ALIASES) {
    const hit = words.some((w) => {
      if (!isAscii(w)) return text.includes(w)
      return new RegExp('(?<![a-z0-9])' + escapeRegExp(w) + '(?![a-z0-9])').test(text)
    })
    if (hit) return key
  }
  return 'unknown'
}

function featureLines(rec) {
  const features = (rec?.feature_evidence ?? []).filter((f) => f && typeof f === 'object')
  const classified = new Map()
  for (const f of features) {
    const name = String(f?.feature || f?.name || '').trim()
    classified.set(name, String(f?.evidence_status || 'UNVERIFIED').toUpperCase())
  }
  const recorded = (rec?.key_structures ?? []).map((x) =>
    x && typeof x === 'object' ? String(x?.feature || x?.name || '').trim() : String(x).trim())
  const out = []
  for (const x of recorded) {
    if (!x) continue
    if (!classified.has(x) || classified.get(x) === 'VISIBLE') out.push(x)
  }
  for (const [name, status] of classified) {
    if (name && status === 'VISIBLE') out.push(name)
  }
  return [...new Set(out)]
}

function scopedItems(values, selectedIds, partial, warnings, field) {
  const result = []
  for (const value of values ?? []) {
    let owners = []
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      owners = items(value?.subject_ids || value?.subject_id)
      owners = owners.map((x) => x.split('.')[0])
    }
    if (owners.length > 0 && !owners.every((o) => selectedIds.has(o))) continue
    if (partial && owners.length === 0) {
      warnings.push(field + ' contains entries not bound to the selected subject; update recognition.')
      continue
    }
    result.push(value)
  }
  return result
}

function appearanceLines(values) {
  const result = []
  for (const item of values) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const parts = []
      for (const key of ['name', 'where', 'color', 'texture']) {
        if (item[key]) parts.push(String(item[key]))
      }
      result.push(parts.join('；'))
    } else if (String(item).trim()) {
      result.push(String(item).trim())
    }
  }
  return result
}

/**
 * Build the constraint prompt for one recognition record.
 */
export function buildPrompt(rec, mode, selectedIds) {
  if (!MODES.includes(mode)) throw new Error('mode must be STRUCTURE or TEXTURE')
  const requested = selectedIds !== undefined && selectedIds !== null ? selectedIds : rec?.selected_subject_ids
  const admission = classify(rec, requested)
  if (!['ACCEPT', 'ACCEPT_WITH_CROP'].includes(admission.status)) {
    throw new Error('Object admission failed:' + admission.reason)
  }
  const selected = new Set(admission.target_subject_ids.map(String))
  const allSubjects = rec?.subjects ?? []
  const subjects = allSubjects.filter((s) => selected.has(String(s?.id)))
  const category = categoryOf(rec, subjects)
  if (category === 'unknown') {
    throw new Error('Object category is unclear; correct it rather than assuming product.')
  }
  const partial = subjects.length < allSubjects.length
  const priorTargetIds = new Set(allSubjects.filter((s) => s?.must_keep !== false).map((s) => String(s?.id)))
  const needsScoped = [...priorTargetIds].some((id) => !selected.has(id))
  const warnings = []
  const names = subjects.map((s) => String(s?.name ?? '').trim()).filter((x) => x)
  const scopeDescription = rec?.subject_scope?.description ?? ''
  const scope = partial ? 'Selected subjects only: ' + names.join(', ') : scopeDescription
  const count = subjects.length

  const labelMap = new Map()
  for (const s of subjects) {
    const sid = String(s?.id)
    labelMap.set(sid, String(s?.name || sid))
    for (const c of s?.components ?? []) {
      labelMap.set(sid + '.' + String(c?.id), String(c?.name || c?.id))
    }
  }
  const label = (ref) => {
    const key = String(ref || '')
    return labelMap.has(key) ? labelMap.get(key) + '（' + key + '）' : key
  }

  let relations = rec?.spatial_relations ?? []
  if (partial) {
    relations = relations.filter((r) => r && typeof r === 'object' &&
      ['from', 'to'].every((k) => selected.has(String(r?.[k] ?? '').split('.')[0])))
  }
  const relationLines = relations.filter((x) => x && typeof x === 'object').map((x) =>
    label(x?.from) + ' — ' + String(x?.relation ?? '') + ' — ' + label(x?.to) +
    (x?.note ? '；' + String(x.note) : ''))

  const scoped = { ...rec }
  scoped.key_structures = scopedItems(rec?.key_structures, selected, needsScoped, warnings, 'key_structures')
  scoped.feature_evidence = scopedItems(rec?.feature_evidence, selected, needsScoped, warnings, 'feature_evidence')
  let mustKeep = featureLines(scoped)
  if (partial) {
    for (const s of subjects) {
      for (const c of s?.components ?? []) {
        if (c?.must_keep !== false && c?.name) mustKeep.push('Visible selected component: ' + String(c.name))
      }
    }
  }
  const categoryRules = CATEGORY_RULES[category]
  const simplify = items(rec?.simplifiable)
  const exclude = items(rec?.background_to_ignore)
  const unknown = items(rec?.unknown_or_invisible)
  for (const f of scoped.feature_evidence ?? []) {
    if (!f || typeof f !== 'object') continue
    const status = String(f?.evidence_status || 'UNVERIFIED').toUpperCase()
    if (status !== 'VISIBLE') {
      unknown.push(String(f?.feature || f?.name || 'Unnamed feature') + ' (evidence status: ' + status + '; not an observed feature)')
    }
  }
  const appearance = appearanceLines(scopedItems(rec?.visible_colors_textures, selected, needsScoped, warnings, 'visible_colors_textures'))

  const blocks = [
    { heading: 'Target object', lines: [
      'Reconstruct only the selected manufactured object, excluding people, real animals, plants, natural objects and irrelevant background.',
      'Object category: ' + category,
      'Subject count: ' + String(count),
      'Subject scope: ' + (scope || 'Use the recognized subject'),
      'Subject names: ' + (names.length ? names.join(', ') : 'Use the recognition record'),
    ] },
    { heading: 'Recognized structural constraints', lines: mustKeep.length ? mustKeep : ['No confirmed structure; update recognition.'] },
    { heading: 'Category checks (not assertions that features exist)', lines: categoryRules.map((x) => 'Apply only to features supported by the original image: ' + x) },
    { heading: 'Parts and spatial relationships', lines: relationLines.length ? relationLines : ['Preserve recorded positions, connections, containment, intersections and symmetry/asymmetry.'] },
    { heading: 'Simplification and exclusions', lines: simplify.map((x) => 'May simplify: ' + x).concat(exclude.map((x) => 'Exclude from subject: ' + x)) },
    { heading: 'Unknowns and completion limits', lines: unknown.map((x) => 'Unknown/not visible: ' + x).concat([
      'Treat invisible, occluded or unmeasurable features as inferred; use minimal reasonable completion, never claim measurement or observation.',
      'Do not add unsupported parts, decorations, text panels or separate objects.',
    ]) },
  ]
  if (mode === 'STRUCTURE') {
    blocks.push({ heading: 'Structure-priority constraints', lines: [
      'Prioritize silhouette, proportions, geometry, part counts and relationships, openings, cavities and joints.',
      'Color and high-frequency texture may be reduced; structure priority does not require an uncolored model.',
      'Do not fake geometric holes, recesses or protrusions with textures, shadows or colors.',
    ] })
  } else {
    blocks.push({ heading: 'Recorded visible appearance', lines: appearance.length ? appearance : ['No recorded color or texture; do not invent it as fact.'] })
    blocks.push({ heading: 'Texture-priority constraints', lines: [
      'Preserve visible colors, material appearance, texture and patterns while retaining silhouette, proportions and critical structure.',
      'Do not present inferred hidden materials or colors as facts; texture must not conceal structural defects.',
    ] })
  }

  const title = 'Image2Project reconstruction constraints | ' + category + ' | ' + MODE_LABEL[mode]
  const parts = [title]
  for (const b of blocks) parts.push(b.heading + '\n' + b.lines.filter((x) => x).join('\n'))
  const text = parts.join('\n\n').trim() + '\n'

  const meta = {
    run_id: rec?.run_id ?? null,
    mode,
    category,
    prompt_version: PROMPT_VERSION,
    created_at: nowIso(),
    source_recognition_file: rec?._source_file ?? null,
    source_recognition_sha256: rec?._source_sha256 ?? null,
    blocks,
    title,
    text_sha256: sha256Text(text),
    text_chars: [...text].length,
    all_must_keep_features_included: warnings.length === 0 && mustKeep.every((x) => text.includes(x)),
    selected_subject_ids: [...selected].sort(),
    subject_count: count,
    requires_recognition_update: warnings.length > 0,
    warnings: [...new Set(warnings)],
    constraint_delivery: 'review_record_only_unless_provider_supports_text',
  }
  return { text, meta }
}

const BINDINGS = ['text_sha256', 'mode', 'prompt_version', 'source_recognition_sha256', 'source_input_sha256', 'selection_sha256']

/**
 * Reuse an identical artifact, otherwise allocate the next version.
 */
export async function artifactVersion(promptDir, mode, requestedVersion, meta) {
  const prefix = 'prompt-' + mode.toLowerCase() + '-'
  const entries = await fs.readdir(promptDir).catch(() => [])
  const versions = []
  for (const name of entries) {
    const m = new RegExp('^' + prefix + 'v(\\d+)\\.(txt|json)$').exec(name)
    if (m) versions.push(Number(m[1]))
  }
  const unique = [...new Set(versions)].sort((a, b) => b - a)
  for (const number of unique) {
    const textPath = path.join(promptDir, prefix + 'v' + number + '.txt')
    const jsonPath = path.join(promptDir, prefix + 'v' + number + '.json')
    const hasText = await fs.stat(textPath).catch(() => null)
    const hasJson = await fs.stat(jsonPath).catch(() => null)
    if (!hasText || !hasJson) continue
    try {
      const old = await readJson(jsonPath)
      const sameText = (await sha256File(textPath)) === meta.text_sha256
      const sameBinding = BINDINGS.every((k) => old?.[k] === meta[k])
      if (sameText && sameBinding) {
        return { version: 'v' + number, textPath, jsonPath, reused: true }
      }
    } catch {
      // unreadable artifact: fall through to a new version
    }
  }
  const requested = Number(String(requestedVersion ?? 'v3').replace(/^v/, ''))
  if (!Number.isInteger(requested) || requested < 1) throw new Error('version must be v<number>')
  const next = unique.length > 0 ? Math.max(...unique) + 1 : 1
  const number = unique.includes(requested) ? next : requested
  const version = 'v' + number
  const textPath = path.join(promptDir, prefix + version + '.txt')
  return { version, textPath, jsonPath: textPath.replace(/\.txt$/, '.json'), reused: false }
}

export { writeJson, writeTextFile }
