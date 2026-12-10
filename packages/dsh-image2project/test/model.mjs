/**
 * End to end: mock Tripo -> download -> six views (real Blender) -> lock.
 * Skips the render/lock half when Blender is not installed.
 * Run: node test/model.mjs
 */
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { registerTools } from '../src/tools.js'

function cubeGlb() {
  const positions = new Float32Array([
    -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
    -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
  ])
  const indices = new Uint16Array([
    4, 5, 6, 4, 6, 7, 1, 0, 3, 1, 3, 2, 0, 4, 7, 0, 7, 3,
    5, 1, 2, 5, 2, 6, 3, 7, 6, 3, 6, 2, 0, 1, 5, 0, 5, 4,
  ])
  const bin = Buffer.alloc(positions.byteLength + indices.byteLength)
  Buffer.from(positions.buffer).copy(bin, 0)
  Buffer.from(indices.buffer).copy(bin, positions.byteLength)
  const json = {
    asset: { version: '2.0', generator: 'image2project-test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963 },
    ],
    buffers: [{ byteLength: bin.length }],
  }
  let jsonBytes = Buffer.from(JSON.stringify(json), 'utf8')
  if (jsonBytes.length % 4 !== 0) jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(4 - (jsonBytes.length % 4), 0x20)])
  const binPad = bin.length % 4 === 0 ? bin : Buffer.concat([bin, Buffer.alloc(4 - (bin.length % 4))])
  const total = 12 + 8 + jsonBytes.length + 8 + binPad.length
  const header = Buffer.alloc(12)
  header.write('glTF', 0, 'ascii')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(total, 8)
  const jsonHeader = Buffer.alloc(8)
  jsonHeader.writeUInt32LE(jsonBytes.length, 0)
  jsonHeader.write('JSON', 4, 'ascii')
  const binHeader = Buffer.alloc(8)
  binHeader.writeUInt32LE(binPad.length, 0)
  binHeader.write('BIN\0', 4, 'ascii')
  return Buffer.concat([header, jsonHeader, jsonBytes, binHeader, binPad])
}

const glb = cubeGlb()
const state = { balance: 100, polls: 0 }

function json(response, body, status = 200) {
  const data = Buffer.from(JSON.stringify(body), 'utf8')
  response.writeHead(status, { 'content-type': 'application/json', 'content-length': data.length })
  response.end(data)
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  if (request.method === 'GET' && url.pathname === '/account/balance') {
    json(response, { code: 0, data: { balance: state.balance, currency: 'USD' } })
    return
  }
  if (request.method === 'POST' && url.pathname === '/files') { request.resume(); json(response, { code: 0, data: { file_token: 'tok' } }); return }
  if (request.method === 'POST' && url.pathname === '/generation/image-to-model') {
    request.resume(); state.balance -= 30
    json(response, { code: 0, data: { task_id: 'task_model' } })
    return
  }
  if (request.method === 'GET' && url.pathname === '/tasks/task_model') {
    state.polls += 1
    const done = state.polls > 1
    json(response, { code: 0, data: { task_id: 'task_model', status: done ? 'success' : 'running', progress: done ? 100 : 50, output: done ? { model_url: 'http://127.0.0.1:' + server.address().port + '/m.glb' } : {} } })
    return
  }
  if (request.method === 'GET' && url.pathname === '/m.glb') {
    response.writeHead(200, { 'content-type': 'model/gltf-binary', 'content-length': glb.length })
    response.end(glb)
    return
  }
  json(response, { code: 404, message: 'nope' }, 404)
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = 'http://127.0.0.1:' + server.address().port

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'i2p-model-'))
const runsRoot = path.join(tmp, 'runs')
const registry = new Map()
const ctx = {
  tools: { register(def) { registry.set(def.name, def) } },
  get(key) { return key === 'workingDirectory' ? { ensure: async () => tmp } : undefined },
}
registerTools(ctx, { runsRoot, tripoBaseUrl: base, tripoApiKey: 'tsk_mock' })
const call = (name, args) => registry.get(name).execute(args, { agent: {} })

let failures = 0
let skipped = 0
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

const created = await call('i2p_create_project', { title: 'Model flow', image_path: sample })
await call('i2p_save_recognition', {
  run_id: created.run_id,
  observation: 'mock',
  recognition: {
    object_category: ['toy'],
    subject_scope: { description: 'A toy cube', bbox_normalized: [0.1, 0.1, 0.9, 0.9], confidence: 'high' },
    subjects: [{ id: 'S1', name: 'Toy', category: 'toy', must_keep: true, is_manmade: true, components: [] }],
    spatial_relations: [], key_structures: ['Six faces'],
    visible_colors_textures: [], simplifiable: [], background_to_ignore: [], unknown_or_invisible: ['Back'],
  },
})
await call('i2p_confirm', { run_id: created.run_id, subject_ids: ['S1'], mode: 'STRUCTURE', user_answer: 'Structure priority' })
await call('i2p_build_prompt', { run_id: created.run_id })
await call('i2p_tripo_submit', { run_id: created.run_id, crop: 'full', approval: { confirmed: true, user_answer: 'Submit' } })
const downloaded = await call('i2p_tripo_status', { run_id: created.run_id, wait_seconds: 20 })
check('model downloaded from the mock', downloaded.status === 'downloaded', JSON.stringify(downloaded))

