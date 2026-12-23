// Fabrication values below are synthetic. Do not use this fixture to specify stock or fit.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

export async function profileTest({dir,start,edit,run,scope,ok,url,post,send,r,root}){
  const fabrication={scope:'PROFILE_ASSEMBLY',code:'TEST-FREE',date:'2026-12-23',thickness_mm:18,cut_tol_mm:.2,tol_mm:.03,min_web_mm:1,
    material:'TEST',process:'CUT',grain:'U',finish:'TEST',fixture:'TEST',tool:'TEST',bonding:'TEST',inspection:'TEST',conditions:'TEST ONLY',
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
  const setup={method:'profile.design',inputs,fabrication,locks:['outline:P','opening:C','width_mm']}
  const v=await start(setup)
  writeFileSync(join(v.folder,'design','panels.json'),JSON.stringify(setup))
  const invalidSource=await run({...scope(v),request_id:'source-pin',design_result:{
    source:'source.json',model:'stock.glb',engineering:{recipe_name:'panels.json',sha256:'0'.repeat(64)}}})
  assert.equal(invalidSource.error,'PROJECT_DIGEST_MISMATCH')
  const data=v=>JSON.parse(readFileSync(v.source))
  const original=data(v)
  assert.equal(original.ir.floor.result.status,'WITHIN_ASSUMPTIONS')
  assert.equal(v.openings[0].span,547)
  assert.equal(v.interfaces.length,12)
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
    assert.deepEqual(bytes,readFileSync(join(v.model,'..','case.pdf')))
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
  await assert.rejects(auditBook(bytes,{revision:1,assembly:after.assembly,delta:original.delta},null,false),/MISSING_PAGE_CONTENT|PROFILE_/)
  const restored=await edit(v2,{restore_revision:1})
  assert.deepEqual(data(restored).assembly,original.assembly)
  assert.equal((await fetch(next.link)).status,409)
  console.log('Profile assembly, paired machining, clearance, locked profile, floor, stale PDF and recovery passed')
}
