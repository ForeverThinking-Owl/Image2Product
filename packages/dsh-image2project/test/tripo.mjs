/**
 * Tripo flow against a local mock: no network, no credits.
 * Proves the approval gate, the double-charge guard and the GLB download.
 * Run: node test/tripo.mjs
 */
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { registerTools } from '../src/tools.js'

function minimalGlb() {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' } }), 'utf8')
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)])
  const total = 12 + 8 + padded.length
  const header = Buffer.alloc(12)
  header.write('glTF', 0, 'ascii')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(total, 8)
  const chunk = Buffer.alloc(8)
  chunk.writeUInt32LE(padded.length, 0)
  chunk.write('JSON', 4, 'ascii')
  return Buffer.concat([header, chunk, padded])
}

const state = { balance: 100, polls: 0, uploads: 0, creates: 0, taskId: 'task_demo_1' }
const glb = minimalGlb()

function json(response, body, status = 200) {
  const data = Buffer.from(JSON.stringify(body), 'utf8')
  response.writeHead(status, { 'content-type': 'application/json', 'content-length': data.length })
  response.end(data)
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  if (request.method === 'GET' && url.pathname === '/account/balance') {
    json(response, { code: 0, data: { balance: state.balance, currency: 'USD', frozen: 0 } })
    return
  }
  if (request.method === 'POST' && url.pathname === '/files') {
    state.uploads += 1
    request.resume()
    json(response, { code: 0, data: { file_token: 'tok_demo' } })
    return
  }
  if (request.method === 'POST' && url.pathname === '/generation/image-to-model') {
    request.resume()
    state.creates += 1
    state.balance -= 30
    json(response, { code: 0, data: { task_id: state.taskId } })
    return
  }
  if (request.method === 'GET' && url.pathname === '/tasks/' + state.taskId) {
    state.polls += 1
    if (state.polls <= 1) {
      json(response, { code: 0, data: { task_id: state.taskId, status: 'running', progress: 42, output: {} } })
    } else {
      json(response, {
        code: 0,
        data: {
          task_id: state.taskId,
          status: 'success',
          progress: 100,
          output: { model_url: 'http://127.0.0.1:' + server.address().port + '/model.glb' },
        },
      })
    }
    return
  }
  if (request.method === 'GET' && url.pathname === '/model.glb') {
    response.writeHead(200, { 'content-type': 'model/gltf-binary', 'content-length': glb.length })
    response.end(glb)
    return
  }
  json(response, { code: 404, message: 'not found' }, 404)
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'i2p-tripo-'))
const runsRoot = path.join(tmp, 'runs')
const registry = new Map()
const ctx = {
  tools: { register(def) { registry.set(def.name, def) } },
  get(key) { return key === 'workingDirectory' ? { ensure: async () => tmp } : undefined },
}
registerTools(ctx, { runsRoot, tripoBaseUrl: base, tripoApiKey: 'tsk_mock', tripoModel: 'v3.1-test' })
const call = (name, args) => registry.get(name).execute(args, { agent: {} })

let failures = 0
const check = (label, condition, extra) => {
  if (!condition) {
    failures += 1
    console.log('FAIL ' + label + (extra ? ' :: ' + extra : ''))
  } else {
    console.log('ok   ' + label)
  }
}

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const sample = path.join(tmp, 'photo.png')
await fs.writeFile(sample, png)

const created = await call('i2p_create_project', { title: 'Tripo mock', image_path: sample })
await call('i2p_save_recognition', {
  run_id: created.run_id,
  observation: 'mock',
  recognition: {
    object_category: ['toy'],
    subject_scope: { description: 'A toy', bbox_normalized: [0.1, 0.1, 0.9, 0.9], confidence: 'high' },
    subjects: [{ id: 'S1', name: 'Toy', category: 'toy', must_keep: true, is_manmade: true, components: [] }],
    spatial_relations: [], key_structures: ['Silhouette'],
    visible_colors_textures: [], simplifiable: [], background_to_ignore: [], unknown_or_invisible: ['Back'],
  },
})
await call('i2p_confirm', { run_id: created.run_id, subject_ids: ['S1'], mode: 'STRUCTURE', user_answer: 'Structure priority' })
await call('i2p_build_prompt', { run_id: created.run_id })

// 1. balance
const balance = await call('i2p_tripo_balance', {})
check('balance reads the mock site', balance.ok === true && balance.balance === 100, JSON.stringify(balance))

