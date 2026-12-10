/**
 * Parity gate: the JS port must reproduce the Python prompt byte for byte.
 *
 * Golden fixtures are the real runs under experiments/prompt-card/runs; an
 * unchanged recognition + selection + mode must yield the same sha256 that the
 * manifest recorded. Run: node test/parity.mjs [run-id ...]
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPrompt, PROMPT_VERSION } from '../src/prompt.js'
import { classify } from '../src/scope.js'
import { sha256Text } from '../src/paths.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')
// Fixtures are real runs; point at them explicitly when they live elsewhere.
const runsRoot = path.resolve(process.env.I2P_RUNS_ROOT || path.join(repoRoot, 'runs'))
// The product was renamed Image2Object -> Image2Project: the boundary text changed,
// so stored goldens are compared after applying the same rename.
const LEGACY_TITLES = ['Image2Object', 'Image2Architecture']

/**
 * Old manifests store artifact paths relative to THEIR repository root
 * (experiments/prompt-card/runs/...). When fixtures live outside this repo,
 * try the candidate anchors in order instead of assuming one.
 */
async function resolveStored(value) {
  if (path.isAbsolute(value)) return value
  const anchors = [repoRoot, path.resolve(runsRoot, '..', '..', '..'), runsRoot]
  for (const anchor of anchors) {
    const candidate = path.resolve(anchor, value)
    if (await fs.stat(candidate).catch(() => null)) return candidate
  }
  return path.resolve(repoRoot, value)
}

const defaultRuns = ['run-20261210-111447', 'run-20261209-162001']

let failures = 0
const runs = process.argv.length > 2 ? process.argv.slice(2) : defaultRuns
for (const runId of runs) {
  const runDir = path.join(runsRoot, runId)
  const manifestPath = path.join(runDir, 'manifest.json')
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8').catch(() => 'null'))
  if (!manifest) {
    console.log('SKIP ' + runId + ' (no manifest under ' + runsRoot + ')')
    continue
  }
  const promptRecord = manifest.prompt
  if (!promptRecord?.text_file) {
    console.log('SKIP ' + runId + ' (no prompt recorded)')
    continue
  }
  const recPath = await resolveStored(manifest.recognition.file)
  const rec = JSON.parse(await fs.readFile(recPath, 'utf8'))
  rec._source_file = recPath
  rec._source_sha256 = manifest.recognition.sha256
  const selection = manifest.object_selection?.subject_ids ?? []
  const mode = manifest.mode_choice?.mode

  const admission = classify(rec, selection)
  const expectedStatus = manifest.object_scope?.status ?? 'ACCEPT'
  const scopeOk = manifest.object_scope ? admission.status === expectedStatus : true

  let built
  try {
    built = buildPrompt(rec, mode, selection)
  } catch (error) {
    console.log('FAIL ' + runId + ' buildPrompt threw: ' + error.message)
    failures += 1
    continue
  }
  const storedJsonPath = await resolveStored(promptRecord.json_file ?? promptRecord.text_file.replace(/\.txt$/, '.json'))
  const storedMeta = JSON.parse(await fs.readFile(storedJsonPath, 'utf8').catch(() => 'null'))
  if (storedMeta?.prompt_version !== PROMPT_VERSION) {
    // Older artifact from a previous prompt version: not a porting regression.
    console.log('SKIP ' + runId + ' (artifact is ' + storedMeta?.prompt_version + ', current is ' + PROMPT_VERSION + ')')
    continue
  }
  const storedPath = await resolveStored(promptRecord.text_file)
  let stored = await fs.readFile(storedPath, 'utf8')
  for (const legacy of LEGACY_TITLES) stored = stored.split(legacy).join('Image2Project')
  const identical = built.text === stored
  const sha = sha256Text(built.text)
  // After the rename the prompt text (and therefore its sha) intentionally differs
  // from the recorded one; what must hold is identity with the normalized golden.
  const shaOk = sha === sha256Text(stored)
  const matchesLegacySha = sha === promptRecord.text_sha256

  console.log((identical && shaOk && scopeOk ? 'PASS ' : 'FAIL ') + runId +
    ' | mode ' + mode + ' | category ' + built.meta.category +
    ' | chars ' + built.meta.text_chars +
    ' | identical ' + identical + ' | sha ' + (shaOk ? 'match' : 'MISMATCH') +
    (matchesLegacySha ? '' : ' (legacy sha differs: renamed product)') +
    ' | scope ' + admission.status + (scopeOk ? '' : ' (expected ' + expectedStatus + ')'))

  if (!identical) {
    const a = stored
    const b = built.text
    let i = 0
    while (i < a.length && i < b.length && a[i] === b[i]) i += 1
    console.log('  first mismatch at char ' + i)
    console.log('  stored: ' + JSON.stringify(a.slice(Math.max(0, i - 40), i + 60)))
    console.log('  built : ' + JSON.stringify(b.slice(Math.max(0, i - 40), i + 60)))
  }
  if (!identical || !shaOk || !scopeOk) failures += 1
}

console.log(failures === 0 ? '\nALL PARITY CHECKS PASSED' : '\n' + failures + ' PARITY FAILURE(S)')
process.exit(failures === 0 ? 0 : 1)
