// Fabrication values below are synthetic. Do not use this fixture to specify stock or fit.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

export async function profileTest({dir,start,edit,run,scope,ok,url,post,send,r,root}){
  const fabrication={scope:'PROFILE_ASSEMBLY',code:'TEST-FREE',date:'2026-12-23',thickness_mm:18,cut_tol_mm:.2,tol_mm:.03,min_web_mm:1,
    material:'METSA_BIRCH_18',process:'CUT',grain:'U',finish:'TEST',fixture:'TEST',tool:'TEST',bonding:'TEST',inspection:'TEST',conditions:'TEST ONLY',
    failure:'TEST',restraint:'TEST',basis:'SYNTHETIC',density_kg_m3:680,elastic_modulus_MPa:4200,deflection_limit_mm:4,stock_mm:[1200,650],
    push_N:5,friction:.4,margin_mm:5,hardware:{
      D:{kind:'dowel',diameter:5.8,length:30,face_dia:6,edge_dia:6,face_depth:11,edge_depth:21,exposure:10},
      S:{kind:'screw',diameter:4,length:50,face_dia:4.5,edge_dia:2.8,edge_depth:35,head:8}}}
  const horizontal={normal:'Z',role:'SHELF',outline_mm:[[0,0],[650,0],[650,300],[0,300]]}
  const divider={normal:'X',role:'RIB',outline_mm:[[0,18],[300,18],[300,300],[0,300]]}
  const panels={
    A:{...divider,offset_mm:25},B:{...divider,offset_mm:590},
    H:{...horizontal,offset_mm:0},T:{...horizontal,offset_mm:300},
    P:{normal:'Y',role:'BACK',offset_mm:300,outline_mm:[[0,0],[650,0],[650,325],[550,365],[265,330],[120,350],[0,320]]}}
  const joints={}
  for(const face of ['H','T']){
    for(const edge of ['A','B'])for(const along_mm of [45,225])
      joints[face+edge+along_mm]={face,edge,along_mm,side:face==='H'?1:-1,hardware:'D'}
    for(const along_mm of [210,430])joints['P'+face+along_mm]={face:'P',edge:face,along_mm,side:-1,hardware:'S'}
  }
  const openings=[{id:'C',left:'A',right:'B',bottom:'H',top:'T',front_mm:40,depth_mm:220,load_N:30}]
  const inputs={panels,joints,sequence:['H','A','B','T','P'],openings,mounts:{M:{part:'P',uv_mm:[275,250],diameter:9}}}
  const selection={panel:'METSA_BIRCH_18',dowels:['HETTICH_0069241','HETTICH_9290706'],screw:'FISCHER_670657',diametral_clearance_mm:.2,glue_reserve_mm:2.5,driver_mm:[35,150]}
  const {insertionPlan,adaptOpening}=await import(new URL('native/profile-plan.mjs',root))
  const {profileAssembly}=await import(new URL('native/profile-assembly.mjs',root))
  const stage=profileAssembly(inputs,fabrication)
  const blocked=structuredClone(stage.boards)
  const rear=blocked.find(p=>p.id==='P')
  const obstruction=blocked.find(p=>p.id==='T')
  // A fixed obstruction just beyond the screw heads prevents access from behind.
  obstruction.origin=[0,330,0]
  obstruction.size=[650,300,400]
  assert.ok(rear.bores.some(h=>h.head))
  assert.throws(()=>insertionPlan(blocked,inputs,selection.driver_mm,()=>1),/DRIVER_BLOCKED/)
  const shelf={...horizontal,offset_mm:100}
  const seat={normal:'Y',offset_mm:0,outline_mm:[[0,0],[650,0],[650,100],[0,100]]}
  const prior={locks:[],protected:[],fabrication,assembly:{cells:[{...openings[0],height:182}]},
    inputs:{panels:{...panels,H:shelf,F:seat},sequence:[...inputs.sequence,'F'],openings,joints:{...joints,
      HF:{face:'H',edge:'F',along_mm:330,side:-1,hardware:'D'}}}}
  const goal={opening:'C',increase_mm:30}
  const proposal=adaptOpening(prior,goal)
  assert.equal(proposal.inputs.panels.HM.offset_mm,70)
  assert.equal(proposal.inputs.joints.HF.face,'HM')
  assert.equal(proposal.inputs.joints.HA45.face,'HL')
  assert.equal(proposal.inputs.joints.PH430.edge,'HM')
  assert.deepEqual(proposal.inputs.panels.F.outline_mm.slice(4,6),[[590,70],[43,70]])
  assert.equal(prior.inputs.panels.H.offset_mm,100)
  const divided=structuredClone(proposal.inputs)
  for(const id of ['A','B'])divided.panels[id].outline_mm=[[0,118],[300,118],[300,300],[0,300]]
  divided.panels.F.role='BEARING'
  for(const [id,x] of [['HL',25],['HR',620]]){
    divided.joints[id+'F']={...divided.joints.HF,face:id,along_mm:x}
    divided.joints['P'+id]={...divided.joints.PH430,edge:id,along_mm:x}
  }
  divided.sequence=['F','HL','HM','HR','A','B','T','P']
  const cell=profileAssembly(divided,fabrication).cells[0]
  assert.equal(cell.height,212)
  assert.deepEqual(cell.support,{axis:'Y',length:291,width:547,bearings:['F','P']})
  assert.equal(cell.args.span_mm,291)
  delete divided.joints.PH430
  assert.throws(()=>profileAssembly(divided,fabrication),/BEARING_PAIR_REQUIRED/)
  delete prior.inputs.joints.PH430
  assert.throws(()=>adaptOpening(prior,goal),/INSUFFICIENT_SEATING/)
  const setup={method:'profile.design',inputs,fabrication,selection,locks:['outline:P','opening:C','width_mm']}
  for(const support of ['wall','floor']){
    const concept=await start({method:setup.method,inputs:{panels:{Shelf:panels.H,Side:panels.A},joints:{One:{parts:['Shelf','Side'],type:'bracket'}}},
      notes:[{id:'shelf',kind:'decision',target:'Shelf',text:'Preserve shelf'}],
      fabrication:{scope:'PROFILE_PROPOSAL',support,material:'Plywood',process:'CNC',thickness_mm:18}})
    assert.equal(concept.openings,undefined)
    assert.ok(concept.blockers.some(b=>b.metric===(support==='wall'?'WALL_CAPACITY_NOT_VERIFIED':'SUPPORT_NOT_VERIFIED')))
    assert.equal((await run({...scope(concept),handoff:{action:'verify'}})).status,'BLOCKED')
    const args={...scope(concept),request_id:'upgrade'}
    const change=rebuild=>run({...args,rebuild})
    const promoted={method:setup.method,inputs,fabrication,promote:{Shelf:'H',Side:'A'}}
    assert.equal((await change(promoted)).error,'PREVIEW_REQUIRED')
    assert.equal((await change({...promoted,preview_only:true,promote:{Side:'H'}})).error,'INCOMPLETE_PART_MAPPING')
    assert.equal((await change({...promoted,preview_only:true,inputs:{...inputs,openings:[]}})).error,'OPENINGS_REQUIRED')
    const unsafe=await run({...args,design_result:{model:'sample.glb',source:'recipe.txt',engineering:promoted}})
    assert.equal(unsafe.error,'USE_PREVIEWED_REBUILD')
    const record=ok(await r.call('i2p_record',{...scope(concept),action:'save',slot:'span',targets:['Shelf'],
      method:'geometry.even_openings',inputs:{divider_count:0,thickness_mm:18,span_mm:400},
      inputs_origin:{divider_count:'host_proposal',thickness_mm:'user_requirement',span_mm:'assumption'},
      criterion:{direction:'min',target_mm:300,tolerance_mm:0}}))
    assert.equal(record.record.assessment.status,'PASS')
    const trial=ok(await change({...promoted,preview_only:true}))
    assert.deepEqual(trial.changes.promotion.invalidated_slots,['span'])
    assert.deepEqual(trial.changes.promotion.mapping,promoted.promote)
    const next=ok(await change({...promoted,preview_sha256:trial.preview_sha256}))
    assert.equal(next.project_id,concept.project_id)
    assert.match(concept.reference_sha256,/^[a-f0-9]{64}$/)
    assert.equal(next.reference_sha256,concept.reference_sha256)
    assert.equal(next.fabrication.scope,'PROFILE_ASSEMBLY')
    const handover=ok(await run({...scope(next),reply:'summary'}))
    assert.deepEqual(handover.required_checks.span.targets,['H'])
    assert.ok(handover.blockers.some(b=>b.slot==='span'&&b.metric==='STALE_RECORD'))
    const past=ok(await run({...scope(next),reply:'revision 1'})).prior
    assert.equal(past.fabrication.scope,'PROFILE_PROPOSAL')
    assert.equal(past.revision_sha256,concept.revision_sha256)
    const note={kind:'measurement',id:'trial',target:'H',value:17.6,unit:'mm',source:'sample',batch:'Batch-3',text:'Check thickness',field:'thickness_mm'}
    const combined={changes:{},notes:[note],fabrication:{...fabrication,measured_stock:{
      H:{actual_mm:17.6,nominal_mm:18,unit:'mm',source:'sample',batch:'Batch-3'}}}}
    for(const extra of [{preview_only:true},{}])
      assert.equal((await run({...scope(next),request_id:'batch',rebuild:{...combined,...extra}})).error,'UNSUPPORTED_MEASURED_STOCK')
    assert.equal(ok(await run({project_id:next.project_id,reply:'summary'})).revision,next.revision)
    assert.equal(handover.notes[0].target,'H')
    const held=ok(await run({...scope(next),request_id:'measure',rebuild:{changes:{},notes:[note]}}))
    assert.equal(held.feedback[0].state,'REBUILD_REQUIRED')
    assert.equal(held.fabrication.thickness_mm,18)
    assert.equal(JSON.parse(readFileSync(held.source)).parts.H.size_mm[2],18)
    assert.ok(ok(await run({...scope(held),handoff:{action:'verify'}})).blockers.some(b=>b.metric==='MEASUREMENT_NOT_APPLIED'))
    const prior=ok(await run({...scope(held),request_id:'restore-concept',restore_revision:concept.revision}))
    const reopened=ok(await run({project_id:prior.project_id,reply:'summary'}))
    assert.deepEqual(reopened.required_checks.span.targets,['Shelf'])
    assert.ok(reopened.notes.every(n=>n.target==='Shelf'&&!n.missing_target))
  }
  const renamed=Object.fromEntries(Object.keys(panels).map((id,i)=>[id,'M'+(i+1)]))
  const alternate=profileAssembly({panels:Object.fromEntries(Object.entries(panels).reverse().map(([k,p])=>[renamed[k],p])),
    joints:Object.fromEntries(Object.values(joints).reverse().map((j,i)=>['K'+i,{...j,face:renamed[j.face],edge:renamed[j.edge]}])),
    mounts:{Hole:{...inputs.mounts.M,part:renamed.P}},openings:[{...openings[0],left:renamed.A,right:renamed.B,bottom:renamed.H,top:renamed.T,id:'Space'}],
    sequence:inputs.sequence.map(k=>renamed[k])},fabrication)
  assert.deepEqual(alternate.cells[0].args,stage.cells[0].args)
  assert.deepEqual(alternate.interfaces.map(i=>i.point_mm).sort(),stage.interfaces.map(i=>i.point_mm).sort())
  const v=await start(setup)
  writeFileSync(join(v.folder,'design','panels.json'),JSON.stringify(setup))
  const invalidSource=await run({...scope(v),request_id:'source-pin',design_result:{
    source:'source.json',model:'stock.glb',engineering:{recipe_name:'panels.json',sha256:'0'.repeat(64)}}})
  assert.equal(invalidSource.error,'PROJECT_DIGEST_MISMATCH')
  const data=v=>JSON.parse(readFileSync(v.source))
  const screws=structuredClone(inputs)
  for(const j of Object.values(screws.joints))j.hardware='S'
  screws.sequence=['A','H','T','B','P']
  for(const id of ['H','T'])screws.panels[id].outline_mm=[[0,0],[590,0],[590,300],[0,300]]
  screws.panels.B.outline_mm=[[0,0],[300,0],[300,318],[0,318]]
  for(const j of Object.values(screws.joints))if(j.edge==='B'){j.edge=j.face;j.face='B';j.side=-1}
  const screwPlan={...fabrication,hardware:{S:fabrication.hardware.S}}
  delete screwPlan.bonding
  assert.equal(profileAssembly(screws,screwPlan).interfaces.length,12)
  assert.throws(()=>profileAssembly(inputs,{...fabrication,bonding:undefined}),/BONDING_REQUIRED/)
  const floating=structuredClone(inputs)
  for(const p of Object.values(floating.panels)){
    if(p.normal==='Z')p.offset_mm+=100
    else p.outline_mm=p.outline_mm.map(([x,y])=>[x,y+100])
  }
  const unsupported=await run({...scope(await start({method:setup.method,inputs,fabrication})),request_id:'float',rebuild:{inputs:floating,fabrication,preview_only:true}})
  assert.equal(unsupported.error,'FLOOR_SUPPORT_SCOPE')
  const original=data(v)
  assert.equal(original.ir.floor.result.status,'WITHIN_ASSUMPTIONS')
  assert.equal(v.openings[0].span,547)
  assert.equal(v.interfaces.length,12)
  assert.equal(v.assembly_path.tools.length,4)
  assert.equal(v.assembly_path.steps.flatMap(s=>s.joints).length,12)
  assert.equal(v.supply.links.S,selection.screw)
  assert.deepEqual(v.supply.lot_thickness_mm,[17.8,18.1])
  assert.throws(()=>adaptOpening(original,{opening:'C',increase_mm:25}),/PROTECTED_DESIGN_CHANGED/)
  assert.equal((await run({...scope(v),request_id:'noPreview',rebuild:{adapt:goal}})).error,'PREVIEW_REQUIRED')
  const draft={...scope(v),request_id:'trial',rebuild:{changes:{},selection:{...selection,dowels:['HETTICH_9290706']}}}
  const preview=ok(await run({...draft,rebuild:{...draft.rebuild,preview_only:true}}))
  assert.equal(preview.supply.links.D,'HETTICH_9290706')
  assert.match(preview.preview_sha256,/^[a-f0-9]{64}$/)
  const tampered=await run({...draft,rebuild:{...draft.rebuild,selection,preview_sha256:preview.preview_sha256}})
  assert.equal(tampered.error,'PREVIEW_CHANGED')
  const wrongMaterial={...fabrication,material:'TEST'}
  const mismatch=await run({...draft,rebuild:{changes:{},fabrication:wrongMaterial}})
  assert.equal(mismatch.error,'REFRESH_MATERIAL_BASIS')
  const bad=await run({...draft,rebuild:{changes:{},selection:{...selection,driver_mm:[4,20]}}})
  assert.equal(bad.error,'PROCESS_LIMITS_REQUIRED')
  assert.equal(original.parts.P.drills[0].head,8)
  const delivery=async v=>{
    const {ticket,sha256,pages}=ok(await r.call('i2p_artifact',{...scope(v),request_id:'doc'+v.revision,method:'drawing.pdf',inputs:{scope:'PROFILE_ASSEMBLY'}}))
    const k=[v.project_id,v.revision,v.revision_sha256,ticket,sha256].join('/')
    const link=url+'download/'+k
    assert.equal((await fetch(link)).status,409)
    const preview=await (await fetch(url+'preview/'+k)).json()
    assert.equal(preview.pages.length,pages)
    ok(await post('confirm',{...scope(v),request_id:'accept'+v.revision,handoff:{action:'confirm',ticket,sha256,approved:true}}))
    const bytes=Buffer.from(await (await fetch(link)).arrayBuffer())
    assert.throws(()=>readFileSync(join(v.model,'..','case.pdf')), {code:'ENOENT'})
    writeFileSync(join(dir,'profile-R'+v.revision+'.pdf'),bytes)
    return {link,bytes}
  }
  const {link,bytes}=await delivery(v)
  const reject=async(changes,code)=>{
    const result=await run({...scope(v),request_id:'invalid',rebuild:{changes}})
    assert.equal(result.ok,false)
    assert.match(result.error,code)
  }
  await reject({joints:{HA45:{along_mm:225}}},/BORE_CONFLICT/)
  await reject({panels:{P:{outline_mm:panels.P.outline_mm.map(([x,y])=>[x,y===330?340:y])}}},/PROTECTED_DESIGN_CHANGED/)
  await reject({openings:[{...openings[0],front_mm:200}]},/MISSING_CELL_SURFACE/)
  const invalid=await post('draft',{...scope(v),rebuild:{changes:{},fabrication:{...fabrication,push_N:10000}}})
  assert.equal(invalid.status,'FAIL')
  assert.ok(invalid.blockers.some(b=>b.metric==='FLOOR_EQUILIBRIUM'))
  assert.equal((await send('apply',{project_id:v.project_id,preview_sha256:invalid.preview_sha256})).status,409)
  assert.equal((await fetch(link)).status,200)
  const v2=await edit(v,{rebuild:{changes:{panels:{B:{offset_mm:550}}}}})
  assert.equal((await fetch(link)).status,409)
  const after=data(v2)
  assert.equal(v2.openings[0].span,507)
  assert.ok(v2.openings[0].deflection_mm<v.openings[0].deflection_mm)
  assert.equal(after.parts.T.drills.find(h=>h.id==='TB45').x,559)
  assert.deepEqual(original.parts.P,after.parts.P)
  assert.notDeepEqual(original.ir.floor.result.center_of_mass_mm,after.ir.floor.result.center_of_mass_mm)
  const next=await delivery(v2)
  const {auditBook}=await import(new URL('native/read-book.mjs',root))
  await assert.rejects(auditBook(bytes,{mark:'测试复核，禁止下料  mm',revision:1,assembly:after.assembly,delta:original.delta},null,false),/MISSING_PAGE_CONTENT|PROFILE_/)
  const restored=await edit(v2,{restore_revision:1})
  assert.deepEqual(data(restored).assembly,original.assembly)
  assert.equal((await fetch(next.link)).status,409)
  console.log('Profile assembly, paired machining, clearance, locked profile, floor, stale PDF and recovery passed')
}