// locking before any views must be refused
const premature = await call('i2p_lock_model', { run_id: created.run_id, acceptance: { user_answer: 'Approved' } })
check('lock before views is refused', premature.ok === false && String(premature.error).includes('i2p_render_views'), JSON.stringify(premature))

// locking without the user's words must be refused
const noWords = await call('i2p_lock_model', { run_id: created.run_id, acceptance: { user_answer: '   ' } })
check('lock without user words is refused', noWords.ok === false, JSON.stringify(noWords))

const views = await call('i2p_render_views', { run_id: created.run_id, size: 480 })
if (views.ok === false && String(views.error).includes('Blender not found')) {
  skipped = 1
  console.log('SKIP render + lock :: Blender is not installed on this machine')
} else {
  check('six views rendered', views.ok === true && views.views.length === 6, JSON.stringify(views).slice(0, 300))
  check('contact sheet composed', typeof views.sheet_file === 'string' && views.sheet_file.endsWith('sheet.png'), String(views.sheet_file))

  const viewsDir = path.dirname(path.join(tmp, views.views[0] ? views.views[0].file : 'x'))
  const sizes = await Promise.all(views.views.map((v) => fs.stat(path.join(tmp, v.file)).then((s) => s.size).catch(() => 0)))
  check('every view is a real png', sizes.every((size) => size > 1000), JSON.stringify(sizes))

  // the web page needs a locked model, not just a candidate
  const webBeforeLock = await call('i2p_web_deliverable', { run_id: created.run_id })
  check('web deliverable needs a locked model', webBeforeLock.ok === false && String(webBeforeLock.error).includes('i2p_lock_model'), JSON.stringify(webBeforeLock))

  const locked = await call('i2p_lock_model', { run_id: created.run_id, acceptance: { user_answer: 'Approved, use this model' } })
  check('lock succeeds after review', locked.ok === true && locked.sha256 === downloaded.model_sha256, JSON.stringify(locked))
  check('lock records the user words', locked.acceptance === 'Approved, use this model')

  const manifest = JSON.parse(await fs.readFile(path.join(runsRoot, created.run_id, 'manifest.json'), 'utf8'))
  check('manifest.model recorded', manifest.model?.sha256 === downloaded.model_sha256, JSON.stringify(manifest.model?.sha256))
  check('quality is USER_ACCEPTED, not a score', manifest.model?.quality_status === 'USER_ACCEPTED', String(manifest.model?.quality_status))
  check('print readiness is not claimed', manifest.model?.checks?.print_readiness === 'not evaluated', String(manifest.model?.checks?.print_readiness))
  check('candidate and lock agree', manifest.models?.A?.sha256 === manifest.model?.sha256)

  const status = await call('i2p_status', { run_id: created.run_id })
  check('status reports model ok', status.stages.find((s) => s.stage === 'model').status === 'ok', JSON.stringify(status.stages.find((s) => s.stage === 'model')))

  // the web deliverable
  const web = await call('i2p_web_deliverable', { run_id: created.run_id })
  check('web deliverable built', web.ok === true && web.file.endsWith('index.html'), JSON.stringify(web).slice(0, 300))
  const html = await fs.readFile(path.join(tmp, web.file), 'utf8')
  check('page is self contained', html.includes('<canvas id="view">') && html.includes('type="application/json"'))
  check('page embeds the model bytes', web.model_inline === true && html.length > 2_000_000, String(html.length))
  check('page records the acceptance', html.includes('Approved, use this model'))
  check('page states print readiness is unevaluated', html.includes('not evaluated'), 'missing disclaimer')
  check('page offers seven viewing angles', ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom', 'Axonometric'].every((label) => html.includes('"label":"' + label + '"')), 'missing a view')
  check('page has a material panel', html.includes('id="materials"'))

  const webManifest = JSON.parse(await fs.readFile(path.join(runsRoot, created.run_id, 'manifest.json'), 'utf8'))
  check('manifest records the deliverable', webManifest.deliverables?.web?.model_sha256 === downloaded.model_sha256)

  const statusAfter = await call('i2p_status', { run_id: created.run_id })
  check('status reports web ok', statusAfter.stages.find((s) => s.stage === 'web').status === 'ok', JSON.stringify(statusAfter.stages.find((s) => s.stage === 'web')))

  // one declared size drives everything
  const noSize = await call('i2p_print_deliverable', { run_id: created.run_id })
  check('print refuses until a size is declared', noSize.ok === false && String(noSize.error).includes('i2p_set_size'), JSON.stringify(noSize))

  const sized = await call('i2p_set_size', { run_id: created.run_id, target_mm: 120 })
  check('one number is recorded', sized.ok === true && sized.target_mm === 120 && sized.axis === 'z', JSON.stringify(sized))
  check('the other dimensions are derived', sized.width_mm === 120 && sized.height_mm === 120, JSON.stringify(sized))

  const zero = await call('i2p_print_deliverable', { run_id: created.run_id, target_mm: 0 })
  check('an explicit zero is refused', zero.ok === false && String(zero.error).includes('positive'), JSON.stringify(zero))

  const print = await call('i2p_print_deliverable', { run_id: created.run_id })
  check('print uses the declared size', print.ok === true && print.target_mm === undefined, JSON.stringify(print).slice(0, 160))
  check('stl exported', print.ok === true && print.file.endsWith('model.stl'), JSON.stringify(print).slice(0, 300))
  const stlBytes = await fs.readFile(path.join(tmp, print.file))
  check('stl is binary (not ascii)', Buffer.isBuffer(stlBytes) && stlBytes.length > 84)
  check('declared size drives the height', Math.abs(print.bbox_mm.height - 120) < 0.5, JSON.stringify(print.bbox_mm))
  check('mesh stats are counted', print.mesh.triangles === 12, String(print.mesh.triangles))
  check('a closed cube is watertight', print.watertight === true, String(print.watertight))

  const axisX = await call('i2p_print_deliverable', { run_id: created.run_id, target_mm: 90, axis: 'x' })
  check('an explicit call still overrides', Math.abs(axisX.bbox_mm.width - 90) < 0.5, JSON.stringify(axisX.bbox_mm))

  const resized = await call('i2p_set_size', { run_id: created.run_id, target_mm: 200 })
  check('changing the size marks derived work stale', resized.stale_deliverables === 1, JSON.stringify(resized))
  const staleStatus = await call('i2p_status', { run_id: created.run_id })
  check('status shows the print record as stale', staleStatus.stages.find((s) => s.stage === 'print').status === 'stale', JSON.stringify(staleStatus.stages.find((s) => s.stage === 'print')))
  const resizedPrint = await call('i2p_print_deliverable', { run_id: created.run_id })
  check('the new size is used', Math.abs(resizedPrint.bbox_mm.height - 200) < 0.5, JSON.stringify(resizedPrint.bbox_mm))

  const printStatus = await call('i2p_status', { run_id: created.run_id })
  check('status reports print ok', printStatus.stages.find((s) => s.stage === 'print').status === 'ok', JSON.stringify(printStatus.stages.find((s) => s.stage === 'print')))

  // engineering deliverable
  const eng = await call('i2p_engineering_deliverable', { run_id: created.run_id })
  check('engineering sheet drawn', eng.ok === true && eng.png.endsWith('sheet.png'), JSON.stringify(eng).slice(0, 300))
  check('pdf produced', String(eng.pdf).endsWith('sheet.pdf'))
  check('sheet dimensions follow the declared size', Math.abs(eng.height_mm - 200) < 0.2, JSON.stringify(eng))
  const pdfBytes = await fs.readFile(path.join(tmp, eng.pdf))
  check('pdf really is a pdf', pdfBytes.subarray(0, 4).toString('ascii') === '%PDF')
  const sheetBytes = await fs.readFile(path.join(tmp, eng.png))
  check('sheet png is a png', sheetBytes.subarray(1, 4).toString('ascii') === 'PNG')

  const engStatus = await call('i2p_status', { run_id: created.run_id })
  check('status reports engineering ok', engStatus.stages.find((s) => s.stage === 'engineering').status === 'ok', JSON.stringify(engStatus.stages.find((s) => s.stage === 'engineering')))

  // tampering with a view must invalidate re-locking
  const target = path.join(tmp, views.views[2].file)
  await fs.writeFile(target, Buffer.from('not a png'))
  const tampered = await call('i2p_lock_model', { run_id: created.run_id, acceptance: { user_answer: 'Lock again' } })
  check('tampered view blocks re-locking', tampered.ok === false && String(tampered.error).includes('no longer matches'), JSON.stringify(tampered))
}

console.log('\n' + (failures === 0 ? 'ALL MODEL CHECKS PASSED' + (skipped ? ' (render/lock skipped)' : '') : failures + ' MODEL CHECK FAILURE(S)'))
server.close()
await fs.rm(tmp, { recursive: true, force: true })
process.exit(failures === 0 ? 0 : 1)
