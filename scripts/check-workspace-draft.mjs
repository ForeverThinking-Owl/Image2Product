import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'

const root=new URL('../dist/image2product-plugin/skills/image2product/scripts/',import.meta.url)
const {createRuntime}=await import(new URL('runtime.mjs',root))
const {listen}=await import(new URL('native/web.mjs',root))
const {readHead}=await import(new URL('native/store.mjs',root))
const examples=JSON.parse(readFileSync(new URL('tool_examples.json',root)))
const home=mkdtempSync(join(tmpdir(),'i2p-workspace-'))
const r=await createRuntime({probe:true,env:{...process.env,I2P_HOME:home,I2P_LOCAL_WEB:'0',I2P_OFFLINE:'1'}})
const {url,server}=await listen(r.paths.runs)
const send=(name,data,origin=new URL(url).origin)=>fetch(url+name,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)})
const post=async(name,data)=>{const res=await send(name,data),v=await res.json();assert.equal(res.status,200,JSON.stringify(v.error));return v}
const ok=v=>{assert.equal(v.ok,true,JSON.stringify(v.error??v).slice(0,200));return v}
const scope=v=>v.guide.resume
const run=a=>r.call('i2p_project_continue',a)
const start=async rebuild=>{
  const args={brief:'Isolated regression',source_type:'simulation',request_id:randomUUID()}
  const v=ok(await r.call('i2p_project_start',args))
  if(rebuild.fabrication?.scope==='PROFILE_PROPOSAL'){
    writeFileSync(join(v.assets,'dot.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64'))
    rebuild={...rebuild,assets:['dot.png']}
  }
  const first=ok(await run({...scope(v),request_id:'initial',rebuild}))
  const retry=ok(await r.call('i2p_project_start',args))
  assert.deepEqual(retry.guide.resume,first.guide.resume)
  assert.equal(first.source_type,'simulation')
  return first
}
const edit=async(v,body)=>{
  const project_id=v.project_id
  const draft=await post('draft',{...scope(v),...body})
  assert.equal((await post('state',{project_id})).revision,v.revision)
  const next=ok(await post('apply',{project_id,preview_sha256:draft.preview_sha256}))
  assert.equal(next.revision,v.revision+1)
  assert.deepEqual(next.changes,draft.changes)
  return next
}
try{
  if(process.argv[3]==='profiles'){
    const {profileTest}=await import('./check-profile-assembly.mjs')
    await profileTest({dir:process.argv[2],start,edit,ok,run,scope,url,post,send,r,root})
  }else if(process.argv[3]==='casework'){
    const {caseworkTest}=await import('./check-casework.mjs')
    await caseworkTest({dir:process.argv[2],start,edit,ok,run,scope,url,post,send,r,root,readHead})
  }else{
  assert.equal((await fetch(url)).status,200)
  assert.equal((await fetch(new URL(url).origin+'/projects')).status,403)
  assert.equal((await send('state',{},'https://invalid.example')).status,403)
  const seed=ok(await r.call('i2p_project_start',{brief:'Large reference',source_type:'simulation'}))
  assert.equal(ok(await run({project_id:seed.project_id,reply:'summary'})).review_state,'AWAITING_MODEL')
  const imageBytes=Buffer.alloc(6*1024**2+1)
  Buffer.from('89504e470d0a1a0a','hex').copy(imageBytes)
  writeFileSync(join(seed.assets,'size.png'),imageBytes)
  const large=ok(await run({...scope(seed),request_id:'start',rebuild:{method:'panel.analyze',inputs:examples['panel.analyze'],assets:['size.png']}}))
  const view=ok(await r.call('i2p_observe',{...scope(large),observation:{operation:'view',render:true,reference:true}}))
  assert.equal(view.reference_issue,'REFERENCE_VIEW_LIMIT')
  assert.deepEqual(view.images.map(i=>i.kind),['MODEL'])
  const v=await start({method:'panel.analyze',inputs:examples['panel.analyze'],protected:['S01']})
  assert(Object.hasOwn(await post('mesh',scope(v)),'H03'))
  ok(await post('share',{...scope(v),selection:{mesh:'H03',request:'Keep left fixed'}}))
  const selected=ok(await r.call('i2p_observe',{...scope(v),observation:{operation:'selection'}}))
  assert.equal(selected.selection.mesh,'H03')
  assert.deepEqual(selected.selection.protected,['S01'])
  ok(await post('share',{...scope(v),selection:{mesh:'S01',request:'Second independent request'}}))
  const queue=ok(await r.call('i2p_observe',{...scope(v),observation:{operation:'selection'}}))
  assert.equal(queue.selection.requests.length,2)
  const observe=observation=>r.call('i2p_observe',{...scope(v),observation})
  assert.equal(ok(await observe({operation:'view'})).delivery,'PATHS_ONLY')
  const image=ok(await observe({operation:'view',mesh:'H03',render:true}))
  assert.equal(image.images[0].kind,'ISOLATED_MESH')
  assert.equal(Buffer.from(image.image_data[0],'base64').toString('ascii',1,4),'PNG')
  const record=changes=>r.call('i2p_record',{...scope(v),...changes})
  const param={thickness_mm:18,divider_count:2}
  const save={action:'save',method:'geometry.even_openings',targets:['H03'],inputs:param,
    inputs_origin:{thickness_mm:'user_requirement',divider_count:'host_proposal'},geometry_inputs:{span_mm:{mesh:'H03',axis:'x'}}}
  const fact={action:'save',slot:'gap',method:save.method,targets:['model'],inputs:{...param,span_mm:792},
    inputs_origin:{...save.inputs_origin,span_mm:'external_measurement'},source_ref:'trial-A'}
  const measure=ok(await record(fact)).record
  assert.equal(measure.assessment.status,'MEASUREMENT')
  const verify=async()=>ok(await run({...scope(v),handoff:{action:'verify'}}))
  assert.ok(!(await verify()).blockers.some(r=>r.slot==='gap'))
  const criterion={direction:'min',target_mm:260,tolerance_mm:0}
  const check=ok(await record({...fact,slot:'clearance',criterion,dependencies:[{type:'slot',id:'gap'}]})).record
  assert.equal(check.assessment.gap_mm,8)
  assert.equal((await verify()).blockers.find(b=>b.slot==='clearance').status,'FAIL')
  ok(await record({...fact,slot:'dependent',dependencies:[{type:'slot',id:'clearance'}]}))
  ok(await record({...fact,previous_id:measure.id,source_ref:'trial-B'}))
  assert.equal((await verify()).blockers.filter(b=>b.metric==='STALE_UPSTREAM_RECORD').length,2)
  const slot=ok(await record({...save,slot:'width'})).record
  assert.equal(slot.inputs.span_mm,1164)
  ok(await record({...save,slot:'spacing',dependencies:[{type:'slot',id:'width'}]}))
  assert.equal((await record({...save,slot:'width',previous_id:slot.id,dependencies:[{type:'slot',id:'spacing'}]})).error,'DEPENDENCY_CYCLE')
  assert.equal((await record({...save,slot:'next',dependencies:[{type:'part',id:'missing'}]})).error,'DANGLING_REFERENCE')
  ok(await record({...save,slot:'width',previous_id:slot.id,inputs:{...param,divider_count:3}}))
  assert.equal(ok(await record({action:'get',slot:'spacing'})).record.stale,true)
  const [one,two]=queue.selection.requests
  const w=await edit(v,{rebuild:{changes:{width_mm:1300},request_updates:[{id:one.id,state:'completed',reason:'Updated width'}]}})
  const pending=ok(await run({project_id:w.project_id,reply:'summary'}))
  assert.equal(pending.request_status[one.id].state,'completed')
  assert.deepEqual(pending.pending.map(p=>[p.id,p.reselect]),[[two.id,true]])
  const last=ok(await post('share',{...scope(w),selection:{mesh:'S01',request:'Updated finish'}}))
  assert.equal((await run({...scope(w),request_id:'bad-id',rebuild:{changes:{},request_updates:[{id:one.id,state:'withdrawn',reason:'Old'}]}})).error,'INVALID_REQUEST_UPDATE')
  assert.equal((await send('share',{...scope(v),selection:{mesh:'H03',request:'stale'}})).status,409)
  assert.equal((await send('draft',{...scope(w),rebuild:{changes:{height_mm:1500}}})).status,409)
  assert.equal((await run({...scope(w),handoff:{action:'verify'}})).status,'BLOCKED')
  const z=await edit(w,{restore_revision:1})
  const requestHistory=ok(await run({project_id:z.project_id,reply:'summary'}))
  const done=requestHistory.request_status[one.id]
  assert.deepEqual([done.state,done.revision,done.effect.state,done.effect.revision],['completed',2,'REVERTED',3])
  assert.deepEqual(requestHistory.pending.map(p=>p.id).sort(),[two.id,last.id].sort())
  const replaced=ok(await run({...scope(z),request_id:'replace',rebuild:{changes:{},request_updates:[
    {id:two.id,state:'superseded',replacement:last.id,reason:'New finish'}]}}))
  const closed=ok(await run({...scope(replaced),request_id:'close',rebuild:{changes:{},request_updates:[
    {id:last.id,state:'withdrawn',reason:'Cancelled'}]}}))
  assert.equal(ok(await run({...scope(closed),reply:'summary'})).pending_requests,0)
  const closedRequests=ok(await run({project_id:z.project_id,reply:'summary'}))
  assert.equal(closedRequests.request_status[one.id].effect.state,'REVERTED')
  assert.equal(closedRequests.request_status[two.id].state,'superseded')
  assert.equal(closedRequests.request_status[last.id].state,'withdrawn')
  await checkPaging(await start({method:'panel.analyze',inputs:examples['panel.analyze']}))
  const stats=[v,w,z].map(p=>[p.operations,p.calculations,p.engineering_status])
  assert.deepEqual(stats,[[134,127,'INCOMPLETE'],[146,134,'INCOMPLETE'],[134,127,'INCOMPLETE']])
  assert.deepEqual(v.inputs,z.inputs)
  console.log(JSON.stringify({test:'R04',stats}))
  const first=await start({method:'profile.design',inputs:examples['profile.design']})
  const change=(id,Tab)=>({...scope(first),request_id:id,rebuild:{changes:{connections:{Tab}}}})
  for(const bad of [{side_gap_mm:0},{anchor_mm:[999,72]}])assert.equal((await run(change(randomUUID(),bad))).ok,false)
  const a=change('move',{anchor_mm:[55,72],size_mm:[30,10]})
  const competing=await Promise.all([run(a),run({...a,request_id:'rival'})])
  assert.equal(competing.filter(v=>v.ok).length,1)
  const next=competing.find(v=>v.ok)
  assert.equal(next.revision,2)
  for(const k of ['Base','Cap'])assert(next.changes.parts.includes(k))
  const winner={...a,request_id:competing[0].ok?'move':'rival'}
  assert.equal(ok(await run(winner)).replayed_revision,2)
  assert.equal((await run({...winner,rebuild:{changes:{connections:{Tab:{size_mm:[31,11]}}}}})).ok,false)
  console.log(JSON.stringify({test:'R07',changed:next.changes.parts,concurrentWriters:2,commits:1}))
  const joint=structuredClone(examples['profile.design'])
  joint.connections.Peg.engagement_mm=[10,14]
  joint.connections.Peg.preinstall={part:'Base',exposed_mm:14,limit:{max_exposure_mm:'14.3',min_depth_mm:'14.2',allowed_mm:'0.1'}}
  const nominal=await start({method:'profile.design',inputs:joint})
  assert.equal(nominal.interfaces.find(i=>i.id==='Peg').axial.status,'PASS')
  const conflict=await edit(nominal,{rebuild:{changes:{connections:{Peg:{preinstall:{limit:{max_exposure_mm:'14.5'}}}}}}})
  assert.deepEqual(nominal.observed,conflict.observed)
  assert.equal(conflict.engineering_status,'FAIL')
  const failed=conflict.blockers.find(b=>b.target==='Peg')
  assert.equal(failed.excess_mm,'0.2')
  assert.equal((await run({...scope(conflict),handoff:{action:'verify'}})).status,'BLOCKED')
  assert.deepEqual(conflict.changes.connections,['Peg'])
  console.log(JSON.stringify({test:'R05',failed}))
  const stored=[]
  for(const {method} of (await r.call('i2p_discover',{})).methods){
    const {example:inputs}=await r.call('i2p_discover',{method})
    const slot=method,inputs_origin=Object.fromEntries(Object.keys(inputs).map(k=>[k,'host_proposal']))
    const evidence=ok(await r.call('i2p_record',{...scope(next),action:'save',method,inputs,inputs_origin,targets:['model'],slot}))
    const {record}=ok(await r.call('i2p_record',{...scope(next),action:'get',slot}))
    assert.equal(record.id,evidence.record.id)
    assert.equal(record.receipt.algorithm,method)
    assert.equal(record.revision_sha256,next.revision_sha256)
    stored.push(method)
  }
  assert.equal(stored.length,36)
  console.log(JSON.stringify({revisionBoundExamples:stored}))
  const host=ok(await r.call('i2p_project_start',{brief:'Static import',request_id:randomUUID()}))
  const source=join(host.design,'design.mjs')
  writeFileSync(source,"throw Error('Never execute opaque source')")
  writeFileSync(join(host.outputs,'test.glb'),readFileSync(first.model))
  const capture=(v,id,model,unit)=>run({...scope(v),request_id:id,design_result:{source:'design.mjs',model,unit}})
  const glb=ok(await capture(host,'glb','test.glb','m'))
  assert.equal(glb.parts.length,3)
  writeFileSync(join(host.outputs,'view.obj'),'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
  const obj=ok(await capture(glb,'obj','view.obj','cm'))
  assert.deepEqual(obj.observed.dimensions_mm,[10,10,0])
  const stl=Buffer.alloc(134)
  stl.writeUInt32LE(1,80)
  stl.writeFloatLE(35,108)
  stl.writeFloatLE(20,124)
  writeFileSync(join(host.outputs,'test.stl'),stl)
  const third=ok(await capture(obj,'stl','test.stl','mm'))
  assert.deepEqual(third.observed.dimensions_mm,[35,20,0])
  writeFileSync(source,'changed')
  assert.equal((await capture(third,'bad','../view.obj','mm')).ok,false)
  const restored=ok(await run({...scope(third),request_id:'recover',restore_revision:1}))
  assert.deepEqual(restored.observed,glb.observed)
  assert.equal((await run({...scope(restored),handoff:{action:'verify'}})).status,'BLOCKED')
  ok(await run({...scope(restored),reply:'audit'}))
  console.log('Static GLB, STL, OBJ, opaque source restoration, traversal and delivery guard passed')
  const dir=process.argv[2]
  const reviews=[]
  for(const v of [closed,next]){
    const preview=await post('review',scope(v))
    assert.equal(preview.index.length,7)
    assert.equal(preview.status,'INTERNAL_REVIEW_ONLY')
    reviews.push(preview.sha256)
    writeFileSync(join(dir,v.method+'.png'),Buffer.from(preview.pages[1],'base64'))
  }
  console.log(JSON.stringify({reviews}))
  const {input:{part,plan}}=JSON.parse(readFileSync(join(dir,'COUPON-R3.json')))
  plan.scope='STANDALONE_FLAT_PLATE'
  part.material=plan.material
  part.process=plan.process='drilling'
  const plates={},connections={}
  for(const [i,id] of ['Base','Cap'].entries())plates[id]={id,material:part.material,process:part.process,profile:{type:'box'},
    axes:[[1,0,0],[0,1,0],[0,0,1]],origin_mm:[0,0,i*18],size_mm:[200,100,18],thicknessTolerance:.2}
  for(const [i,id] of ['J1','J2'].entries())connections[id]={id,method:'dowel',parts:['Base','Cap'],faces:['z_max','z_min'],
    diameter_mm:6,material:'Test pin',anchor_mm:[32+i*120,35],bottom_gap_mm:.4,side_gap_mm:.25,tolerance_mm:.05,
    engagement_mm:[10,14],preinstall:{part:'Base',exposed_mm:14,limit:{min_depth_mm:'14.2',max_exposure_mm:'14.3',allowed_mm:'0.1'}}}
  const pair=await start({method:'profile.design',inputs:{parts:plates,connections}})
  const pairPlan={...plan,scope:'FIXED_DOWEL_PAIR',bonding:'仅作图面试验，不使用胶黏剂，禁止施工。',fixture:'仅核对同号孔及板件基准。',nonStructuralBasis:'无承载要求的合成装配试样，禁止加工。',
    steps:['核对两板尺寸及同号孔位置。','按第 6 页检查预装外露量，沿负 Z 核对合拢方向。','按第 8 至 10 页确认检验项。']}
  const issue={...scope(pair),request_id:'paired',handoff:{action:'prepare',plan:pairPlan}}
  const doc=await run(issue)
  if(!doc.ok)await (await import(new URL('native/handoff.mjs',root))).handoff(r.paths.runs,issue)
  ok(doc)
  const path=[pair.project_id,pair.revision,pair.revision_sha256,doc.ticket,doc.sha256].join('/')
  assert.equal((await fetch(url+'download/'+path)).status,409)
  const views=await (await fetch(url+'preview/'+path)).json()
  assert.equal(views.pages.length,10)
  writeFileSync(join(dir,'Pair-B.png'),Buffer.from(views.pages[4],'base64'))
  ok(await post('confirm',{...scope(pair),request_id:'pair-confirm',handoff:{action:'confirm',approved:true,ticket:doc.ticket,sha256:doc.sha256}}))
  const bytes=Buffer.from(await (await fetch(url+'download/'+path)).arrayBuffer())
  assert.equal(createHash('sha256').update(bytes).digest('hex'),doc.sha256)
  writeFileSync(join(dir,'PAIR.pdf'),bytes)
  const badFit=await edit(pair,{rebuild:{changes:{connections:{J1:{preinstall:{limit:{max_exposure_mm:'14.5'}}}}}}})
  assert.equal((await fetch(url+'download/'+path)).status,409)
  assert.equal((await run({...scope(badFit),handoff:{action:'verify'}})).status,'BLOCKED')
  console.log(JSON.stringify({test:'Pair',pages:doc.pages,sha256:doc.sha256,changedToleranceRevokesDownload:true}))
  let plate=await start({method:'profile.design',inputs:{parts:{[part.id]:part}}})
  let old
  for(const k of [1,2,3]){
    if(k!==1)plate=await edit(plate,k===2?{rebuild:{changes:{parts:{[part.id]:{size_mm:[600,300,18],holes:[part.holes[0],{...part.holes[1],x:520}]}}}}}:{restore_revision:1})
    if(old)assert.equal((await fetch(old)).status,409)
    const args={...scope(plate),request_id:'prepare'+k,handoff:{action:'prepare',plan}}
    const outcome=await r.call('i2p_artifact',{...scope(plate),method:'drawing.pdf',inputs:plan,request_id:args.request_id})
    if(!outcome.ok)await (await import(new URL('native/handoff.mjs',root))).handoff(r.paths.runs,args)
    const prepared=ok(outcome)
    const {ticket,sha256}=prepared
    assert.equal(prepared.pages,7)
    const path=[plate.project_id,k,plate.revision_sha256,ticket,sha256].join('/')
    const download=url+'download/'+path
    assert.equal((await fetch(download)).status,409)
    const confirm={...scope(plate),request_id:'review'+k,handoff:{action:'confirm',approved:true,ticket,sha256}}
    assert.equal((await send('confirm',confirm)).status,409)
    const preview=await fetch(url+'preview/'+path)
    assert.equal(preview.headers.get('content-type'),'application/json')
    const images=(await preview.json()).pages
    assert.equal(images.length,7)
    assert(images.every(s=>s.startsWith('iVBOR')))
    writeFileSync(join(dir,'R'+k+'-detail.png'),Buffer.from(images[3],'base64'))
    assert.equal((await run(confirm)).ok,false)
    assert.equal((await fetch(download)).status,409)
    ok(await post('confirm',confirm))
    const res=await fetch(download)
    assert.equal(res.headers.get('content-type'),'application/pdf')
    const bytes=Buffer.from(await res.arrayBuffer())
    assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256)
    assert.deepEqual(Buffer.from(await (await fetch(download)).arrayBuffer()),bytes)
    writeFileSync(join(dir,'WORKSPACE-R'+k+'.pdf'),bytes)
    console.log(JSON.stringify({test:'PDF',revision:k,sha256,pages:prepared.pages,dimensions:plate.changes.dimensions_mm}))
    if(k===3){
      const {base}=await readHead(r.paths.runs,plate.project_id)
      bytes[50]^=1
      writeFileSync(join(base,'drawings',ticket+'.pdf'),bytes)
      assert.equal((await fetch(download)).status,409)
    }
    old=download
  }
  }
}finally{
  server.close()
  server.closeAllConnections()
  rmSync(home,{recursive:true,force:true})
}

