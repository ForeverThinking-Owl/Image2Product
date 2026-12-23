// Synthetic limits and labels exercise the pipeline only. No real stock qualification.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
export async function caseworkTest({dir,start,edit,ok,run,scope,url,post,send,r,root,readHead}){
  const inputs={width_mm:720,height_mm:900,depth_mm:300,thickness_mm:18,sides:2,top:true,bottom:true,dividers:2,band_mm:0,back_mm:0,material:'SYNTH-18',density_kg_m3:680,load_N:45,elastic_modulus_MPa:4200,deflection_limit_mm:3}
  const fabrication={scope:'OPEN_CASEWORK',code:'TEST-03',date:'2026-12-23',stock_mm:[2420,1200],pinMaterial:'TEST-PIN',pin_mm:6,side_depth_mm:10,end_depth_mm:20,radial_mm:.18,bottom_mm:1,tol_mm:.05,cut_tol_mm:.2,min_web_mm:3,push_N:6,margin:1.5,friction:.3,allow_MPa:5,end_rating_N:80,rack_N:20,
    basis:{stock:'TEST STOCK',hardware:'TEST FIT',stability:'TEST FRAME',strength:'TEST BENDING'},finish:'TEST SEAL',grain:'LONG',process:'CNC',tool:'CALIPER + GAUGE',bonding:'TEST ONLY 24H',fixture:'JIG-001',inspection:'ALL PARTS',failure:'REJECT AND RECHECK',conditions:'TEST ONLY'}
  console.log('Casework stage: continuity')
  await continuity({start,run,ok,scope,post,inputs,fabrication,dir})
  console.log('Casework stage: check identity and face gaps')
  await verifyContinuation({start,run,ok,scope,post,r,root,inputs,fabrication})
  await verifyRevisionBoundary({start,run,ok,scope,post,send,url,inputs,fabrication})
  const setup={method:'panel.analyze',inputs,fabrication,protected:['S01']}
  console.log('Casework stage: drawing review')
  const first=await start(setup)
  const digest=v=>createHash('sha256').update(v).digest('hex')
  const source=v=>JSON.parse(readFileSync(v.source))
  const approve=async (v,label)=>{
    const data=source(v)
    assert.equal(v.engineering_status,'WITHIN_ASSUMPTIONS')
    assert.equal(data.assembly.boards.length,6)
    assert.equal(data.assembly.pins.length,16)
    assert.equal(data.assembly.boards.reduce((n,p)=>n+p.bores.length,0),32)
    assert.equal(data.interfaces.length,16)
    assert.ok(data.interfaces.every(p=>p.contact_mm2>0&&p.axial.status==='PASS'))
    const check=ok(await run({...scope(v),handoff:{action:'verify'}}))
    assert.equal(check.status,'ELIGIBLE_FOR_DRAWING_REVIEW')
    const proof=ok(await post('prepare',scope(v)))
    const {ticket,sha256}=proof
    const again=ok(await r.call('i2p_artifact',{...scope(v),method:'drawing.pdf',inputs:{scope:'OPEN_CASEWORK'},request_id:'copy'+v.revision}))
    assert.equal(again.ticket,ticket)
    assert.equal(proof.pages,13)
    const key=[v.project_id,v.revision,v.revision_sha256,ticket,sha256].join('/')
    const download=url+'download/'+key
    const confirm={...scope(v),request_id:'accept'+v.revision,handoff:{action:'confirm',ticket,sha256,approved:true}}
    assert.equal((await fetch(download)).status,409)
    assert.equal((await send('confirm',confirm)).status,409)
    const preview=await (await fetch(url+'preview/'+key)).json()
    assert.equal(preview.pages?.length,13)
    assert.equal((await run(confirm)).ok,false)
    ok(await post('confirm',confirm))
    const bytes=Buffer.from(await (await fetch(download)).arrayBuffer())
    assert.equal(digest(bytes),sha256)
    if(label==='shelf-R1'){
      const {auditBook}=await import(new URL('native/read-book.mjs',root))
      const {drawingRules}=await import(new URL('native/journal.mjs',root))
      assert.equal(data.drawing_rules,drawingRules)
      const assembly=structuredClone(data.assembly)
      assembly.boards[0].bores[0].u+=1
      await assert.rejects(auditBook(bytes,{mark:'测试复核，禁止下料  mm',revision:v.revision,assembly,delta:data.delta},null,false),/MISSING_PAGE_CONTENT|CASE_HOLE_GEOMETRY/)
    }
    assert.throws(()=>readFileSync(join(v.model,'..','case.pdf')), {code:'ENOENT'})
    assert.deepEqual(bytes,Buffer.from(await (await fetch(download)).arrayBuffer()))
    writeFileSync(join(dir,label+'.pdf'),bytes)
    writeFileSync(join(dir,label+'.json'),JSON.stringify({sha256,inputs:v.inputs,changes:v.changes,drawing:data.assembly,revision:v.revision_sha256}))
    console.log(JSON.stringify({label,pages:proof.pages,sha256,dimensions:v.observed.dimensions_mm,span:data.ir.loads.H03.nominal_span_mm}))
    return download
  }
  const link=await approve(first,'shelf-R1')
  const blocked=await post('draft',{...scope(first),rebuild:{changes:{load_N:1000}}})
  assert.equal(blocked.status,'FAIL')
  assert.equal((await send('apply',{project_id:first.project_id,preview_sha256:blocked.preview_sha256})).status,409)
  assert.equal((await fetch(link)).status,200)
  const wider=await edit(first,{rebuild:{changes:{width_mm:820}}})
  assert.equal((await fetch(link)).status,409)
  assert.equal((await post('state',{project_id:first.project_id})).pdf,null)
  assert.equal(source(wider).ir.loads.H03.inputs.span_mm-source(first).ir.loads.H03.inputs.span_mm,100)
  assert.deepEqual(source(first).parts.S01,source(wider).parts.S01)
  assert.ok(wider.changes.parts.includes('H03')&&wider.changes.connections.includes('J03RA'))
  assert.ok(wider.changes.pages.includes(8)&&!wider.changes.pages.includes(4))
  const link2=await approve(wider,'shelf-R2')
  const restored=await edit(wider,{restore_revision:1})
  assert.equal((await fetch(link2)).status,409)
  assert.deepEqual(source(restored).assembly,source(first).assembly)
  const final=await approve(restored,'shelf-R3')
  for(const changes of [{height_mm:930},{thickness_mm:9},{band_mm:1}]){
    assert.equal((await run({...scope(restored),request_id:'guard',rebuild:{changes}})).ok,false)
    assert.equal((await fetch(final)).status,200)
  }
  console.log('Stale download, failed edits, protected side and restoration passed')
  // A free host mesh has an asymmetric notch, not represented by its bounding box.
  const {glb}=await import(new URL('native/cad.mjs',root))
  const outline=[[0,0],[300,0],[300,900],[0,900],[24,450]]
  const parts={},geo={}
  for(const [index,b] of source(first).assembly.boards.entries()){
    const [length,d,t]=b.finish,[x,,z]=b.origin_mm
    const side=b.role==='support',end=x+(side?t:length)
    const shape=b.id==='S01'?outline:[[0,0],[d,0],[d,side?length:t],[0,side?length:t]]
    const lo=shape.map(([u,v])=>[x,u,z+v]),hi=shape.map(([u,v])=>[end,u,z+v])
    const tri=[]
    for(let i=0;i<lo.length-2;i++)tri.push(lo.at(-1),lo[i+1],lo[i],hi.at(-1),hi[i],hi[i+1])
    for(let i=0;i<lo.length;i++){
      const j=(i+1)%lo.length
      tri.push(lo[i],lo[j],hi[j],lo[i],hi[j],hi[i])
    }
    geo[b.id]=tri.flat()
    parts[b.id]={meshes:['M00'+(index+1)],role:b.role,material:inputs.material,process:fabrication.process}
  }
  const draft=ok(await r.call('i2p_project_start',{brief:'Synthetic polygon stock'}))
  const sourceFile='reference.txt',model='reference.glb'
  writeFileSync(join(draft.folder,'design',sourceFile),'opaque stock source')
  writeFileSync(join(draft.folder,'outputs',model),glb(geo))
  const engineering={method:'panel.analyze',inputs,fabrication,locks:['outline:S01','height_mm','dividers']}
  const design_result={source:sourceFile,model,parts,engineering}
  const submit=()=>run({...scope(draft),request_id:'binding',design_result})
  assert.equal((await submit()).ok,false)
  engineering.fabrication={...fabrication,outlines:{S01:outline}}
  const linked=ok(await submit())
  assert.deepEqual(linked.source_link.derived,[])
  assert.equal(Object.keys(linked.source_link.links).length,6)
  const original=await approve(linked,'polygon-R1')
  const replace={...engineering,fabrication}
  assert.equal((await run({...scope(linked),request_id:'flatten',rebuild:replace})).error,'PROFILE_REMOVAL_REQUIRES_REDESIGN')
  const reshaped={...engineering,fabrication:{...fabrication,outlines:{S01:outline.map(([x,y])=>[x===24?18:x,y])}}}
  assert.equal((await run({...scope(linked),request_id:'narrow',rebuild:reshaped})).error,'PROTECTED_DESIGN_CHANGED')
  assert.equal((await fetch(original)).status,200)
  const adjusted=ok(await run({...scope(linked),request_id:'wider',rebuild:{changes:{width_mm:820}}}))
  assert.ok(adjusted.source_link.derived.includes('H01')&&!adjusted.source_link.derived.includes('S01'))
  assert.deepEqual(source(adjusted).parts.S01,source(linked).parts.S01)
  assert.equal((await fetch(original)).status,409)
  await approve(adjusted,'polygon-R2')
  const back=await edit(adjusted,{restore_revision:1})
  assert.deepEqual(back.source_link,linked.source_link)
  assert.deepEqual(source(back).assembly,source(linked).assembly)
  const moved=await edit(back,{rebuild:{changes:{},fabrication:{...engineering.fabrication,levels_mm:[314,588]}}})
  assert.deepEqual(source(moved).assembly.openings,[296,256,276])
  assert.equal(source(moved).assembly.pins.find(j=>j.id==='J03LA').z,323)
  assert.deepEqual(source(moved).parts.S01.profile,source(linked).parts.S01.profile)
  assert.notDeepEqual(source(moved).parts.S01.machining,source(linked).parts.S01.machining)
  assert.ok(moved.changes.connections.includes('J03LA'))
  await approve(moved,'polygon-R4')
  assert.equal((await run({...scope(moved),request_id:'material',rebuild:{changes:{material:'NEW'}}})).error,'REFRESH_MATERIAL_BASIS')
  console.log('Free stock binding, same-box mismatch, outline lock and source recovery passed')
}

