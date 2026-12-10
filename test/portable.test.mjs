import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { createRuntime } from '../skills/image2project/scripts/runtime.mjs'

const cli = fileURLToPath(new URL('../skills/image2project/scripts/image2project.mjs',import.meta.url))
const names = ['i2p_doctor','i2p_create_project','i2p_save_recognition','i2p_confirm','i2p_build_prompt','i2p_status','i2p_prompt_card','i2p_tripo_balance','i2p_tripo_submit','i2p_tripo_status','i2p_render_views','i2p_lock_model','i2p_web_deliverable','i2p_print_deliverable','i2p_engineering_deliverable','i2p_set_size','i2p_fallback_model','i2p_pattern_templates','i2p_build_pattern','i2p_capabilities','i2p_algorithms','i2p_calculate','i2p_hardware_catalog','i2p_hardware_check','i2p_furniture_reference','i2p_furniture_parameters','i2p_furniture_save','i2p_product_get','i2p_provider_probe','i2p_provider_execute','i2p_provider_result','i2p_iteration_feedback','i2p_project_history','i2p_connections_refresh']

test('one registry exposes 34 active tools and no retired tool', async () => {
  const rt = await createRuntime()
  assert.deepEqual(rt.list().map(t=>t.name).sort(),names.sort())
  assert.equal(rt.version,'0.14.0-alpha.1')
  const math=await rt.call('i2p_algorithms')
  assert.ok(math.algorithms.length>=14)
  assert.equal((await rt.call('i2p_calculate',{algorithm_id:'furniture.open_cabinet_preflight',inputs:{parameters:{width_mm:800,panel_mm:18}}})).result.derived.internal_width_mm,764)
  assert.equal((await rt.call('i2p_calculate',{algorithm_id:'geometry.even_openings',inputs:{span_mm:100,thickness_mm:10,divider_count:2}})).result.value_mm,80/3)
  assert.equal((await rt.call('i2p_calculate',{algorithm_id:'arbitrary_code',inputs:{}})).error,'ALGORITHM_NOT_REGISTERED')
  assert.ok((await rt.call('i2p_hardware_catalog')).devices.some(x=>x.type==='panel_saw'&&x.state==='profile_only'))
  assert.equal((await rt.call('i2p_provider_probe',{provider_id:'unregistered'})).error,'PROVIDER_NOT_IMPLEMENTED')
  const fresh=await rt.call('i2p_connections_refresh',{provider_id:'tripo',online:false})
  assert.equal(fresh.snapshot.preferred_protocol,'api')
  assert.equal(fresh.snapshot.upstream.status,'OFFLINE_NOT_CHECKED')
  assert.equal((await rt.call('i2p_connections_refresh',{provider_id:'unregistered',online:false})).ok,false)
  const catalog = await rt.call('i2p_capabilities')
  assert.equal(catalog.ok, true)
  assert.ok(catalog.count >= 20)
  const cad = await rt.call('i2p_capabilities', { capability: 'geometry.solid' })
  assert.equal(cad.capabilities[0].providers[0].id, 'cadquery')
  assert.equal(cad.capabilities[0].providers[0].binding, 'planned')
  assert.ok(cad.capabilities[0].outputs.includes('STEP'))
  const models = await rt.call('i2p_capabilities', { provider_kind: 'ai_model' })
  const modelProviders=models.capabilities.flatMap(c=>c.providers)
  assert.ok(modelProviders.every(p=>p.provider_kind==='ai_model'))
  assert.equal(modelProviders.find(p=>p.id==='tripo').execution_route,'legacy_tools')
  assert.ok(modelProviders.find(p=>p.id==='tripo').tool_names.includes('i2p_tripo_submit'))
  assert.equal(modelProviders.find(p=>p.id==='meshy').execution_route,'not_connected')
  const software = await rt.call('i2p_capabilities', { provider_kind: 'engineering_software' })
  assert.ok(software.capabilities.flatMap(c=>c.providers).some(p=>p.id==='opencv'))
  assert.equal(software.capabilities.flatMap(c=>c.providers).find(p=>p.id==='cadquery.assembly').execution_route,'gateway')
  const data = await rt.call('i2p_capabilities', { provider_kind: 'data_service' })
  assert.ok(data.capabilities.every(c=>c.providers.every(p=>p.provider_kind==='data_service')))
  assert.equal((await rt.call('i2p_capabilities',{capability:'concept.mesh',provider_kind:'engineering_software'})).ok,false)
  const native = await rt.call('i2p_capabilities', { binding: 'existing_adapter' })
  assert.ok(native.capabilities.every(c => c.providers.every(p => p.binding === 'existing_adapter' && p.availability === 'not_probed')))
  assert.equal((await rt.call('i2p_capabilities', { capability: 'nonexistent' })).ok, false)
  const templates = await rt.call('i2p_pattern_templates')
  assert.equal(templates.templates[0].id,'teddy-bear-v7')
  await assert.rejects(rt.call('i2p_patterns'), /Unknown tool/)
  await assert.rejects(rt.call('i2p_create_project',{}), /required/)
  await assert.rejects(rt.call('i2p_create_project',{title:'test',image_path:'relative.png'}), /absolute/)
})