// Exercise the actual connection-local MCP cache, not just direct runtime calls.
async function checkPaging(v){
  const {PassThrough}=await import('node:stream')
  const {once}=await import('node:events')
  const {serve}=await import(new URL('mcp.mjs',root))
  const input=new PassThrough(),output=new PassThrough()
  const loop=serve(r,input,output)
  let id=0
  async function rpc(method,params){
    const response=once(output,'data')
    input.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n')
    return JSON.parse((await response)[0]).result
  }
  const read=async args=>JSON.parse((await rpc('tools/call',{name:'i2p_project_continue',arguments:args})).content[0].text)
  try{
    await rpc('initialize',{protocolVersion:'2025-06-18'})
    for(let j=0;j<4;j++){
      const notes=Array.from({length:16},(_,i)=>({id:'text'+j+'-'+i,kind:'decision',target:'model',text:'x'.repeat(105)+'\u2605'.repeat(115)}))
      v=ok(await run({...scope(v),request_id:'page'+j,rebuild:{changes:{},notes}}))
    }
    for(const action of ['share','record']){
      const first=ok(await read({...scope(v),reply:'summary'})).result_pages.read
      assert.equal(ok(await read(first)).page,1)
      if(action==='share')await post('share',{...scope(v),selection:{mesh:'S01',request:'Inspect'}})
      else{
        const inputs=examples['mechanics.beam']
        ok(await r.call('i2p_record',{...scope(v),action:'save',method:'mechanics.beam',slot:'review',inputs,targets:['model'],
          inputs_origin:Object.fromEntries(Object.keys(inputs).map(key=>[key,'assumption']))}))
      }
      assert.equal((await read({...first,reply:first.reply.replace(/ 1$/,' 2')})).error,'STALE_RESULT_PAGE')
      assert.equal(ok(await read({...scope(v),reply:'chunk 1'})).index,1)
    }
    console.log('Same-revision request and evidence invalidate MCP pages')
  }finally{input.end();await loop}
}