// 2. submit without approval is refused
const unapproved = await call('i2p_tripo_submit', { run_id: created.run_id, crop: 'full', approval: { confirmed: false, user_answer: '' } })
check('submit without approval is refused', unapproved.ok === false, JSON.stringify(unapproved))
check('refusal explains what is missing', String(unapproved.error).includes('confirmed'), String(unapproved.error))
check('refusal did not upload anything', state.uploads === 0 && state.creates === 0)

// 3. submit with approval
const submitted = await call('i2p_tripo_submit', {
  run_id: created.run_id, crop: 'full',
  approval: { confirmed: true, user_answer: 'Approved, submit' },
})
check('submit creates a task', submitted.ok === true && submitted.task_id === 'task_demo_1', JSON.stringify(submitted))
check('submit records the balance before', submitted.balance_before === 100, String(submitted.balance_before))
check('submit uploaded exactly once', state.uploads === 1 && state.creates === 1)

// 4. a second submit must not pay twice
const twice = await call('i2p_tripo_submit', {
  run_id: created.run_id, crop: 'full',
  approval: { confirmed: true, user_answer: 'Repeat request' },
})
check('a second submit is refused', twice.ok === false && String(twice.error).includes('already has a Tripo task'), JSON.stringify(twice))
check('no second upload happened', state.uploads === 1 && state.creates === 1)
const other = await call('i2p_tripo_submit', {
  run_id: created.run_id, crop: 'full', variant: 'B', reroll: true,
  approval: { confirmed: true, user_answer: 'test new variant' },
})
check('active task blocks another variant', other.ok === false && String(other.error).includes('Another variant'))
check('other variant did not submit', state.creates === 1)

// 5. poll
const status = await call('i2p_tripo_status', { run_id: created.run_id, wait_seconds: 20 })
check('poll waits for the terminal state', status.status === 'downloaded', JSON.stringify(status))
check('model downloaded and hashed', /^[a-f0-9]{64}$/.test(status.model_sha256 ?? ''), String(status.model_sha256))
check('credits measured from the balance delta', status.paid_credits === 30, String(status.paid_credits))

const modelAbs = path.join(tmp, status.model_file)
const modelBytes = await fs.readFile(modelAbs)
check('downloaded artefact is a GLB v2', modelBytes.toString('ascii', 0, 4) === 'glTF' && modelBytes.readUInt32LE(4) === 2)
check('downloaded bytes match the recorded size', modelBytes.length === status.bytes)

// 6. polling again must not re-download
const cached = await call('i2p_tripo_status', { run_id: created.run_id })
check('second poll is served from disk', cached.cached === true && cached.model_sha256 === status.model_sha256)

// 7. manifest reflects the model and the spend
const manifest = JSON.parse(await fs.readFile(path.join(runsDirOf(), 'manifest.json'), 'utf8'))
function runsDirOf() { return path.join(runsRoot, created.run_id) }
check('manifest records the candidate model', manifest.models?.A?.sha256 === status.model_sha256, JSON.stringify(manifest.models?.A?.sha256))
check('manifest records the spend', manifest.cost?.paid_credits === 30, JSON.stringify(manifest.cost))
check('manifest does not lock the model', manifest.model === null || manifest.model === undefined, JSON.stringify(manifest.model))
check('submission records the user words', JSON.parse(await fs.readFile(path.join(runsDirOf(), 'submissions', 'A.json'), 'utf8')).approval.user_answer === 'Approved, submit')

const uncertain = path.join(runsDirOf(), 'submissions', 'B.json')
await fs.writeFile(uncertain, JSON.stringify({ variant: 'B', status: 'submission_outcome_unknown' }))
const blocked = await call('i2p_tripo_submit', {
  run_id: created.run_id, crop: 'full', variant: 'C', reroll: true,
  approval: { confirmed: true, user_answer: 'test uncertainty gate' },
})
check('unknown outcome blocks all paid variants', blocked.ok === false && String(blocked.error).includes('unknown'))
check('uncertain task did not cause a second charge', state.creates === 1)
await fs.rm(uncertain)
console.log('\n' + (failures === 0 ? 'ALL TRIPO CHECKS PASSED' : failures + ' TRIPO CHECK FAILURE(S)'))
server.close()
await fs.rm(tmp, { recursive: true, force: true })
process.exit(failures === 0 ? 0 : 1)
