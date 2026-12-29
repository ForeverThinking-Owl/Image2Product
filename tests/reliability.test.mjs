import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inflateSync} from 'node:zlib'
import {createSession} from '../src/agent/session.mjs'
import {extractPartFeatures} from '../src/design/local-edit.mjs'
import {faceSpan,judgment} from '../src/design/revision.mjs'
import {commitKey} from '../src/design/runtime.mjs'
import {clean,markStale} from '../src/design/journal.mjs'
import {compileDesign} from '../src/design/compile.mjs'
import {artifacts} from '../src/engineering/cad.mjs'
import {renderMeshProjectionPng} from '../src/delivery/render.mjs'

import {checkMapping,reviewState,reviewTarget} from '../src/design/visual-review.mjs'
import {stableHash} from '../src/design/intent.mjs'
import {pbr} from '../src/engineering/cad.mjs'

test('seeded declaration equivalence preserves local shape, scope and image evidence',()=>{
  let seed=0x1287
  const random=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>8)%n)
  for(let i=0;i<32;i++){
    const size=[24+random(64),18+random(50),4+random(13)]
    const origin=[random(100),random(90),random(10)]
    const row={...box('One',size,origin),orientation:random(2)?'Y_POS':'Z'}
    if(random(2))row.holes=[{x:9,y:9,diameter:3,depth:2}]
    const intent={media_attachments:[{sha256:'a'},{sha256:'b'}],observations:[{id:'mark',image_sha256:'a'}]}
    const input={parts_spec:[row,box('Two',[8,9,10],[300,0,0])],display_name:'Example.png',
      feature_mapping:[{part_id:'One',observation_id:'mark',image_sha256:'a'}]}
    const id='X'+random(10000)
    const a=compileDesign(input),b=compileDesign({...input,display_name:'图像-'+i+'.jpg',
      parts_spec:[input.parts_spec[1],{...row,id}],feature_mapping:[{...input.feature_mapping[0],part_id:id}]})
    assert.deepEqual({...b.inputs.parts[id],id:'One'},a.inputs.parts.One,'seed '+seed)
    assert.deepEqual(b.inputs.parts.Two,a.inputs.parts.Two)
    assert.deepEqual(b.envelope_mm,a.envelope_mm)
    assert.deepEqual(b.feature_mapping[0].part_ids,[id])
    checkMapping(b,intent)
    assert.throws(()=>checkMapping({...b,feature_mapping:[{...b.feature_mapping[0],image_sha256:'b'}]},intent),/SOURCE_MISMATCH/)
    const c={candidate_id:id,parameters:b.parameters,draft_seq:1}
    const basis=stableHash(reviewTarget('project',c,intent))
    c.visual_review={basis,status:'HOST_REVIEWED'}
    assert.equal(reviewState('project',c,intent).status,'HOST_REVIEWED')
    assert.equal(reviewState('project',{...c,draft_seq:2},intent).status,'STALE')
    assert.equal(reviewState('project',{...c,candidate_id:'Other'},intent).status,'STALE')
  }
  const p=pbr({color_hex:'#0080FF',roughness:.37,metalness:.41}).pbrMetallicRoughness
  const [r,g,b,a]=p.baseColorFactor
  assert.deepEqual([r,b,a],[0,1,1])
  assert.ok(Math.abs(g-.21586050011389923)<Number.EPSILON)
})

const box=(id,size_mm,origin_mm=[0,0,0])=>({id,shape:'box',origin_mm,size_mm})
const rev=(id,d,z,offset=0)=>({id,shape:'revolve',origin_mm:[offset,offset,z],size_mm:[d,d,12],
 profile:{section_mm:[[0,0],[d/2,0],[d/2,12],[0,12],[0,0]]}})