export async function continuity({start,run,ok,scope,post,inputs,fabrication,dir}){
  let seq=0
  const write=(v,rebuild)=>run({...scope(v),request_id:'step'+(++seq),rebuild})
  const save=async(v,rebuild)=>ok(await write(v,rebuild))
  const get=v=>JSON.parse(readFileSync(v.source))
  const span=v=>get(v).assembly.boards[2].finish[0]
  const init=await start({method:'panel.analyze',inputs:{...inputs,width_mm:1200,height_mm:800,load_N:20,deflection_limit_mm:8},
    fabrication,notes:[{id:'use',kind:'decision',target:'model',text:'Keep depth unchanged'}]})
  assert.equal(span(init),1164)
  console.log('Continuity: initial geometry complete')
  const narrow=await save(init,{changes:{width_mm:900}})
  assert.equal(span(narrow),864)
  const levels=narrow.levels_mm.slice()
  levels[1]=+(levels[1]+20).toFixed(3)
  const {id}=await post('share',{...scope(narrow),selection:{mesh:'H04',request:'Raise'}})
  const finish=await post('share',{...scope(narrow),selection:{mesh:'S01',request:'Finish'}})
  const raised=await save(narrow,{changes:{},request_updates:[{id,state:'completed',reason:'Raised'}],notes:[{id:'raise',kind:'intent',target:'H04',text:'Increase clearance'}],fabrication:{...fabrication,levels_mm:levels}})
  assert.ok(Math.abs(raised.clear_heights_mm[1]-262.667)<.002)
  assert.equal(raised.changes.moved_connections.length,4)
  assert.equal(raised.changes.changed_specs.length,0)
  const lower=[...levels]
  lower[0]-=10
  const lowered=await save(raised,{changes:{},fabrication:{...raised.fabrication,levels_mm:lower}})
  const restore={...scope(lowered),request_id:'local-undo'}
  const delta=ok(await run({...restore,rebuild:{undo_revision:raised.revision,preview_only:true}}))
  const retained=ok(await run({...restore,rebuild:{undo_revision:raised.revision,preview_sha256:delta.preview_sha256}}))
  const resumed=ok(await run({project_id:retained.project_id,reply:'summary'}))
  assert.deepEqual(resumed.request_status[id].effect,{state:'REVERTED',revision:retained.revision,action:'undo'})
  assert.deepEqual(resumed.pending.map(p=>[p.id,p.reselect]),[[finish.id,true]])
  assert.equal(retained.levels_mm[0],lower[0])
  assert.equal(retained.levels_mm[1],narrow.levels_mm[1])
  assert.deepEqual(retained.notes.map(n=>n.id),['use'])
  console.log('Continuity: selective reversal complete')
  const measured={actual_mm:17.6,nominal_mm:18,batch:'A1',source:'trial',unit:'mm'}
  const stock=async(v,map)=>save(v,{changes:{},fabrication:{...v.fabrication,measured_stock:map}})
  for(const id of ['S01','S02']){
    const one=await stock(await start({method:init.method,inputs:narrow.inputs,fabrication}),{[id]:measured})
    assert.equal(span(one),864.4)
    const data=get(one),side=data.assembly.boards.find(p=>p.id===id)
    assert.equal(side.finish[2],17.6)
    assert.equal(data.parts[id].size_mm[2],17.6)
    assert.equal(data.parts.S02.origin_mm[0],id==='S02'?882.4:882)
    assert.equal(side.bores.length,8)
    for(const bore of side.bores){
      const mate=data.assembly.boards.find(p=>p.id===bore.mate)
      assert.equal(mate.finish[2],18)
      assert.ok(mate.bores.some(b=>b.id===bore.id&&b.u===bore.u&&Math.abs(b.v+mate.origin_mm[2]-bore.v)<1e-6))
    }
    assert.equal(get(one).parts.H01.origin_mm[0],id==='S01'?17.6:18)
  }
  const both=await stock(retained,{S01:measured,S02:measured})
  const received=await stock(both,{S01:{...measured,batch:'B1'},S02:measured})
  assert.notEqual(both.revision_sha256,received.revision_sha256)
  assert.deepEqual(received.changes.stock_changes.map(s=>s.id),['S01'])
  const sidePage=received.drawing_pages.find(p=>p.parts.length===1&&p.parts[0]==='S01').page
  assert.ok(received.changes.page_changes.changed.includes(sidePage))
  assert.ok(Math.abs(span(received)-864.8)<1e-6)
  assert.equal(get(received).parts.H01.size_mm[1],18)
  const trial=ok(await write(received,{changes:{width_mm:901},preview_only:true}))
  assert.ok(Math.abs(trial.changes.after.spans.H01.span_mm-865.8)<.001)
  assert.equal((await write(received,{changes:{thickness_mm:17.6}})).ok,false)
  console.log('Continuity: stock and pin checks complete')
  const request={...scope(received),request_id:'undo'}
  const undo_revision=lowered.revision
  const preview=ok(await run({...request,rebuild:{undo_revision,preview_only:true}}))
  const back=ok(await run({...request,rebuild:{undo_revision,preview_sha256:preview.preview_sha256}}))
  assert.equal(back.inputs.width_mm,900)
  assert.ok(back.clear_heights_mm.every((h,i)=>Math.abs(h-narrow.clear_heights_mm[i])<1e-8))
  assert.deepEqual(back.fabrication.measured_stock,received.fabrication.measured_stock)
  assert.deepEqual(get(back).parts.S01.origin_mm,[0,0,0])
  assert.equal(get(back).parts.S02.origin_mm[0],882.4)
  assert.equal(get(back).parts.H01.size_mm[1],18)
  assert.equal(back.fabrication.levels_mm,undefined)
  const resize=await save(back,{changes:{height_mm:860}})
  assert.ok(resize.clear_heights_mm.every((h,i)=>Math.abs(h-back.clear_heights_mm[i]-20)<.002))
  const original=ok(await run({...scope(resize),request_id:'restore-spacing',restore_revision:back.revision}))
  console.log('Continuity: spacing and height complete')
  const pdf=ok(await post('prepare',scope(original)))
  assert.equal(pdf.pages,13)
  const load=ok(await write(original,{changes:{load_N:22},preview_only:true}))
  assert.ok(load.changes.changed_fields.includes('load_N')&&load.changes.page_changes.changed.length>0)
  const process=ok(await write(original,{changes:{},fabrication:{...back.fabrication,tool:'NEW'},preview_only:true}))
  assert.ok(process.changes.changed_fields.includes('fabrication.tool')&&process.changes.page_changes.changed.length>0)
  const decision=await save(original,{changes:{},fabrication:{...back.fabrication,levels_mm:[217,565]},
    notes:[{id:'new',target:'model',kind:'decision',text:'Keep the new clearance',depends_on:lowered.revision}]})
  assert.match((await write(decision,{undo_revision,preview_only:true})).error,/UNDO_DECISION_CONFLICT/)
  assert.ok(Math.abs(decision.clear_heights_mm[1]-330)<.001)
  assert.equal(200+330+200-decision.clear_heights_mm.reduce((a,b)=>a+b),2)
  assert.equal((await run({...scope(back),reply:'summary'})).error,'STALE_REVISION')
  const observed=await save(decision,{changes:{},notes:[{kind:'measurement',field:'thickness_mm',id:'side',
    target:'S02',batch:'A1',source:'trial',unit:'mm',value:17.6,text:'Measured board'}]})
  assert.equal(observed.feedback[0].state,'APPLIED')
  const swapped=await stock(observed,{S01:measured,S02:{...measured,batch:'B1'}})
  const reopened=ok(await run({project_id:swapped.project_id,reply:'summary'}))
  assert.equal(reopened.feedback[0].state,'REBUILD_REQUIRED')
  assert.deepEqual(reopened.blockers,ok(await run({...scope(swapped),handoff:{action:'verify'}})).blockers)
  const prior=ok(await run({...scope(swapped),request_id:'earlier',restore_revision:narrow.revision}))
  assert.equal(prior.feedback[0].state,'REBUILD_REQUIRED')
  assert.equal(span(prior),864)
  assert.ok(ok(await run({...scope(prior),handoff:{action:'verify'}})).blockers.some(b=>b.metric==='MEASUREMENT_NOT_APPLIED'))
  console.log(JSON.stringify({mixed:back.clear_heights_mm,width:span(back),side:back.fabrication.measured_stock,trial:trial.changes.after.spans.H01,revision:back.revision}))
}

