/**
 * Offline end-to-end test of the tool surface, using a throwaway runs root.
 * Proves the no-spend half of the loop works before anything is installed.
 * Run: node test/tools.mjs
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerTools } from '../src/tools.js'

const here = path.dirname(fileURLToPath(import.meta.url))

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'i2p-test-'))
const runsRoot = path.join(tmp, 'runs')

// A self-contained 1x1 PNG: the test must not depend on any repository fixture.
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const sample = path.join(tmp, 'sample.png')
await fs.writeFile(sample, SAMPLE_PNG)
const registry = new Map()

const ctx = {
  tools: { register(def) { registry.set(def.name, def) } },
  get(key) {
    if (key === 'workingDirectory') return { ensure: async () => tmp }
    return undefined
  },
}
registerTools(ctx, { runsRoot, tripoApiKeyEnv: 'TRIPO_API_KEY' })
const call = async (name, args) => registry.get(name).execute(args, { signal: undefined, agent: {} })
const render = (name, value) => registry.get(name).output.render({}, value)

let failures = 0
const check = (label, condition, extra) => {
  if (!condition) {
    failures += 1
    console.log('FAIL ' + label + (extra ? ' :: ' + extra : ''))
  } else {
    console.log('ok   ' + label)
  }
}

// 1. create project
const created = await call('i2p_create_project', { title: 'Purple rabbit fixture', image_path: sample })
check('create_project returns run id', created.ok && /^run-/.test(created.run_id), JSON.stringify(created))
check('create_project archived the photo', created.image?.sha256?.length === 64)
check('create_project sniffed pixels', created.image.width === 1 && created.image.height === 1, JSON.stringify(created.image))

// 2. bad recognition is rejected with field paths
const bad = await call('i2p_save_recognition', {
  run_id: created.run_id,
  observation: 'bad input probe',
  recognition: { object_category: ['toy'], subjects: [] },
})
check('invalid recognition is refused', bad.ok === false && bad.errors.length > 0, JSON.stringify(bad).slice(0, 300))
check('errors name the field path', bad.errors.some((e) => e.includes('subject_scope')), JSON.stringify(bad.errors))

// 3. good recognition
const recognition = {
  object_category: ['toy'],
  subject_scope: { description: 'A purple toy rabbit, fully visible', bbox_normalized: [0.12, 0.06, 0.86, 0.92], confidence: 'high' },
  subjects: [{
    id: 'S1',
    name: 'Purple toy rabbit',
    category: 'toy',
    must_keep: true,
    is_manmade: true,
    bbox_normalized: [0.12, 0.06, 0.86, 0.92],
    components: [
      { id: 'C1', name: 'Head', type: 'part', must_keep: true },
      { id: 'C2', name: 'Long ears', type: 'part', must_keep: true },
      { id: 'C3', name: 'Body', type: 'part', must_keep: true },
    ],
  }],
  spatial_relations: [{ from: 'S1.C1', relation: 'attached to', to: 'S1.C3' }],
  key_structures: ['Long-ear silhouette and head connection', 'Body-to-head ratio', 'Limb silhouettes'],
  visible_colors_textures: [{ name: 'Main subject', color: 'Light purple', where: 'Entire body', texture: 'Plush surface' }],
  simplifiable: ['Fur detail'],
  background_to_ignore: ['Plain background'],
  unknown_or_invisible: ['Rear details', 'Internal stuffing'],
  feature_evidence: [{ feature: 'Long-ear silhouette and head connection', evidence_status: 'VISIBLE', importance: 'CRITICAL' }],
}
const saved = await call('i2p_save_recognition', { run_id: created.run_id, recognition, observation: 'Purple toy rabbit, front view, white background.' })
check('save_recognition ok', saved.ok === true, JSON.stringify(saved).slice(0, 400))
check('save_recognition scope ACCEPT', saved.scope?.status === 'ACCEPT', JSON.stringify(saved.scope))

// 4. confirm
const confirmed = await call('i2p_confirm', {
  run_id: created.run_id, subject_ids: ['S1'], mode: 'TEXTURE', user_answer: 'Select this rabbit, texture priority',
})
check('confirm ok', confirmed.ok === true, JSON.stringify(confirmed).slice(0, 300))

// 5. build prompt
const prompt = await call('i2p_build_prompt', { run_id: created.run_id })
check('build_prompt ok', prompt.ok === true, JSON.stringify(prompt).slice(0, 300))
check('prompt is deterministic sha', typeof prompt.sha256 === 'string' && prompt.sha256.length === 64)
check('prompt mentions category', prompt.text.includes('Object category: toy'))
check('prompt carries unknown boundaries', prompt.text.includes('Unknown/not visible'))

// 5b. rebuilding the same prompt reuses the version
const prompt2 = await call('i2p_build_prompt', { run_id: created.run_id })
check('rebuild reuses the same version', prompt2.version === prompt.version && prompt2.reused === true, prompt2.version + ' vs ' + prompt.version)

// 5c. prompt card (needs Python + Pillow + a CJK font)
const card = await call('i2p_prompt_card', { run_id: created.run_id })
if (card.ok === false) {
  if(process.env.I2P_REQUIRE_CARD==='1')check('required prompt card renders',false,String(card.error));
  console.log('SKIP prompt card :: ' + String(card.error).split('\n')[0].slice(0, 160))
} else {
  check('prompt_card renders a png', /prompt-card-(structure|texture)-v\d+\.png$/.test(card.card_file), card.card_file)
  check('prompt_card has the expected canvas', card.width === 1600 && card.height >= 1400 && card.height <= 2400, card.width + 'x' + card.height)
  check('prompt_card records both hashes', card.card_sha256?.length === 64 && card.prompt_sha256?.length === 64)
  const again = await call('i2p_prompt_card', { run_id: created.run_id })
  check('prompt_card is deterministic', again.card_sha256 === card.card_sha256 && again.bytes === card.bytes,
    again.card_sha256 + ' vs ' + card.card_sha256)
  const pngPath = path.join(tmp, card.card_file)
  const head = await fs.readFile(pngPath).then((b) => b.subarray(0, 8))
  check('prompt_card is really a png', head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47)
}

// 6. status
const status = await call('i2p_status', { run_id: created.run_id })
check('status reports prompt ok', status.stages.find((s) => s.stage === 'prompt').status === 'ok', JSON.stringify(status.stages))
check('status does not claim a model', status.stages.find((s) => s.stage === 'model').status === 'missing')
if (card.ok !== false) {
  check('status reports the card as present', status.stages.find((s) => s.stage === 'prompt_card').status === 'ok',
    JSON.stringify(status.stages.find((s) => s.stage === 'prompt_card')))
}

// 7. guard blocks a prompt whose recognition changed
const manifestPath = path.join(runsRoot, created.run_id, 'manifest.json')
const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
const recPath = path.isAbsolute(manifest.recognition.file) ? manifest.recognition.file : path.join(tmp, manifest.recognition.file)
const recJson = JSON.parse(await fs.readFile(recPath, 'utf8'))
recJson.key_structures.push('Tampered entry')
await fs.writeFile(recPath, JSON.stringify(recJson, null, 2), 'utf8')
let blocked = null
try {
  await call('i2p_build_prompt', { run_id: created.run_id })
} catch (error) {
  blocked = error.message
}
check('tampering with recognition blocks the prompt', typeof blocked === 'string' && blocked.includes('changed'), String(blocked))

console.log('\n' + (failures === 0 ? 'ALL TOOL CHECKS PASSED' : failures + ' TOOL CHECK FAILURE(S)'))
console.log('temp runs root: ' + runsRoot)
await fs.rm(tmp, { recursive: true, force: true })
process.exit(failures === 0 ? 0 : 1)
