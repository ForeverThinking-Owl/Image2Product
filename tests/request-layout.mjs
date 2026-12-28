import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'
import {solveAxis} from '../src/design/axis-constraints.mjs'

async function fixture(t,axis='x',shared=false,extra=[]){
  const base=await mkdtemp(join(tmpdir(),'axis-layout-'))
  const env={...process.env,I2P_HOME:base,I2P_RUNS_ROOT:join(base,'store'),I2P_OFFLINE:'1'}
  let s=await createSession({env})
  t.after(async()=>{await s.close();await rm(base,{recursive:true,force:true,maxRetries:4})})
  const call=(...args)=>s.call(...args)
  const reopen=async()=>{await s.close();s=await createSession({env})}
  const {project_id}=await call('start_product',{brief:'One-axis study'})
  const candidate_id='draft',target={project_id,candidate_id}
  const coord=(u,v)=>axis==='x'?[u,v,0]:[v,u,0]
  const box=(id,x,length,y=0)=>({id,shape:'box',origin_mm:coord(x,y),size_mm:[...coord(length,16).slice(0,2),5]})
  const free='Member-'+randomUUID().slice(0,8)
  const part_ids=shared?[free,'Other']:[free]
  const parts_spec=[box('End',355,65),...part_ids.map((id,i)=>box(id,103,240,i*23)),box('Start',0,100),...extra]
  const parameters={parts_spec,part_patches:{[free]:{holes:[{id:'bore',x:8,y:8,diameter:3,through:true}],cmf:{color_hex:'#ABCDEF'}}}}
  const {candidate}=await call('create_candidate',{...target,request_id:randomUUID(),label:'axis',parameters})
  const basis=(c)=>({...target,expected_revision:0,expected_revision_sha256:'',expected_draft_seq:c.draft_seq,expected_draft_digest:c.draft_digest})
  const guard=basis(candidate)
  const state=async()=>(await call('get_product_state',{project_id})).state
  const layout={unit:'mm',frame:'world',axis,start_mm:0,span_mm:420,min_edge_mm:1,segments:[
    {id:'last',after:'middle',part_ids:['End'],lock_position:false,size_mm:65,gap_mm:12},
    {id:'first',after:null,part_ids:['Start'],lock_position:true,size_mm:100,gap_mm:0},
    {id:'middle',after:'first',part_ids,lock_position:false,min_size_mm:5,gap_mm:3}
  ]}
  // Same physical occupancy, but two extra boundary gaps and a shifted datum.
  if(axis==='y'){
    layout.start_mm=-1.25
    layout.segments[1].gap_mm=1.25
    layout.segments[2].lock_position=true
    layout.end_gap_mm=2.75
    layout.span_mm=424
  }
  const input={layout,target_span_mm:axis==='y'?409:405}
  const preview=async(query=input,g=guard)=>(await call('get_product_state',{...g,axis_preview:query})).axis_preview
  const apply=(p,query=input,g=guard)=>({...g,request_id:randomUUID(),axis_apply:{...query,preview_sha256:p.preview_sha256}})
  const update=a=>call('update_parameter',a)
  return {call,reopen,state,layout,input,preview,apply,update,basis,guard,free,parameters}
}

for(const axis of ['x','y'])test('E04 serial '+axis+' preview preserves fixed lengths and translates the far member',async t=>{
  const {preview,state,free}=await fixture(t,axis)
  const before=await state()
  const p=await preview()
  assert.ok(p?.preview_sha256,'missing axis preview')
  assert.equal(p.free_mm,225)
  const far=p.members.find(m=>m.part_id==='End')
  assert.equal(far.action,'TRANSLATE')
  const i=axis==='x'?0:1
  assert.equal(far.after.origin_mm[i],340)
  assert.equal(far.after.size_mm[i],65)
  assert.equal(p.members.find(m=>m.part_id===free).after.size_mm[i],225)
  assert.deepEqual((await state()).active_candidate,before.active_candidate)
  assert.deepEqual(await preview(),p)
})

