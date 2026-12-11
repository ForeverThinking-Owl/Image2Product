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
  // Closed rectangular box with static scene geometry, extents 2 x 3 x 1.
  const positions=[0,0,0, 2,0,0, 2,3,0, 0,3,0, 0,0,1, 2,0,1, 2,3,1, 0,3,1];
  const indices=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,0,4,7,0,7,3,1,2,6,1,6,5];
  const bin=Buffer.alloc(positions.length*4+indices.length*2);
  positions.forEach((v,i)=>bin.writeFloatLE(v,i*4));
  indices.forEach((v,i)=>bin.writeUInt16LE(v,positions.length*4+i*2));
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:positions.length*4,target:34962},{buffer:0,byteOffset:positions.length*4,byteLength:indices.length*2,target:34963}],accessors:[{bufferView:0,componentType:5126,count:8,type:'VEC3',min:[0,0,0],max:[2,3,1]},{bufferView:1,componentType:5123,count:indices.length,type:'SCALAR'}]};
  const json=Buffer.from(JSON.stringify(doc),'utf8'), padded=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,0x20)]);
  const head=Buffer.alloc(12);head.write('glTF',0);head.writeUInt32LE(2,4);head.writeUInt32LE(12+8+padded.length+8+bin.length,8);
  const jh=Buffer.alloc(8),bh=Buffer.alloc(8);jh.writeUInt32LE(padded.length,0);jh.write('JSON',4);bh.writeUInt32LE(bin.length,0);bh.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([head,jh,padded,bh,bin]);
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
    object_category: ['furniture'],
    subject_scope: { description: 'Rectangular cabinet shape fixture', bbox_normalized: [0.1, 0.1, 0.9, 0.9], confidence: 'high' },
    subjects: [{ id: 'S1', name: 'Cabinet', category: 'furniture', must_keep: true, is_manmade: true, components: [] }],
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