test('CLI archives and reads the same run across processes; no paid calls', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'i2p-portable-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const env = {...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:path.join(dir,'runs'),I2P_WORKSPACE:path.join(dir,'workspace')}
  const call = (name,args={}) => JSON.parse(execFileSync(process.execPath,[cli,'call',name,'--json',JSON.stringify(args)],{encoding:'utf8',env}))
  const photo = path.join(dir,'photo.png')
  await fs.writeFile(photo,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64'))
  const run = call('i2p_create_project',{title:'fixture',image_path:photo,run_id:'portable-test'})
  assert.equal(run.ok,true)
  const id = run.run_id
  assert.equal(path.isAbsolute(run.image.archived_path),true)
  assert.equal(call('i2p_status',{run_id:id}).stages.find(s=>s.stage==='input').status,'ok')
  const rec = {object_category:['toy'],subject_scope:{description:'test toy',bbox_normalized:[0,0,1,1],confidence:'high'},subjects:[{id:'S1',name:'toy',category:'toy',is_manmade:true,must_keep:true,components:[]}],key_structures:['outer shape'],spatial_relations:[],visible_colors_textures:[],simplifiable:[],background_to_ignore:[],unknown_or_invisible:['back']}
  assert.equal(call('i2p_save_recognition',{run_id:id,recognition:rec,observation:'synthetic test fixture'}).ok,true)
  assert.equal(call('i2p_confirm',{run_id:id,subject_ids:['S1'],mode:'STRUCTURE',user_answer:'test fixture approval'}).ok,true)
  const p = call('i2p_build_prompt',{run_id:id})
  assert.equal(p.ok,true)
  assert.equal(call('i2p_build_prompt',{run_id:id}).sha256,p.sha256)
  const reject = spawn(process.execPath,[cli,'call','i2p_tripo_submit','--json',JSON.stringify({run_id:id,approval:{confirmed:false,user_answer:''}})],{env,stdio:['ignore','pipe','pipe']})
  let out=''; reject.stdout.on('data',x=>out+=x)
  const code=await new Promise(resolve=>reject.on('close',resolve))
  assert.equal(code,1); assert.match(JSON.parse(out).error,/confirmed/)
})

test('MCP initialize, list, call and errors over stdio', async t => {
  const child = spawn(process.execPath,[cli,'mcp'],{stdio:['pipe','pipe','pipe']})
  t.after(()=>child.kill())
  const rl=createInterface({input:child.stdout})
  const iterator=rl[Symbol.asyncIterator]()
  let id=0
  async function req(method,params={}) {
    const requestId=++id
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:requestId,method,params})+'\n')
    const next=await iterator.next()
    assert.equal(next.done,false)
    const response=JSON.parse(next.value)
    assert.equal(response.id,requestId)
    return response
  }
  assert.equal((await req('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'test',version:'1'}})).result.serverInfo.name,'image2project')
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n')
  assert.equal((await req('tools/list')).result.tools.length,34)
  const caps = (await req('tools/call', { name: 'i2p_capabilities', arguments: { group: 'manufacturing' } })).result
  assert.ok(JSON.parse(caps.content[0].text).capabilities.some(c => c.id === 'manufacturing.cnc'))
  const result=(await req('tools/call',{name:'i2p_pattern_templates',arguments:{}})).result
  assert.equal(JSON.parse(result.content[0].text).templates[0].id,'teddy-bear-v7')
  assert.equal((await req('tools/call',{name:'missing'})).error.code,-32602)
  child.stdin.end()
  await new Promise(resolve=>child.on('close',resolve))
})