test('E05 shared remainder is consumed once; unrelated parts are untouched',async t=>{
  const extra={id:'Spare',shape:'box',origin_mm:[26,65,2],size_mm:[12,3,1]}
  const {preview,free,apply,update,state}=await fixture(t,'x',true,[extra])
  const p=await preview()
  assert.deepEqual(p.members.filter(m=>m.action==='REBUILD').map(m=>m.part_id),[free,'Other'])
  assert.equal(p.members.find(m=>m.part_id==='Start').action,'KEEP')
  await update(apply(p))
  const params=(await state()).candidates_summary[0].parameters
  for(const id of [free,'Other'])assert.deepEqual(params.part_patches[id].size_mm,[225,16,5])
  assert.equal(params.part_patches.Spare,undefined)
  assert.deepEqual(params.parts_spec.at(-1),extra)
})

test('E06 require a unique, feasible world axis chain; no partial writes',async t=>{
  const {input,preview,state}=await fixture(t)
  const before=await state()
  for(const [change,reason] of [
    [q=>delete q.layout.min_edge_mm,/MISSING min_edge_mm/],
    [q=>q.target_span_mm=184,/INCREASE_SPAN minimum_mm=185/],
    [q=>q.target_span_mm=177,/INCREASE_SPAN/],
    [q=>q.target_span_mm=189,/HOLE_MARGIN/],
    [q=>q.layout.axis='u',/WORLD_MM/],
    [q=>q.layout.unit='cm',/WORLD_MM/],
    [q=>q.layout.frame='local',/WORLD_MM/],
    [q=>q.layout.segments[1].after='last',/ANCHOR_OR_CYCLE/],
    [q=>q.layout.segments[0].lock_position=true,/POSITION_LOCK End/],
    [q=>q.layout.segments[0].part_ids=['missing'],/UNKNOWN_PART/],
    [q=>q.layout.segments[0].part_ids=['Start'],/UNIQUE_PART/],
    [q=>q.layout.segments[0].size_mm=64,/CONSTRAINT_MISMATCH/],
    [q=>q.layout.segments[0].formula='unknown',/UNKNOWN formula/],
    [q=>{const r=q.layout.segments[0];delete r.size_mm;r.min_size_mm=10},/ONE_REMAINDER/]
  ]){
    const query=structuredClone(input)
    change(query)
    await assert.rejects(preview(query),reason)
  }
  const after=await state()
  assert.deepEqual(after.active_candidate,before.active_candidate)
  assert.deepEqual(after.pending_decisions,before.pending_decisions)
})

test('E07 preview cannot follow recoloring, pins or another candidate',async t=>{
  const {guard,preview,apply,update,basis,call,parameters}=await fixture(t)
  const old=await preview()
  const color=await update({...guard,request_id:randomUUID(),changes:{part_patches:{End:{cmf:{color_hex:'#123456'}}}}})
  await assert.rejects(update(apply(old)),/STALE_DRAFT/)
  await assert.rejects(update(apply(old,undefined,basis(color))),/STALE_AXIS_PREVIEW/)
  const current=await preview(undefined,basis(color))
  const pin=await update({...basis(color),request_id:randomUUID(),local_op:{op:'pin_parameter',key:'overall_width_mm',value:420}})
  await assert.rejects(update(apply(current,undefined,basis(color))),/STALE_DRAFT/)
  await assert.rejects(preview(undefined,basis(pin)),/PINNED_PARAMETER_VIOLATION/)
  await call('create_candidate',{project_id:guard.project_id,request_id:randomUUID(),candidate_id:'another',parameters,label:'alternative'})
  await assert.rejects(update(apply(old)),/STALE_CANDIDATE/)
  await assert.rejects(update(apply(old,undefined,{...guard,candidate_id:'another'})),/STALE_AXIS_PREVIEW/)
})

test('E07 a new confirmed revision invalidates prior axis evidence',async t=>{
  const {guard,preview,apply,update,call,state}=await fixture(t)
  const old=await preview()
  const {workspace_url}=await call('open_living_workspace',{project_id:guard.project_id})
  const post=async(path,data)=>(await fetch(new URL(path,workspace_url),{method:'POST',
    headers:{origin:new URL(workspace_url).origin},body:JSON.stringify({...guard,...data})})).json()
  const {decision_id,preview_sha256}=await post('preview-draft')
  assert.ok((await post('commit-draft',{decision_id,preview_sha256,confirmed:true})).ok)
  await assert.rejects(update(apply(old)),/STALE_REVISION/)
  const current=await state()
  const next={...guard,expected_revision:1,expected_revision_sha256:current.current_revision.revision_sha256}
  await assert.rejects(update(apply(old,undefined,next)),/STALE_AXIS_PREVIEW/)
  assert.deepEqual((await state()).current_revision,current.current_revision)
})

