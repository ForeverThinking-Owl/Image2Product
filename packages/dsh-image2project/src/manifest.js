/**
 * The run manifest: one JSON file, one writer (this plugin).
 *
 * Section names are stable, so a run written by an earlier version stays
 * readable. What never changes is the rule that "finished" is not stored as a
 * claim: stages are re-derived from files and hashes by the status tool.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { SCHEMA_VERSION, nowIso, readJson, runDirOf, sha256File, toStoredPath, writeJson } from './paths.js'

export const PLUGIN_VERSION = '0.10.1'

export function defaultManifest(runId, title) {
  return {
    schema_version: SCHEMA_VERSION,
    run_id: runId,
    created_at: nowIso(),
    plugin: { name: 'dsh-image2project', version: PLUGIN_VERSION },
    title: title ?? null,
    input: null,
    recognition: null,
    object_selection: null,
    object_scope: null,
    mode_choice: null,
    prompt: null,
    prompt_card: null,
    prompt_card_candidates: {},
    input_variants: {},
    submissions: [],
    models: {},
    model: null,
    size: null,
    deliverables: {},
    cost: { paid_credits: 0, currency: null, note: 'no paid call has been made yet' },
    logs: [],
  }
}

export async function loadManifest(runsRoot, runId) {
  const dir = runDirOf(runsRoot, runId)
  const file = path.join(dir, 'manifest.json')
  const exists = await fs.stat(file).catch(() => null)
  if (!exists) throw new Error('run not found: ' + runId + ' (no manifest.json in ' + dir + ')')
  return readJson(file)
}

export async function saveManifest(runsRoot, runId, data) {
  const dir = runDirOf(runsRoot, runId)
  data.updated_at = nowIso()
  await writeJson(path.join(dir, 'manifest.json'), data)
  return data
}

/**
 * One declared size drives every measurement in the run. Changing it changes
 * what print and engineering mean, so their records become stale — the models
 * themselves are untouched, they carry no units.
 */
export function invalidateDeliverablesForSize(manifest, reason) {
  const stamp = { stale: true, stale_reason: reason, stale_at: nowIso() }
  let touched = 0
  for (const kind of ['print', 'engineering', 'patterns']) {
    const record = manifest.deliverables?.[kind]
    if (record && typeof record === 'object') {
      Object.assign(record, stamp)
      touched += 1
    }
  }
  return touched
}

/** Mark every derived model/deliverable as stale; never delete source evidence. */
export function markDerivedStale(manifest, reason) {
  const stamp = { stale: true, stale_reason: reason, stale_at: nowIso() }
  if (manifest.model && typeof manifest.model === 'object') Object.assign(manifest.model, stamp)
  for (const model of Object.values(manifest.models ?? {})) {
    if (model && typeof model === 'object') Object.assign(model, stamp)
  }
  for (const item of Object.values(manifest.deliverables ?? {})) {
    if (item && typeof item === 'object') Object.assign(item, stamp)
  }
}

/**
 * Recognition content changed: everything built on it is invalid.
 * A subject selection is kept only when every selected id still exists.
 */
export function invalidateForRecognition(manifest, recognition) {
  manifest.prompt = null
  manifest.prompt_card = null
  manifest.prompt_card_candidates = {}
  delete manifest.object_scope
  delete manifest.recognition_constraints
  const known = new Set((recognition?.subjects ?? []).map((s) => String(s?.id)))
  const selected = manifest.object_selection?.subject_ids ?? []
  if (!selected.every((id) => known.has(String(id)))) delete manifest.object_selection
  markDerivedStale(manifest, 'recognition changed')
}

/** Subject/mode choice changed: prompt and everything after it is invalid. */
export function invalidateForChoice(manifest) {
  manifest.prompt = null
  manifest.prompt_card = null
  manifest.prompt_card_candidates = {}
  markDerivedStale(manifest, 'subject or mode changed')
}

/** Prompt changed: the card and everything downstream of it is invalid. */
export function invalidateForPrompt(manifest) {
  manifest.prompt_card = null
  manifest.prompt_card_candidates = {}
  markDerivedStale(manifest, 'prompt changed')
}

/** Read the current recognition JSON (manifest is authoritative). */
export async function loadCurrentRecognition(runsRoot, repoRoot, runId, manifest) {
  const record = manifest.recognition
  if (!record?.file) return null
  const abs = path.isAbsolute(record.file) ? record.file : path.resolve(repoRoot, record.file)
  const rel = path.relative(runDirOf(runsRoot, runId), abs)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('recognition file escapes the run')
  const stat = await fs.stat(abs).catch(() => null)
  if (!stat?.isFile()) throw new Error('recognition file is missing: ' + record.file)
  if (record.sha256) {
    const actual = await sha256File(abs)
    if (actual !== record.sha256) throw new Error('recognition file changed since it was recorded; re-import it')
  }
  return { abs, data: await readJson(abs) }
}

export async function nextRecognitionVersion(runsRoot, runId) {
  const dir = path.join(runDirOf(runsRoot, runId), 'recognition')
  const entries = await fs.readdir(dir).catch(() => [])
  let max = 0
  for (const name of entries) {
    const m = /^recognition-v(\d+)\.json$/.exec(name)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max + 1
}

export { toStoredPath }
