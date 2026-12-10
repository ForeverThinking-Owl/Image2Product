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
export const MODE_ZH = { STRUCTURE: '结构优先', TEXTURE: '纹理优先' }
export const PROMPT_VERSION = 'object-v3'

export const CATEGORY_RULES = {
  building: ['主体体量与外轮廓', '屋顶/檐口、墙体和主要开口', '柱、阳台、悬挑、台阶及附属构件'],
  container: ['容器外轮廓、口沿和底部', '真实开口、内腔及把手孔', '壁厚仅在有依据时保留，不得凭空设定'],
  toy: ['玩偶整体轮廓和可见部件', '头身、附件及部件相对位置', '可见接缝/分区线索；不得虚构原厂裁片'],
  furniture: ['主要构件及其数量', '支撑、连接、座面/靠背/台面关系', '可见构件截面和间隙'],
  equipment: ['外壳轮廓和可见分区', '接口、孔位、按键、接缝', '只重建可见外部结构，不臆造内部机械结构'],
  product: ['产品外轮廓和主要组成部件', '孔洞、开口、连接和装配关系', '可见功能特征及其相对位置'],
  sculpture: ['主体轮廓、凸起和凹陷特征', '底座及其连接关系', '可见表面图案和细节'],
}

const CATEGORY_ALIASES = [
  ['building', ['building', 'architecture', '建筑', '房屋']],
  ['container', ['cup', 'mug', 'vase', 'bottle', 'container', '杯', '瓶', '花瓶', '容器']],
  ['toy', ['toy', 'doll', 'plush', '玩偶', '玩具', '毛绒']],
  ['furniture', ['furniture', 'chair', 'table', 'cabinet', '家具', '椅', '桌', '柜']],
  ['equipment', ['equipment', 'device', 'machine', 'instrument', '设备', '仪器', '机器']],
  ['sculpture', ['sculpture', 'figurine', '雕塑', '摆件', '手办']],
  ['product', ['product', 'industrial', '产品', '工业']],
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
      warnings.push(field + ' 存在未绑定到选定主体的全局条目；需重新识别目标。')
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
    throw new Error('对象准入未通过：' + admission.reason)
  }
  const selected = new Set(admission.target_subject_ids.map(String))
  const allSubjects = rec?.subjects ?? []
  const subjects = allSubjects.filter((s) => selected.has(String(s?.id)))
  const category = categoryOf(rec, subjects)
  if (category === 'unknown') {
    throw new Error('对象类别未明确；请先修订选定主体类别，不能自动视为 product。')
  }
  const partial = subjects.length < allSubjects.length
  const priorTargetIds = new Set(allSubjects.filter((s) => s?.must_keep !== false).map((s) => String(s?.id)))
  const needsScoped = [...priorTargetIds].some((id) => !selected.has(id))
  const warnings = []
  const names = subjects.map((s) => String(s?.name ?? '').trim()).filter((x) => x)
  const scopeDescription = rec?.subject_scope?.description ?? ''
  const scope = partial ? '仅选定主体：' + names.join('、') : scopeDescription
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
        if (c?.must_keep !== false && c?.name) mustKeep.push('选定主体可见部件：' + String(c.name))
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
      unknown.push(String(f?.feature || f?.name || '未命名特征') + '（证据状态：' + status + '；不作为已观察结构）')
    }
  }
  const appearance = appearanceLines(scopedItems(rec?.visible_colors_textures, selected, needsScoped, warnings, 'visible_colors_textures'))

  const blocks = [
    { heading: '目标对象', lines: [
      '仅重建用户指定的人工实物主体，不把人物、真实动物、植物、自然物或无关背景作为重建对象。',
      '对象类别：' + category,
      '主体数量：' + String(count),
      '主体范围：' + (scope || '以识别记录中的主体为准'),
      '主体名称：' + (names.length ? names.join('、') : '以识别记录为准'),
    ] },
    { heading: '识别记录中的结构约束', lines: mustKeep.length ? mustKeep : ['未提供已确认结构，请补充识别。'] },
    { heading: '类别检查规则（不代表图片中一定存在）', lines: categoryRules.map((x) => '仅对原图中确有依据的特征应用：' + x) },
    { heading: '部件与空间关系', lines: relationLines.length ? relationLines : ['按识别记录保留部件的相对位置、连接、包含、穿插、对称/非对称关系。'] },
    { heading: '可简化或排除', lines: simplify.map((x) => '可简化：' + x).concat(exclude.map((x) => '不作为主体：' + x)) },
    { heading: '未知与补全边界', lines: unknown.map((x) => '未知/不可见：' + x).concat([
      '不可见、被遮挡或无法测量的部分必须视为推断；只作最小合理补全，不得声称为真实测量或已观察结构。',
      '不得增加原图无依据的部件、装饰、文字面板或独立物体。',
    ]) },
  ]
  if (mode === 'STRUCTURE') {
    blocks.push({ heading: '结构优先约束', lines: [
      '优先外轮廓、比例、主要几何、部件数量与关系、孔洞/开口/内腔和连接结构。',
      '允许弱化颜色和高频纹理；结构优先不自动改为白模。',
      '不得用贴图、阴影或颜色图案伪造真实几何孔洞、凹槽或凸起。',
    ] })
  } else {
    blocks.push({ heading: '已记录的可见外观', lines: appearance.length ? appearance : ['尚无可见颜色/纹理记录；不得自行补写为事实。'] })
    blocks.push({ heading: '纹理优先约束', lines: [
      '在保持主体轮廓、比例和关键结构的前提下，尽量保留原图可见颜色、材质观感、表面纹理和图案。',
      '不要将不可见区域的材质/颜色推断描述为已知事实；纹理不得掩盖结构缺陷。',
    ] })
  }

  const title = 'Image2Project 重建约束｜' + category + '｜' + MODE_ZH[mode]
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