test('G01 directional stock gap from STEP',async()=>{
 const plate={...box('L',[100,100,5]),machining:[{kind:'tenon',center_mm:[50,50],size_mm:[20,20],face:'z_max',depth_mm:3}]}
 const read=[]
 for(const [x,z] of [[0,15],[45,15],[0,13],[35,15],[115,15],[100,15]]){
  const g=compileDesign({parts_spec:[plate,box('U',[10,10,4],[x,x,z])]})
  const {parts,result:{measurements}}=await artifacts('profile.design',g.inputs)
  let gap
  try{gap=faceSpan({parts,measurements},{axis:'z',from:{mesh:'L',face:'max'},to:{mesh:'U',face:'min'}},['L','U'])}catch(e){gap=e.message}
  read.push(gap)
  console.log('G01',x,z,gap,typeof gap==='number'?judgment({algorithm:'geometry.even_openings',result:{value_mm:gap}},{direction:'max',target_mm:8,tolerance_mm:0}):'unknown')
 }
 assert.deepEqual(read,[10,7,8,'NON_UNIFORM_FACE_SPAN','FACES_DO_NOT_OVERLAP','FACES_DO_NOT_OVERLAP'])
})
test('S02 top projection in decoded PNG',()=>{
 const png=renderMeshProjectionPng({a:[-1,9,0,1,9,0,0,11,0],b:[-1,-11,0,1,-11,0,0,-9,0]},
 {a:{color_hex:'#ff0000'},b:{color_hex:'#0000ff'}},'top',240)
 const k=png.indexOf('IDAT'),data=inflateSync(png.subarray(k+4,k+4+png.readUInt32BE(k-4)))
 const rows=[[],[]]
 for(let i=0;i<240;i++)for(let j=0;j<240;j++){
  const p=i*961+j*4+1
  if(Math.abs(data[p]-data[p+2])>50)rows[+(data[p]<data[p+2])].push(i)
 }
 const [red,blue]=rows.map(r=>r.reduce((x,y)=>x+y,0)/r.length)
 console.log({red,blue});assert.ok(red<blue)
})
test('E03 closed normalized paths and scale',async()=>{
 const counts=[49,52,64,67].map(n=>{
  const path=Array.from({length:n},(_,i)=>[.5+.5*Math.cos(i*2*Math.PI/(n-1)),.5+.5*Math.sin(i*2*Math.PI/(n-1))])
  path[n-1]=path[0]
  return clean({rebuild:{inputs:{parts:{P:{profile:{path}}}}}})
 })
 console.log(counts)
 for(const scale of [1,.5,1/3]){
  const g=compileDesign({parts_spec:[rev('R',10,0)],width_scale:scale,depth_scale:scale,height_scale:scale})
  const {result}=await artifacts('profile.design',g.inputs)
  console.log(scale,result.measurements.R.bounds_mm)
  assert.ok(Math.abs(result.measurements.R.bounds_mm[3]-10*scale)<1e-5)
 }
 assert.deepEqual(counts,[true,true,true,false])
})
async function fixture(t,parameters,candidate_id='pair'){
 const root=await mkdtemp(join(tmpdir(),'i2p-reliability-'))
 let s=await createSession({env:{I2P_HOME:root}})
 const reopen=async()=>{await s.close();s=await createSession({env:{I2P_HOME:root}})}
 t.after(async()=>{await s.close();await rm(root,{recursive:true,force:true})})
 const {project_id}=await s.call('start_product',{brief:'Verification'})
 const state=async(detail_level='summary')=>(await s.call('get_product_state',{project_id,detail_level})).state
 async function call(name,args={}){
  const snapshot=name==='create_candidate'?null:await state()
  const c=snapshot?.active_candidate
  const props=s.list().find(x=>x.name===name).inputSchema.properties
  return s.call(name,{project_id,...(props.candidate_id?{candidate_id}:{}),request_id:randomUUID(),...(c&&props.expected_draft_digest?
   {expected_draft_seq:c.draft_seq,expected_draft_digest:c.draft_digest}:{}),
   ...(args.local_op?.op==='selective_undo'?{expected_revision:snapshot.current_revision.revision,expected_revision_sha256:snapshot.current_revision.revision_sha256??''}:{}),...args})
 }
 await call('create_candidate',{parameters,label:'Fixture'})
 return {call,state,reopen,workspace:()=>s.call('open_living_workspace',{project_id}),project_id}
}
test('E01 field-level undo after reopen',async t=>{
 const {call,state,reopen}=await fixture(t,{parts_spec:[{...box('P',[20,20,8]),cmf:{color_hex:'#0000ff',roughness:.2}}]})
 const update=args=>call('update_parameter',args)
 await update({local_op:{op:'set_appearance',op_id:'paint',target:{part_id:'P'},color_hex:'#ff0000'}})
 await update({changes:{part_patches:{P:{cmf:{roughness:.8}}}}})
 await reopen()
 await update({local_op:{op:'selective_undo',op_id:'reverse',target_op_id:'paint'}})
 const p=(await state('full')).cmf_by_part.P
 assert.equal(p.color_hex,'#0000FF');assert.equal(p.roughness,.8)
})
test('G02 offset axes cannot pass a coaxial requirement',async t=>{
 const {call,state}=await fixture(t,{parts_spec:[rev('Base',116,0),rev('Cap',34,12)],interfaces:[{kind:'coaxial',parts:['Base','Cap'],tolerance_mm:.01}]})
 const {geometry:g}=await call('construct_geometry')
 const summary=(await state()).active_candidate
 console.log(g.assembly, Object.keys(summary))
 assert.equal(g.assembly.status,'FAIL')
 assert.ok(Math.abs(g.assembly.relations[0].offset_mm-Math.hypot(41,41))<1e-7)
 assert.equal(summary.geometry_check.assembly.status,'FAIL')
 const reread=await call('run_geometry_check')
 assert.equal(reread.solid_status,'PASS')
 assert.equal(reread.assembly.status,'FAIL')
 assert.equal(reread.ok,false)
})
test('V01 top elevation alone does not prove support',async t=>{
 const cap=box('Cap',[40,40,4],[0,0,10])
 for(const [x,status] of [[8,'PASS'],[42,'FAIL']]){
  const {call}=await fixture(t,{parts_spec:[cap,box('Post',[10,10,10],[x,8,0])],interfaces:[{kind:'contact',parts:['Cap','Post']}]})
  const {geometry}=await call('construct_geometry')
  const relation=geometry.assembly.relations[0]
  console.log('V01',x,relation)
  assert.equal(relation.status,status)
  assert.ok(Math.abs(relation.contact_mm2-(x===8?100:0))<1e-6)
 }
})
test('E03 bounded preview request',async t=>{
 const {call}=await fixture(t,{parts_spec:[box('P',[10,20,5])]},'K'.repeat(64))
 await call('construct_geometry')
 const p=await call('propose_revision',{request_id:'ws-'+randomUUID()})
 assert.ok(p.preview_sha256)
})

