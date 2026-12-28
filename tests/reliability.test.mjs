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
  const c=name==='create_candidate'?null:(await state()).active_candidate
  const props=s.list().find(x=>x.name===name).inputSchema.properties
  return s.call(name,{project_id,candidate_id,request_id:randomUUID(),...(c&&props.expected_draft_digest?
   {expected_draft_seq:c.draft_seq,expected_draft_digest:c.draft_digest}:{}),...args})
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
 console.log(p);assert.equal(p.color_hex,'#0000ff');assert.equal(p.roughness,.8)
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
