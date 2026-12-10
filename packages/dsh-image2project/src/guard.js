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
    throw new Error('Historical samples cannot submit new tasks; create a new run for the selected manufactured object.')
  }
  const input = manifest.input
  if (!input?.archived_path || !input?.sha256) throw new Error('No archived source image; import a photo first.')
  const original = await resolveRunArtifact(runsRoot, repoRoot, runId, input.archived_path)
  const inputSha = await sha256File(original)
  if (inputSha !== input.sha256) throw new Error('Source image digest mismatch; import and recognize again.')

  const record = manifest.recognition
  if (!record?.file) throw new Error('No recognition record for this run.')
  const current = await loadCurrentRecognition(runsRoot, repoRoot, runId, manifest)
  const recognition = current.data
  if (recognition.run_id !== runId) throw new Error('Recognition belongs to a different run.')
  if (recognition?.source?.sha256 !== inputSha) throw new Error('Recognition belongs to a different source image.')
  const recognitionSha = await sha256File(current.abs)
  if (record.review_status !== 'approved' ||
      recognition?.provenance?.review?.status !== 'approved') {
    throw new Error('User must confirm the current recognition revision (status:' + (record.review_status ?? 'unknown') + ').')
  }

  if (!manifest.object_selection?.subject_ids?.length || !String(manifest.object_selection?.user_answer ?? '').trim()) {
    throw new Error('No explicit manufactured subject selection; confirm the target.')
  }
  const selection = selectedSubjectIds(manifest, recognition)
  const scope = classify(recognition, selection)
  if (scope.status !== 'ACCEPT' && scope.status !== 'ACCEPT_WITH_CROP') {
    throw new Error('Object admission failed:' + scope.reason + ' (' + scope.status + ')')
  }
  const mode = manifest.mode_choice?.mode
  if (mode !== 'STRUCTURE' && mode !== 'TEXTURE') {
    throw new Error('Explicitly select structure or texture priority.')
  }

  const prompt = manifest.prompt
  if (requirePrompt) {
    if (!prompt?.text_file) throw new Error('No reconstruction constraint prompt for this run.')
    if (prompt.stale) throw new Error('Constraint prompt is stale; regenerate it.')
    if (prompt.mode !== mode) throw new Error('Prompt mode differs from the selected mode; regenerate.')
    const promptPath = await resolveRunArtifact(runsRoot, repoRoot, runId, prompt.text_file)
    if ((await sha256File(promptPath)) !== prompt.text_sha256) {
      throw new Error('Prompt contents changed; regenerate and review.')
    }
    if (prompt.source_recognition_sha256 !== recognitionSha) throw new Error('Prompt belongs to an older recognition revision; regenerate.')
    if (prompt.source_input_sha256 !== inputSha) throw new Error('Prompt lacks current image provenance; regenerate.')
    const recorded = [...(prompt.selected_subject_ids ?? [])].map(String).sort()
    if (JSON.stringify(recorded) !== JSON.stringify(selection)) {
      throw new Error('Prompt subject selection differs; regenerate.')
    }
    if (prompt.requires_recognition_update) throw new Error('Some constraints are not bound to the selected subject; update recognition.')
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
  if (!model?.file) throw new Error('No locked model; inspect it and obtain user acceptance.')
  if (model.stale) throw new Error('Locked model differs from current input or target; review and lock again.')
  const context = await currentContext(runsRoot, repoRoot, runId)
  if (model.source_input_sha256 !== context.inputSha ||
      model.source_recognition_sha256 !== context.recognitionSha ||
      model.mode !== context.mode ||
      selectionDigest(model.selected_subject_ids ?? []) !== selectionDigest(context.selection) ||
      model.prompt_sha256 !== context.manifest.prompt.text_sha256) {
    throw new Error('Locked model provenance differs from recognition or prompt; regenerate and review.')
  }
  const abs = await resolveRunArtifact(runsRoot, repoRoot, runId, model.file)
  if (override) {
    const other = await resolveRunArtifact(runsRoot, repoRoot, runId, override)
    if (other !== abs) throw new Error('Legacy deliveries must use the same locked model; do not replace its source independently.')
  }
  const digest = await sha256File(abs)
  if (!model.sha256 || digest !== model.sha256) throw new Error('Locked model digest mismatch; inspect the model again.')
  return { path: abs, sha256: digest, manifest }
}

export function selectionDigest(selection) {
  return sha256Text([...selection].sort().join('\n'))
}

export function assertInsideRun(runsRoot, runId, abs) {
  const rel = path.relative(runDirOf(runsRoot, runId), path.resolve(abs))
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Path is outside the current run:' + abs)
  return abs
}