// Evidence identity, physical faces and the handoff must agree even after an unrelated edit.
async function verifyContinuation({start,run,ok,scope,post,r,root,inputs,fabrication}){
  const a=await start({method:'panel.analyze',inputs:{...inputs,height_mm:800,width_mm:900},
    fabrication:{...fabrication,levels_mm:[260.667,541.333]}})
  const send=(v,body)=>run({...scope(v),...body})
  const check=v=>send(v,{handoff:{action:'verify'}})
  const summary=v=>run({project_id:v.project_id,reply:'summary'})
  const record=(v,slot,args)=>r.call('i2p_record',{...scope(v),action:'save',slot,...args})
  const gap={method:'geometry.even_openings',targets:['H03','H04'],inputs:{divider_count:0,thickness_mm:18},
    inputs_origin:{divider_count:'host_proposal',thickness_mm:'user_requirement'},
    geometry_inputs:{span_mm:{axis:'z',from:{mesh:'H03',face:'max'},to:{mesh:'H04',face:'min'}}},
    criterion:{direction:'min',target_mm:320,tolerance_mm:0}}
  const span=ok(await record(a,'space',gap)).record
  assert.ok(Math.abs(span.assessment.actual_mm-262.666)<.002&&Math.abs(span.assessment.gap_mm-57.334)<.002)
  for(const source of ['external_measurement','assumption']){
    const entry=ok(await record(a,source,{...gap,geometry_inputs:{},inputs:{...gap.inputs,span_mm:252},
      inputs_origin:{...gap.inputs_origin,span_mm:source},source_ref:'sample',criterion:{...gap.criterion,target_mm:260}})).record
    assert.equal(entry.assessment.gap_mm,8)
    assert.equal(entry.origins.span_mm,source)
  }
  const examples=JSON.parse(readFileSync(new URL('tool_examples.json',root)))
  const native=(method,x)=>({method,inputs:x,targets:['H03'],inputs_origin:Object.fromEntries(Object.keys(x).map(k=>[k,'assumption']))})
  const beam=native('mechanics.beam',{...examples['mechanics.beam'],max_deflection_mm:'0.001'})
  const failed=ok(await record(a,'strength',beam)).record
  assert.equal(failed.assessment.status,'FAIL')
  const relaxed={...beam,inputs:{...beam.inputs,max_deflection_mm:'3'}}
  assert.equal((await record(a,'strength',{...relaxed,previous_id:failed.id})).error,'CHECK_IDENTITY_CONFLICT')
  const wrong=native('mechanics.rigid_stability',examples['mechanics.rigid_stability'])
  for(const change of [wrong,{...beam,targets:['S01']},{...beam,dependencies:[{type:'part',id:'S02'}]}])
    assert.equal((await record(a,'strength',{...change,previous_id:failed.id})).error,'CHECK_IDENTITY_CONFLICT')
  const rejected=ok(await check(a))
  assert.equal(rejected.blockers.length,4)
  assert.deepEqual((await summary(a)).blockers,rejected.blockers)
  const state=await post('state',{project_id:a.project_id})
  assert.deepEqual(state.blockers,rejected.blockers)
  assert.equal(state.pdf,null)
  const old=ok(await r.call('i2p_record',{...scope(a),action:'get',slot:'external_measurement'})).record
  const approval=id=>({kind:'decision',id,target:'model',text:'Synthetic user approved revised requirement '+id})
  const revise={changes:{},notes:[approval('clearance250')],revise_check:{approved:true,source_ref:'clearance250',slot:old.slot,previous_id:old.id,criterion:{...old.criterion,target_mm:250},reason:'Approved revised clearance'}}
  for(const approved of [undefined,false]){
    const result=await send(a,{request_id:'reject',rebuild:{...revise,revise_check:{...revise.revise_check,approved},preview_only:true}})
    assert.equal(result.error,'APPROVAL_REQUIRED')
  }
  assert.equal((await send(a,{request_id:'missing',rebuild:{...revise,notes:[],preview_only:true}})).error,'NEW_DECISION_REQUIRED')
  const preview=ok(await send(a,{request_id:'revise',rebuild:{...revise,preview_only:true}}))
  const b=ok(await send(a,{request_id:'revise',rebuild:{...revise,preview_sha256:preview.preview_sha256}}))
  const pending=ok(await summary(b))
  assert.equal(pending.check_change.from.target_mm,260)
  assert.equal(pending.check_change.to.target_mm,250)
  assert.equal(pending.blockers.filter(x=>x.metric==='STALE_RECORD').length,4)
  assert.equal((await record(b,'strength',relaxed)).error,'CHECK_IDENTITY_CONFLICT')
  assert.equal((await record(b,'strength',wrong)).error,'CHECK_IDENTITY_CONFLICT')
  assert.equal((await record(b,'space',{...gap,geometry_inputs:{},inputs:{...gap.inputs,span_mm:400},
    inputs_origin:{...gap.inputs_origin,span_mm:'assumption'}})).error,'CHECK_IDENTITY_CONFLICT')
  const corrected=ok(await record(b,old.slot,{method:old.receipt.algorithm,inputs:old.inputs,inputs_origin:old.origins,
    criterion:revise.revise_check.criterion,targets:old.targets,source_ref:old.source_ref})).record
  assert.equal(corrected.assessment.status,'PASS')
  const issues=ok(await check(b)).blockers
  assert.equal(issues.length,3)
  assert.deepEqual((await post('state',{project_id:b.project_id})).blockers,issues)
  const rerun=ok(await record(b,'strength',beam)).record
  const revision={slot:'strength',source_ref:'beam3',previous_id:rerun.id,reason:'Synthetic requirement approved',limits:{max_deflection_mm:'3'}}
  const attempt=(patch,pin={preview_only:true})=>send(b,{request_id:'amend',rebuild:{changes:{},notes:[approval('beam3')],revise_check:{...revision,...patch},...pin}})
  assert.equal((await attempt({})).error,'LIMIT_APPROVAL_REQUIRED')
  assert.equal((await attempt({approved:true,limits:{total_load_N:'1'}})).error,'INVALID_LIMIT_CHANGE')
  assert.equal((await attempt({approved:true,previous_id:failed.id})).error,'INVALID_CHECK_REVISION')
  const approved={approved:true}
  const plan=ok(await attempt(approved))
  assert.equal(plan.changes.check_change.from.max_deflection_mm,'0.001')
  assert.equal(plan.changes.check_change.units.max_deflection_mm,'mm')
  const c=ok(await attempt(approved,{preview_sha256:plan.preview_sha256}))
  assert.ok(ok(await check(c)).blockers.some(p=>p.slot==='strength'&&p.metric==='STALE_RECORD'))
  const updated=ok(await record(c,'strength',relaxed)).record
  assert.equal(updated.assessment.status,'PASS')
  const ref={type:'slot',id:'strength',digest:updated.id}
  ok(await record(c,'dependent',{...relaxed,dependencies:[ref]}))
  const measured=ok(await record(c,'strength',{...relaxed,inputs:{...relaxed.inputs,total_load_N:'12'},previous_id:updated.id})).record
  assert.notEqual(updated.id,measured.id)
  assert.ok(ok(await check(c)).blockers.some(p=>p.slot==='dependent'&&p.metric==='STALE_UPSTREAM_RECORD'))
  assert.equal((await record(c,'strength',{...relaxed,previous_id:updated.id})).error,'SLOT_CONFLICT')
  console.log(JSON.stringify({approved:ok(await summary(c)).check_change,rerun:updated.assessment,stale:ref}))
  console.log(JSON.stringify({gap:span.assessment,required:pending.required_slots,revision:b.revision,remaining:issues.length}))
}

