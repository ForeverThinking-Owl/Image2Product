/**
 * Provenance gates. Every upload, paid call and published file must pass here.
 *
 * Every binding is proven from bytes on disk, never from a stored "done" flag:
 * a file that no longer matches its recorded digest cannot unlock anything.
 */
import path from 'node:path'
import { loadCurrentRecognition, loadManifest } from './manifest.js'
import { resolveRunArtifact, runDirOf, sha256File, sha256Text } from './paths.js'
import { classify } from './scope.js'

export function selectedSubjectIds(manifest, recognition) {
  const explicit = manifest?.object_selection?.subject_ids ?? []
  if (explicit.length > 0) return [...new Set(explicit.map(String))].sort()
  return (recognition?.subjects ?? [])
    .filter((s) => s?.must_keep !== false && s?.id !== undefined && s?.id !== null)
    .map((s) => String(s.id))
    .sort()
}

/**
 * Gather the current, proven context of a run.
 * Throws with a user-facing reason as soon as any binding does not hold.
 */
export async function currentContext(runsRoot, repoRoot, runId, opts = {}) {
  const requirePrompt = opts.requirePrompt !== false
  const manifest = await loadManifest(runsRoot, runId)

  if (manifest.status?.historical_stress_sample) {
    throw new Error('历史压力样本不提交新任务；请为选定人工实物新建运行。')
  }
  const input = manifest.input
  if (!input?.archived_path || !input?.sha256) throw new Error('当前运行还没有归档原图，请先导入照片。')
  const original = await resolveRunArtifact(runsRoot, repoRoot, runId, input.archived_path)
  const inputSha = await sha256File(original)
  if (inputSha !== input.sha256) throw new Error('原图摘要与存档不一致，请重新导入并识别。')

  const record = manifest.recognition
  if (!record?.file) throw new Error('当前运行还没有识别记录。')
  const current = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest)
  const recognition = current.data
  if (recognition.run_id !== runId) throw new Error('识别结果不属于当前运行，拒绝沿用。')
  if (recognition?.source?.sha256 !== inputSha) throw new Error('识别结果不属于当前图片，拒绝沿用。')
  const recognitionSha = await sha256File(current.abs)
  if (record.review_status !== 'approved' ||
      recognition?.provenance?.review?.status !== 'approved') {
    throw new Error('请先由用户确认当前识别版本（识别状态：' + (record.review_status ?? 'unknown') + '）。')
  }

  if (!manifest.object_selection?.subject_ids?.length || !String(manifest.object_selection?.user_answer ?? '').trim()) {
    throw new Error('当前识别缺少明确的人工主体选择，请重新确认。')
  }
  const selection = selectedSubjectIds(manifest, recognition)
  const scope = classify(recognition, selection)
  if (scope.status !== 'ACCEPT' && scope.status !== 'ACCEPT_WITH_CROP') {
    throw new Error('对象准入未通过：' + scope.reason + '（' + scope.status + '）')
  }
  const mode = manifest.mode_choice?.mode
  if (mode !== 'STRUCTURE' && mode !== 'TEXTURE') {
    throw new Error('请明确选择结构优先或纹理优先。')
  }

  const prompt = manifest.prompt
  if (requirePrompt) {
    if (!prompt?.text_file) throw new Error('当前运行还没有约束提示词。')
    if (prompt.stale) throw new Error('约束提示词已过期，请重新生成。')
    if (prompt.mode !== mode) throw new Error('提示词模式与当前选择不一致，请重新生成。')
    const promptPath = await resolveRunArtifact(runsRoot, repoRoot, runId, prompt.text_file)
    if ((await sha256File(promptPath)) !== prompt.text_sha256) {
      throw new Error('提示词内容已变化，请重新生成并核对。')
    }
    if (prompt.source_recognition_sha256 !== recognitionSha) throw new Error('提示词属于旧识别版本，请重新生成。')
    if (prompt.source_input_sha256 !== inputSha) throw new Error('提示词缺少当前图片来源记录，请重新生成。')
    const recorded = [...(prompt.selected_subject_ids ?? [])].map(String).sort()
    if (JSON.stringify(recorded) !== JSON.stringify(selection)) {
      throw new Error('提示词与当前选择的主体不一致，请重新生成。')
    }
    if (prompt.requires_recognition_update) throw new Error('部分约束尚未归属到选定主体，请补充目标识别后继续。')
  }

  return {
    manifest, recognition, recognitionPath: current.abs,
    scope, original, inputSha, recognitionSha, selection, mode,
  }
}

/** The single locked model every deliverable must derive from. */
export async function lockedSource(runsRoot, repoRoot, runId, override) {
  const manifest = await loadManifest(runsRoot, runId)
  const model = manifest.model
  if (!model?.file) throw new Error('还没有锁定模型；先完成模型检查并由用户接受。')
  if (model.stale) throw new Error('锁定模型与当前输入/目标不一致，请重新核对并锁定。')
  const context = await currentContext(runsRoot, repoRoot, runId)
  if (model.source_input_sha256 !== context.inputSha ||
      model.source_recognition_sha256 !== context.recognitionSha ||
      model.mode !== context.mode ||
      selectionDigest(model.selected_subject_ids ?? []) !== selectionDigest(context.selection) ||
      model.prompt_sha256 !== context.manifest.prompt.text_sha256) {
    throw new Error('锁定模型与当前识别或提示词的来源不一致，请重新生成并审核。')
  }
  const abs = await resolveRunArtifact(runsRoot, repoRoot, runId, model.file)
  if (override) {
    const other = await resolveRunArtifact(runsRoot, repoRoot, runId, override)
    if (other !== abs) throw new Error('三项交付必须使用同一个锁定模型，不能单独替换来源。')
  }
  const digest = await sha256File(abs)
  if (!model.sha256 || digest !== model.sha256) throw new Error('锁定模型摘要不一致，请重新执行模型检查。')
  return { path: abs, sha256: digest, manifest }
}

export function selectionDigest(selection) {
  return sha256Text([...selection].sort().join('\n'))
}

export function assertInsideRun(runsRoot, runId, abs) {
  const rel = path.relative(runDirOf(runsRoot, runId), path.resolve(abs))
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('路径不属于当前运行：' + abs)
  return abs
}