test('E02 dependency closure and bounded retry keys',()=>{
 const records=['A','B','C'].map((id,i)=>({id,dependencies:i?[{type:'slot',digest:i===1?'A':'B'}]:[]}))
 assert.deepEqual(markStale(structuredClone(records)).map(x=>x.stale),[false,false,false])
 records[0].id='replacement'
 assert.deepEqual(markStale(records).map(x=>x.stale),[false,true,true])
 const keys=new Set()
 for(const n of [2,40,41,42,64])for(const revision of [9,10,99,100]){
   const args=['N'.repeat(n),revision,'ws-'+randomUUID()]
   const key=commitKey(...args)
   assert.ok(key.length<=91&&!keys.has(key));keys.add(key)
   assert.equal(key,commitKey(...args))
 }
})
test('E02 unchanged rebuild retains the proposal and all state paths agree',async t=>{
 const {call,state}=await fixture(t,{parts_spec:[box('P',[10,20,3])]})
 await call('construct_geometry')
 const preview=await call('propose_revision')
 await call('construct_geometry')
 const [a,b,c]=await Promise.all([state(),state('full'),state('local_compact')])
 assert.equal(a.active_candidate.pending_preview_sha256,preview.preview_sha256)
 assert.equal(a.state_digest,b.state_digest);assert.equal(c.state_digest,b.state_digest)
 assert.deepEqual(c.verification_status,b.verification_status)
 assert.deepEqual(a.dfm_summary,c.dfm_summary)
 const paint={request_id:'test-color',local_op:{op:'set_appearance',op_id:'one',target:{part_id:'P'},color_hex:'#893456'}}
 await call('update_parameter',paint)
 const cur=await state()
 assert.equal(cur.active_candidate.pending_preview_sha256,null)
 const change=color_hex=>call('update_parameter',{changes:{part_patches:{P:{cmf:{color_hex}}}}})
 await change('#aaccee');await change('#893456')
 const refused=await call('update_parameter',{local_op:{op:'selective_undo',target_op_id:'one'}})
 assert.equal(refused.error,'UNDO_APPEARANCE_CONFLICT')
 assert.equal((await state('full')).cmf_by_part.P.color_hex,'#893456')
})