// Boundaries for confirmed limits
async function verifyRevisionBoundary({start,run,ok,scope,post,send,url,inputs,fabrication}){
  const decision=id=>({id,target:'model',kind:'decision',text:'Synthetic customer decision '+id})
  const consent=(source_ref,value_mm,previous_mm)=>({approved:true,source_ref,value_mm,previous_mm})
  const summary=async v=>ok(await run({project_id:v.project_id,reply:'summary'}))
  const change=async(v,request_id,rebuild)=>{
    const base={...scope(v),request_id}
    const plan=ok(await run({...base,rebuild:{...rebuild,preview_only:true}}))
    assert.deepEqual(plan.blockers,[])
    return {...base,rebuild:{...rebuild,preview_sha256:plan.preview_sha256}}
  }
  const v=await start({method:'panel.analyze',inputs:{...inputs,deflection_limit_mm:.8},fabrication,
    notes:[decision('initial08')],confirm_limit:consent('initial08',.8)})
  const changes={width_mm:900,deflection_limit_mm:3}
  for(const body of [{changes},{changes:{deflection_limit_mm:3}},{inputs:{...inputs,width_mm:900}}]){
    const base={...scope(v),request_id:'denied'}
    const plan=ok(await run({...base,rebuild:{...body,preview_only:true}}))
    assert(plan.blockers.some(b=>b.metric==='LIMIT_APPROVAL_REQUIRED'))
    assert.equal((await run({...base,rebuild:body})).error,'LIMIT_APPROVAL_REQUIRED')
  }
  assert.deepEqual(scope(await summary(v)),scope(v))
  const approved={changes,notes:[decision('accept3')],confirm_limit:consent('accept3',3,.8)}
  const apply=await change(v,'reviseLimit',approved)
  assert.equal((await run({...apply,rebuild:{...apply.rebuild,changes:{...changes,width_mm:895}}})).error,'PREVIEW_CHANGED')
  const w=ok(await run(apply))
  assert.equal(ok(await run(apply)).replayed_revision,2)
  assert.equal((await summary(w)).requirements.deflection_limit_mm.source_ref,'accept3')
  const span=900-36+.2,force=45+span*300.2*18.2*680*9.80665/1e9
  const expected=5*force*span**3/(384*4200*299.8*17.8**3/12)
  const beam=JSON.parse(readFileSync(w.source)).assembly.boards.find(b=>b.id==='H03').beam
  assert(Math.abs(expected-beam.deflection)<1e-9&&expected>.8&&expected<3)
  const issue=async v=>{
    const p=ok(await post('prepare',scope(v)))
    const key=[v.project_id,v.revision,v.revision_sha256,p.ticket,p.sha256].join('/')
    const confirm={...scope(v),request_id:'approve'+v.revision,handoff:{action:'confirm',ticket:p.ticket,sha256:p.sha256,approved:true}}
    assert.equal((await fetch(url+'preview/'+key)).status,200)
    ok(await post('confirm',confirm))
    const download=()=>fetch(url+'download/'+key).then(x=>x.status)
    assert.equal(await download(),200)
    return {confirm,ticket:p.ticket,sha256:p.sha256,download}
  }
  const first=await issue(w)
  const {id}=await post('share',{...scope(w),selection:{mesh:'S01',request:'Pause for a new check',delivery:'pause'}})
  assert.equal(await first.download(),409)
  assert.equal((await send('confirm',first.confirm)).status,409)
  const update={id,state:'withdrawn',reason:'Synthetic recheck completed'}
  assert.equal((await run({...scope(w),request_id:'unsafe',rebuild:{changes:{},request_updates:[update],preview_only:true}})).error,'APPROVAL_REQUIRED')
  const x=ok(await run(await change(w,'clearHold',{changes:{load_N:44},notes:[decision('rechecked')],
    request_updates:[{...update,approved:true,source_ref:'rechecked'}]})))
  assert.equal((await summary(x)).delivery.state,'CLEAR')
  const fresh=await issue(x)
  assert.notEqual(first.ticket,fresh.ticket)
  assert.notEqual(first.sha256,fresh.sha256)
  assert.equal(await first.download(),409)
  console.log(JSON.stringify({project:w.project_id,expected,first:first.sha256,fresh:fresh.sha256,scope:scope(x)}))
  const req=await post('share',{...scope(x),selection:{mesh:'H03',request:'Change width',delivery:'future'}})
  const y=ok(await run(await change(x,'changeWidth',{changes:{width_mm:800},request_updates:[{id:req.id,state:'completed',reason:'Width updated'}]})))
  const z=ok(await run(await change(y,'undoWidth',{undo_revision:y.revision})))
  assert.equal((await summary(z)).request_status[req.id].effect.state,'REVERTED')
  const again=ok(await run(await change(z,'redoWidth',{undo_revision:z.revision})))
  const current=await summary(again)
  assert.equal(current.request_status[req.id].effect.state,'ACTIVE')
  assert.equal(current.dimensions_mm[0],800)
  assert.equal(current.requirements.deflection_limit_mm.source_ref,'accept3')
}
