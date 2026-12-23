// Synthetic limits and labels exercise the pipeline only. No real stock qualification.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
export async function caseworkTest({dir,start,edit,ok,run,scope,url,post,send,r,root,readHead}){
  const inputs={width_mm:720,height_mm:900,depth_mm:300,thickness_mm:18,sides:2,top:true,bottom:true,dividers:2,band_mm:0,back_mm:0,material:'SYNTH-18',density_kg_m3:680,load_N:45,elastic_modulus_MPa:4200,deflection_limit_mm:3}
  const fabrication={scope:'OPEN_CASEWORK',code:'TEST-03',date:'2026-12-23',stock_mm:[2420,1200],pinMaterial:'TEST-PIN',pin_mm:6,side_depth_mm:10,end_depth_mm:20,radial_mm:.18,bottom_mm:1,tol_mm:.05,cut_tol_mm:.2,min_web_mm:3,push_N:6,margin:1.5,friction:.3,allow_MPa:5,end_rating_N:80,rack_N:20,
    basis:{stock:'TEST STOCK',hardware:'TEST FIT',stability:'TEST FRAME',strength:'TEST BENDING'},finish:'TEST SEAL',grain:'LONG',process:'CNC',tool:'CALIPER + GAUGE',bonding:'TEST ONLY 24H',fixture:'JIG-001',inspection:'ALL PARTS',failure:'REJECT AND RECHECK',conditions:'TEST ONLY'}
  await continuity({start,run,ok,scope,post,inputs,fabrication,dir})
  const setup={method:'panel.analyze',inputs,fabrication,protected:['S01']}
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
  const narrow=await save(init,{changes:{width_mm:900}})
  assert.equal(span(narrow),864)
  const levels=narrow.levels_mm.slice()
  levels[1]=+(levels[1]+20).toFixed(3)
  const raised=await save(narrow,{changes:{},fabrication:{...fabrication,levels_mm:levels}})
  assert.ok(Math.abs(raised.clear_heights_mm[1]-262.667)<.002)
  const measured={actual_mm:17.6,nominal_mm:18,batch:'A1',source:'trial',unit:'mm'}
  const stock=async(v,map)=>save(v,{changes:{},fabrication:{...v.fabrication,measured_stock:map}})
  for(const id of ['S01','S02']){
    const one=await stock(await start({method:init.method,inputs:narrow.inputs,fabrication}),{[id]:measured})
    assert.equal(span(one),864.4)
    assert.equal(get(one).parts.H01.origin_mm[0],id==='S01'?17.6:18)
  }
  const both=await stock(raised,{S01:measured,S02:measured})
  const received=await stock(both,{S01:{...measured,batch:'B1'},S02:measured})
  assert.notEqual(both.revision_sha256,received.revision_sha256)
  assert.ok(Math.abs(span(received)-864.8)<1e-6)
  assert.equal(get(received).parts.H01.size_mm[1],18)
  const trial=ok(await write(received,{changes:{width_mm:901},preview_only:true}))
  assert.ok(Math.abs(trial.changes.after.spans.H01.span_mm-865.8)<.001)
  assert.equal((await write(received,{changes:{thickness_mm:17.6}})).ok,false)
  const request={...scope(received),request_id:'undo'}
  const undo_revision=raised.revision
  const preview=ok(await run({...request,rebuild:{undo_revision,preview_only:true}}))
  const back=ok(await run({...request,rebuild:{undo_revision,preview_sha256:preview.preview_sha256}}))
  assert.equal(back.inputs.width_mm,900)
  assert.deepEqual(back.clear_heights_mm,narrow.clear_heights_mm)
  assert.deepEqual(back.fabrication.measured_stock,received.fabrication.measured_stock)
  assert.deepEqual(get(back).parts.S01.origin_mm,[0,0,0])
  assert.equal(get(back).parts.S02.origin_mm[0],882.4)
  assert.equal(get(back).parts.H01.size_mm[1],18)
  const pdf=ok(await post('prepare',scope(back)))
  assert.equal(pdf.pages,13)
  const decision=await save(back,{changes:{},fabrication:{...back.fabrication,levels_mm:[217,565]},
    notes:[{id:'new',target:'model',kind:'decision',text:'Keep the new clearance',depends_on:raised.revision}]})
  assert.match((await write(decision,{undo_revision,preview_only:true})).error,/UNDO_DECISION_CONFLICT/)
  assert.ok(Math.abs(decision.clear_heights_mm[1]-330)<.001)
  assert.equal(200+330+200-decision.clear_heights_mm.reduce((a,b)=>a+b),2)
  assert.equal((await run({...scope(back),reply:'summary'})).error,'STALE_REVISION')
  console.log(JSON.stringify({mixed:back.clear_heights_mm,width:span(back),side:back.fabrication.measured_stock,trial:trial.changes.after.spans.H01,revision:back.revision}))
}