// Early Web candidate preview is local, versioned and independent of final acceptance.
const preview=await call('i2p_web_deliverable',{run_id:created.run_id,variant:'A',purpose:'candidate'});
check('unlocked candidate preview succeeds',preview.ok===true,JSON.stringify(preview).slice(0,400));
if(preview.ok){
 const receipt=JSON.parse(await fs.readFile(path.resolve(tmp,preview.receipt_file),'utf8'));
 check('candidate receipt binds source and model',receipt.model_sha256===status.model_sha256&&receipt.source_binding.recognition_sha256===manifest.models.A.source_recognition_sha256);
 check('preview is visibly unapproved',(await fs.readFile(path.resolve(tmp,preview.file),'utf8')).includes('UNAPPROVED SHAPE PREVIEW'));
 check('candidate model snapshot equals downloaded bytes',(await fs.readFile(path.resolve(tmp,preview.model_file))).equals(modelBytes));
 check('proportions state is explicit',['AVAILABLE','UNAVAILABLE'].includes(preview.proportions.status));
 if(process.env.I2P_REQUIRE_SHAPE==='1'){
  check('real mesh inspection is required',preview.proportions.status==='AVAILABLE',JSON.stringify(preview.proportions));
 }
 if(preview.proportions.status==='AVAILABLE'){
  const r=preview.proportions.normalized_to_largest;
  check('actual shape ratios, not source measurements',r.length===3&&Math.abs(r[0]-2/3)<1e-8&&Math.abs(r[1]-1)<1e-8&&Math.abs(r[2]-1/3)<1e-8&&preview.proportions.absolute_scale==='UNCONFIRMED',JSON.stringify(r));
 }
 if(preview.proportions.status==='AVAILABLE'){
  const shape_reference={preview_id:preview.preview_id,receipt_sha256:preview.receipt_sha256,axis_map:{width_mm:'x',height_mm:'y',depth_mm:'z'},axis_review:{confirmed:true,user_answer:'Fixture orientation reviewed: x width, y height, z depth'},anchor_field:'width_mm'};
  const args={run_id:created.run_id,intent:'new_design',shape_reference};
  const noAnchor=await call('i2p_furniture_parameters',args);
  check('no scale invented without an independent anchor',noAnchor.ok&&noAnchor.shape_fit.state==='NEED_ANCHOR'&&Object.keys(noAnchor.shape_fit.suggestions).length===0,JSON.stringify(noAnchor).slice(0,400));
  if(noAnchor.ok)check('form links candidate and supports entering anchor',(await fs.readFile(path.resolve(tmp,noAnchor.file),'utf8')).includes('apply-shape'));
  const form=await call('i2p_furniture_parameters',{...args,suggestions:{width_mm:800,panel_mm:18,back_mm:5,shelf_count:3}});
  check('shape ratios prefill missing overall dimensions',form.ok&&Math.abs(form.preflight.known_parameters.height_mm-1200)<1e-8&&Math.abs(form.preflight.known_parameters.depth_mm-400)<1e-8,JSON.stringify(form).slice(0,500));
  const conflict=await call('i2p_furniture_parameters',{...args,suggestions:{width_mm:800,depth_mm:350,panel_mm:18,back_mm:5,shelf_count:3}});
  check('shape evidence preserves explicit dimensions',conflict.ok&&conflict.preflight.known_parameters.depth_mm===350&&conflict.shape_fit.conflicts.some(c=>c.field==='depth_mm'),JSON.stringify(conflict).slice(0,500));
  const spec={value:360,unit:'mm',kind:'REFERENCE_PRODUCT_SPEC',url:'https://example.com/cabinet',title:'Synthetic fixture specification',publisher:'Fixture',locator:'Dimension table',accessed_on:'2026-12-10',applicability:'Test only, nominal design reference'};
  const sourced=await call('i2p_furniture_parameters',{...args,suggestions:{width_mm:800,panel_mm:18,back_mm:5,shelf_count:3},parameter_sources:{depth_mm:spec}});
  check('sourced reference takes priority over generated shape',sourced.ok&&sourced.preflight.known_parameters.depth_mm===360&&sourced.shape_fit.conflicts.some(c=>c.field==='depth_mm'),JSON.stringify(sourced).slice(0,500));
  const badAxes=await call('i2p_furniture_parameters',{...args,shape_reference:{...shape_reference,axis_map:{width_mm:'x',height_mm:'x',depth_mm:'z'}}});
  check('duplicate semantic axes rejected',badAxes.ok===false);
  const unreviewed=await call('i2p_furniture_parameters',{...args,shape_reference:{...shape_reference,axis_review:{confirmed:false,user_answer:''}}});
  check('unreviewed orientation rejected',unreviewed.ok===false);
  const badHash=await call('i2p_furniture_parameters',{...args,shape_reference:{...shape_reference,receipt_sha256:'0'.repeat(64)}});
  check('wrong candidate receipt hash rejected',badHash.ok===false);
  if(conflict.ok){
   const saved=await call('i2p_furniture_save',{...args,expected_revision:conflict.expected_revision,source_binding_sha256:conflict.source_binding_sha256,parameters:conflict.preflight.known_parameters,approval:{confirmed:true,user_answer:'Fixture nominal cabinet targets reviewed'}});
   check('confirmed engineering revision records candidate binding',saved.ok&&saved.shape_binding.model_sha256===preview.model_sha256&&saved.shape_binding.decisions.some(d=>d.id==='depth_mm'&&!d.matches_shape_proportion),JSON.stringify(saved).slice(0,500));
   if(saved.ok){
    const current=await call('i2p_product_get',{run_id:created.run_id});
    check('current revision revalidates shape binding',current.ok&&current.shape_binding.request.receipt_sha256===preview.receipt_sha256,JSON.stringify(current).slice(0,400));
    const snapshot=path.resolve(tmp,preview.model_file);
    await fs.appendFile(snapshot,Buffer.from([0]));
    const tampered=await call('i2p_product_get',{run_id:created.run_id});
    check('tampered shape evidence blocks revision read',tampered.ok===false);
    await fs.writeFile(snapshot,modelBytes);
   }
  }
 }
 const second=await call('i2p_web_deliverable',{run_id:created.run_id,variant:'A',purpose:'candidate',inspect_proportions:false});
 check('repeat preview has separate receipt',second.ok===true&&second.preview_id!==preview.preview_id&&second.proportions.status==='NOT_REQUESTED');
 const afterPreview=JSON.parse(await fs.readFile(path.join(runsDirOf(),'manifest.json'),'utf8'));
 check('early preview does not lock or publish',!afterPreview.model&&!afterPreview.deliverables?.web);
 const final=await call('i2p_web_deliverable',{run_id:created.run_id});
 check('final Web still requires lock',final.ok===false);
 check('preview did not incur another provider call',state.creates===1);
 await fs.appendFile(modelAbs,Buffer.from([0]));
 const corrupted=await call('i2p_web_deliverable',{run_id:created.run_id,purpose:'candidate'});
 check('tampered candidate cannot create preview',corrupted.ok===false);
 await fs.writeFile(modelAbs,modelBytes);
}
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