test('E08 identical replay and concurrent writers advance the draft once',async t=>{
  const {guard,preview,apply,update,state,input,basis}=await fixture(t)
  const payload=apply(await preview())
  await assert.rejects(update({...payload,request_owner:randomUUID(),claim_generation:1}),/FULL_SESSION_REQUIRED/)
  await assert.rejects(update({...payload,axis_apply:{...payload.axis_apply,target_span_mm:401}}),/STALE_AXIS_PREVIEW/)
  for(const other of [{local_op:{op:'add_note'}},{changes:{width_scale:2}}])
    await assert.rejects(update({...payload,...other}))
  const second=apply(await preview({...input,target_span_mm:400}),{...input,target_span_mm:400})
  const races=await Promise.allSettled([payload,second].map(update))
  const winner=races.findIndex(r=>r.status==='fulfilled')
  assert.equal(races.filter(r=>r.status==='fulfilled').length,1)
  assert.match(races[1-winner].reason.message,/STALE_DRAFT/)
  const original=[payload,second][winner],result=races[winner].value
  assert.equal(result.op_id,'update_parameter-'+original.request_id)
  const replay=await update(original)
  assert.ok(replay.replayed)
  assert.equal(replay.draft_digest,result.draft_digest)
  await assert.rejects(update({...original,axis_apply:{...original.axis_apply,target_span_mm:398}}),/CONFLICT/)
  await assert.rejects(update({...basis(result),request_id:original.request_id,
    local_op:{op:'set_appearance',target:{part_id:'Start'},color_hex:'#123456'}}),/IDEMPOTENCY_CONFLICT/)
  assert.equal((await state()).active_candidate.draft_seq,guard.expected_draft_seq+1)
})

test('E09 preserve a hole, material and process; invalidate then measure the rebuilt STEP',async t=>{
  const {call,free,guard,basis,state,preview,update,apply}=await fixture(t)
  const stock=await call('assign_material',{...guard,request_id:randomUUID(),part_id:free,
    material_id:'AL_6061_T6',process_id:'cnc_machining',surface_treatment:'anodized',coating_thickness_um:12})
  const g=basis(stock)
  const rebuild=async current=>{
    const made=await call('construct_geometry',{...current,request_id:randomUUID()})
    assert.equal(made.geometry.status,'PASS')
    const step=await call('run_geometry_check',current)
    assert.equal(step.status,'PASS')
    return step
  }
  assert.deepEqual((await rebuild(g)).bounds_mm,[420,16,5])
  const before=await state()
  const p=await preview(undefined,g)
  assert.deepEqual(p.measured_envelope_after_mm,[405,16,5])
  assert.equal(p.physical_fit,'UNVERIFIED')
  const result=await update(apply(p,undefined,g))
  assert.ok(result.checks_stale)
  const after=await state()
  assert.equal(after.verification_status.active_candidate_geometry,'NOT_RUN')
  assert.equal(after.current_revision.revision,0)
  const next=basis(result)
  await assert.rejects(call('run_geometry_check',next),/CONSTRUCT_GEOMETRY_REQUIRED/)
  assert.deepEqual((await rebuild(next)).bounds_mm,[405,16,5])
  assert.deepEqual(after.candidates_summary[0].parameters.part_patches[free].holes,
    before.candidates_summary[0].parameters.part_patches[free].holes)
  const material=after.part_manufacturing_specs[free].canonical_material
  assert.deepEqual(material,before.part_manufacturing_specs[free].canonical_material)
  assert.equal(material.coating_thickness_um,12)
  assert.equal(material.surface_treatment,'anodized')
  assert.equal(after.part_manufacturing_specs[free].process_id,'cnc_machining')
  assert.equal(after.part_manufacturing_specs[free].material_id,'AL_6061_T6')
})