test('W01 concurrent reopen after idle expiry',async t=>{
 const {createProductAgentRuntime}=await import('../src/design/runtime.mjs')
 const {startLivingWorkspaceServer}=await import('../src/workspace/living-workspace.mjs')
 const rt=createProductAgentRuntime({openWorkspace:args=>startLivingWorkspaceServer({...args,timeout:350})})
 t.after(()=>rt.close())
 const open=async()=>new URL('health',(await rt.callTool('open_living_workspace',{})).workspace_url).href
 const first=await open()
 assert.equal((await fetch(first)).status,200)
 await new Promise(r=>setTimeout(r,600))
 const [second,third]=await Promise.all([open(),open()])
 assert.ok(second!==first&&second===third)
 assert.equal((await fetch(second)).status,200)
 assert.notEqual(await fetch(first).then(r=>r.status,()=>0),200)
})

test('W03 MCP cancellation targets only a queued request',async t=>{
  const {PassThrough}=await import('node:stream')
  const {serveAiNativeMcp}=await import('../src/agent/mcp.mjs')
  const home=await mkdtemp(join(tmpdir(),'mcp-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const input=new PassThrough(),output=new PassThrough(),messages=[]
  output.on('data',chunk=>messages.push(JSON.parse(chunk)))
  const done=serveAiNativeMcp({input,output,env:{I2P_HOME:home,I2P_RUNS_ROOT:join(home,'data'),I2P_OFFLINE:'1'}})
  const send=msg=>input.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')
  send({method:'initialize',id:0,params:{protocolVersion:'2025-06-18'}})
  const start=id=>send({id,method:'tools/call',params:{name:'start_product',arguments:{brief:'Test'+id}}})
  start(1);start(2)
  send({method:'notifications/cancelled',params:{requestId:2,reason:'stop'}})
  start(3);input.end()
  await done
  assert.equal(messages[0].result.protocolVersion,'2025-06-18')
  assert.deepEqual(messages.slice(1).map(m=>m.result.isError),[false,true,false])
  assert.match(JSON.stringify(messages[2]),/CANCELLED/)
})

test('W02 compact pick index retains IDs and clearances',()=>{
 const holes=Array.from({length:129},(_,i)=>({id:'F'+(i+1),x:10+(i%16)*10,y:10+Math.floor(i/16)*10,diameter:4}))
 const part=n=>({...box('Q',[170,90,8]),holes:holes.slice(0,n)})
 for(const n of [1,16,128]){
  const p=part(n),compiled=compileDesign({parts_spec:[p]}).inputs.parts.Q
  const bytes=x=>Buffer.byteLength(JSON.stringify(x))
  const build=compact=>{
   const t=performance.now()
   const index=extractPartFeatures(p,compiled,compact)
   console.log('index',n,compact,(performance.now()-t).toFixed(2),'ms',bytes(index),'bytes')
   return index
  }
  const a=build(false),b=build(true)
  const values=x=>x.map(f=>[f.feature_id,f.min_sibling_web_mm,f.local_xy_mm,f.face])
  assert.deepEqual(values(a),values(b))
  assert.equal(b.length,n)
  if(n===128)assert.ok(bytes(b)<.1*bytes(a))
 }
 assert.throws(()=>compileDesign({parts_spec:[part(129)]}),/HOLE_LIMIT/)
})

test('Sparse batch, catalog, product-independent declaration and GLB input', async t=>{
  const {listAllMaterials,visualFields}=await import('../src/engineering/materials.mjs')
  const {pbr,glb}=await import('../src/engineering/cad.mjs')
  const patterns=['walnut_wood','brushed_metal','acoustic_weave']
  const colors=Object.fromEntries(patterns.map((surface_pattern,i)=>['n'+i,visualFields({color_hex:'#123456',surface_pattern,
    grain_angle_deg:30*i,clearcoat:.25,clearcoat_roughness:.35})]))
  const bytes=glb(Object.fromEntries(Object.keys(colors).map(key=>[key,[0,0,0,1,0,0,0,1,0]])),colors)
  const model=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString())
  assert.ok(model.extensionsUsed.includes('KHR_materials_clearcoat'))
  for(const node of model.nodes){
    const material=model.materials[model.meshes[node.mesh].primitives[0].material]
    assert.equal(material.extras.procedural_texture,'NOT_BAKED')
    assert.equal(material.extras.grain_angle_deg,colors[node.name].grain_angle_deg)
    assert.equal(material.extras.surface_pattern,colors[node.name].surface_pattern)
    assert.deepEqual(material.extensions.KHR_materials_clearcoat,{clearcoatFactor:.25,clearcoatRoughnessFactor:.35})
  }
  const all=listAllMaterials()
  assert.equal(new Set(all.map(m=>m.id)).size,all.length)
  console.log({materials:all.length,unique_colors:new Set(all.map(m=>m.color_hex.toUpperCase())).size})
  for(const m of all)if(m.surface_pattern)assert.doesNotThrow(()=>visualFields({surface_pattern:m.surface_pattern}))
  for(const bad of [{color_hex:'#123'},{roughness:NaN},{metalness:-.1},{clearcoat:Infinity},{density_kg_m3:1},{source:'forged'},{material_id:'ABS'}])
    assert.throws(()=>visualFields(bad))
  for(const v of [0,10,11,128,255]){
    const rgb=v.toString(16).padStart(2,'0').repeat(3)
    const p=pbr({color_hex:'#'+rgb,roughness:0,metalness:0}).pbrMetallicRoughness
    assert.equal(p.roughnessFactor,0);assert.equal(p.metallicFactor,0)
    assert.ok(Math.abs(p.baseColorFactor[0]-({0:0,10:.00303527,11:.00334654,128:.21586050,255:1})[v])<1e-7)
  }
  const parameters={material_id:'ABS',parts_spec:[box('A',[25,30,15]),box('B',[25,30,15],[35,0,0])]}
  const base=compileDesign(parameters)
  for(const display_name of ['TEST','test','匿名产品']){
    const g=compileDesign({...parameters,display_name})
    assert.deepEqual(g.inputs,base.inputs);assert.deepEqual(g.cmf_by_part,base.cmf_by_part)
  }
  const {state,call,reopen}=await fixture(t,parameters)
  const op=(operation)=>call('update_parameter',{local_op:operation})
  const batch={op:'set_appearance',target:{part_ids:['A','B']},cmf:{color_hex:'#ffee44',clearcoat:0}}
  const d=(await state()).active_candidate
  assert.equal((await op({...batch,target:{part_ids:['A','absent']}})).ok,false)
  assert.equal((await state()).active_candidate.draft_digest,d.draft_digest)
  const result=await op({...batch,op_id:'both'})
  assert.equal(result.draft_seq,d.draft_seq+1)
  assert((await op(batch)).unchanged)
  await op({op:'set_appearance',target:{part_id:'B'},roughness:.8})
  await reopen()
  assert((await op({op:'selective_undo',target_op_id:'both'})).ok)
  const cmf=(await state('full')).cmf_by_part
  assert.equal(cmf.B.roughness,.8)
  for(const id of ['A','B'])assert.equal(cmf[id].color_hex,base.cmf_by_part[id].color_hex)
  await op({op:'set_appearance',target:{part_id:'A'},color_hex:'#00aaff'})
  await call('assign_material',{material_id:'PP'})
  const updated=(await state('full')).cmf_by_part
  assert.equal(updated.A.material_id,'PP');assert.equal(updated.A.color_hex,'#00AAFF')
  const stock=all.find(m=>m.thickness_mm===18)
  assert(stock)
  await assert.rejects(call('assign_material',{part_id:'A',material_id:stock.id}),/MATERIAL_THICKNESS_MISMATCH/)
  assert.equal((await state('full')).cmf_by_part.A.material_id,'PP')
})

test('Agent CMF suggestions are bound to the draft and never mutate it',async t=>{
  const {state,call}=await fixture(t,{parts_spec:[box('P',[10,15,20])]})
  const before=await state('full')
  const options={basis:before.cmf_basis,options:[{part_ids:['P'],reason:'low gloss',source:'proposal',preserve:'geometry',assumptions:'visual only',verify:'sample',cmf:{roughness:.82}}]}
  await call('ingest_multimodal_intent',{cmf_options:options})
  const same=await state('full')
  assert.equal(same.cmf_options.options.length,1)
  assert.equal(same.active_candidate.draft_digest,before.active_candidate.draft_digest)
  await call('update_parameter',{local_op:{op:'set_appearance',target:{part_id:'P'},color_hex:'#885511'}})
  assert((await state('full')).cmf_options.stale)
  await assert.rejects(call('ingest_multimodal_intent',{cmf_options:options}),/STALE_CMF_OPTIONS/)
})