test('E09 interference and lost contact reject without replacing existing geometry',async t=>{
  const obstacle={id:'Fixed',shape:'box',origin_mm:[420,0,0],size_mm:[20,16,5]}
  const {state,call,guard,update,preview,input,basis}=await fixture(t,'x',false,[obstacle])
  const g=basis(await update({...guard,request_id:randomUUID(),changes:{interfaces:[{kind:'contact',parts:['End','Fixed']}]}}))
  const built=await call('construct_geometry',{...g,request_id:randomUUID()})
  assert.equal(built.geometry.status,'PASS')
  const before=await state()
  await assert.rejects(preview({...input,target_span_mm:430},g),/INTERFERENCE/)
  await assert.rejects(preview(input,g),/AXIS_ASSEMBLY_CONFLICT/)
  const after=await state()
  assert.deepEqual(after.active_candidate,before.active_candidate)
  assert.deepEqual(after.verification_status,before.verification_status)
  assert.equal((await call('run_geometry_check',g)).step_sha256,built.geometry.step_sha256)
})

test('E10 reopen saved locks, reject bypass, preserve old digest semantics',async t=>{
  const {guard,preview,apply,update,state,basis,reopen,layout,call}=await fixture(t)
  const original=(await state()).candidates_summary[0]
  assert.equal(Object.hasOwn(original.parameters,'axis_layout'),false)
  await reopen()
  assert.equal((await state()).active_candidate.draft_digest,guard.expected_draft_digest)
  const {candidate}=await call('create_candidate',{project_id:guard.project_id,candidate_id:'locked',label:'same geometry',
    activate:false,request_id:randomUUID(),parameters:{...original.parameters,axis_layout:layout}})
  assert.notEqual(candidate.draft_digest,guard.expected_draft_digest)
  const result=await update(apply(await preview()))
  await reopen()
  const saved=await state()
  const params=saved.candidates_summary.find(c=>c.candidate_id===guard.candidate_id).parameters
  assert.deepEqual(params.axis_layout,{...layout,span_mm:405})
  assert.equal(saved.active_candidate.draft_digest,result.draft_digest)
  const g=basis(result)
  for(const changes of [
    {axis_layout:null},{width_scale:.8},{part_patches:{Start:{size_mm:[99,16,5]}}},
    {part_patches:{End:{origin_mm:[339,0,0]}}},{part_patches:{End:{_remove:true}}}
  ])await assert.rejects(update({...g,request_id:randomUUID(),changes}),/AXIS_/)
  await assert.rejects(preview({layout,target_span_mm:401},g),/SAVED_CONSTRAINT/)
  assert.equal((await preview({target_span_mm:400},g)).free_mm,220)
  assert.deepEqual((await state()).active_candidate,saved.active_candidate)
})

test('E08 reject an existing local edit ID on the parameter write path',async t=>{
  const {guard,update,basis}=await fixture(t)
  const request_id=randomUUID()
  const changed=await update({...guard,request_id,local_op:{op:'set_appearance',target:{part_id:'Start'},color_hex:'#012345'}})
  await assert.rejects(update({...basis(changed),request_id,changes:{part_patches:{End:{cmf:{color_hex:'#654321'}}}}}),/IDEMPOTENCY_CONFLICT/)
})

test('E04 conservation over every permitted chain length, remainder position and axis',()=>{
  for(const axis of ['x','y','z'])for(let n=2;n<=30;n++)for(let free=0;free<n;free++){
    const segments=Array.from({length:n},(_,i)=>({
      id:'s'+i,after:i?'s'+(i-1):null,gap_mm:(i*7%13)*.25,part_ids:['p'+i],
      lock_position:i===0,...(free===i?{min_size_mm:.5}:{size_mm:(i*11%13)+1.5})}))
    const layout={axis,frame:'world',unit:'mm',start_mm:-2.75,end_gap_mm:.5,span_mm:920,min_edge_mm:0,
      segments:segments.toReversed()}
    const {targets,index}=solveAxis(layout)
    assert.equal(index,['x','y','z'].indexOf(axis))
    let pos=layout.start_mm
    for(const [i,row] of segments.entries()){
      const item=targets.get('p'+i)
      pos+=row.gap_mm
      assert.equal(item.origin,pos)
      if(i!==free)assert.equal(item.size,row.size_mm)
      pos+=item.size
    }
    assert.equal(pos+layout.end_gap_mm,layout.start_mm+layout.span_mm)
  }
})
