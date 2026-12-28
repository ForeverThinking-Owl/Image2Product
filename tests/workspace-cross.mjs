import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'

export async function crossChecks({s,page,target,workspace_url,shot,requests}){
  const {project_id}=target
  page.setDefaultTimeout(10000)
  const meta=()=>page.evaluate(()=>window.__I2P_WORKSPACE__.getDraftMeta())
  const update=async patch=>{
    const {revision,revision_sha256,draft_seq,draft_digest}=await meta()
    const result=await s.call('update_parameter',{...target,request_id:randomUUID(),
      expected_revision:revision,expected_revision_sha256:revision_sha256,
      expected_draft_seq:draft_seq,expected_draft_digest:draft_digest,...patch})
    await page.waitForFunction(n=>window.__I2P_WORKSPACE__.getDraftMeta().draft_seq===n,result.draft_seq)
  }
  await page.route('**/state',r=>r.fulfill({status:409,json:{ok:false,error:'STATE_CHANGED'}}),{times:1})
  await page.route('**/mesh',r=>r.abort(),{times:1})
  await page.goto(workspace_url)
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta()?.candidate_id==='first')
  await page.click('#structure')
  const parts=page.locator('#list .item')
  for(const [i,width] of [[1,1.1],[0,1.3]]){
    const ready=Promise.withResolvers(),release=Promise.withResolvers()
    await page.route('**/mesh',async r=>{
      const response=await r.fetch()
      ready.resolve()
      await release.promise
      await r.fulfill({response})
    },{times:1})
    const done=update({changes:{width_scale:width}})
    await Promise.race([ready.promise,done])
    try{
      await parts.nth(i).click()
      await page.fill('#cmd','Finish selected')
    }finally{release.resolve()}
    await done
    const id=(await parts.nth(i).innerText()).split('\n')[0]
    assert.equal(await page.locator('#selChip').getAttribute('title'),id)
    assert.deepEqual(await page.evaluate(()=>window.__I2P_WORKSPACE__.getDiagnostics().selected_ids),[id])
    const sent=page.waitForRequest('**/chat')
    await page.press('#cmd','Enter')
    assert.equal((await sent).postDataJSON().selection_context.part_id,id)
    await page.waitForFunction(()=>!document.querySelector('#cmd').value)
    const inbox=await s.call('get_product_state',{project_id,detail_level:'inbox'})
    assert.equal(inbox.items.at(-1).selection_context.part_id,id)
  }
  await page.click('#edit')
  const height=page.locator('[data-key=height_scale]')
  await height.fill('1.75')
  await update({changes:{width_scale:1.2}})
  assert.equal(await height.inputValue(),'1.75')
  assert(await height.evaluate(el=>document.activeElement===el))
  await update({changes:{height_scale:1.4}})
  assert.equal(await height.inputValue(),'1.75')
  assert(await page.locator('#applyParams').isDisabled())
  await height.fill('1.4')
  await page.click('#ref')
  const count=()=>requests.filter(x=>x==='mesh').length
  const n=count()
  await s.call('ingest_multimodal_intent',{project_id,request_id:randomUUID(),
    images:[{path:resolve('src/workspace/assets/image2product.png')}]})
  await page.waitForSelector('#inner img')
  await shot('reference')
  await page.click('#ref')
  await page.click('.mat > details > summary')
  await page.locator('.choices input:not([disabled])').first().check()
  await update({local_op:{op:'set_appearance',target:{part_ids:['A','B']},color_hex:'#104433'}})
  await page.click('.mat > details > summary')
  await page.click('.mat > details > summary')
  assert.equal(await page.locator('.choices input:checked').count(),2)
  assert.equal(await page.inputValue('.mat input[type=color]'),'#104433')
  assert.equal(count(),n)
  await page.route('**/chat',async r=>{assert((await r.fetch()).ok());await r.abort()},{times:1})
  await page.fill('#cmd','Another change')
  await page.click('#go')
  await page.waitForFunction(()=>!document.querySelector('#go').disabled)
  await update({changes:{width_scale:1.5}})
  await page.click('#go')
  await page.waitForFunction(()=>!document.querySelector('#cmd').value)
  assert.equal((await s.call('get_product_state',{project_id,detail_level:'inbox'})).items.length,3)
  await shot('selection')
  // A new candidate with overlapping IDs must invalidate the old selection.
  await page.fill('#cmd','Keep my input')
  const next={project_id,candidate_id:'different'}
  const body={id:'B',shape:'box',size_mm:[91,41,2],material_id:'AL_6061_T6'}
  const floor_check_inputs={
    bodies:[{id:body.id,mass_kg:'0.02',center_of_mass_mm:['45.5','20.5','1']}],
    gravity_m_s2:'9.81',friction_coefficient:'0.3',min_tipping_margin_mm:'2',
    supports:[[0,0],[91,0],[91,41],[0,41]].map(([x,y],i)=>({
      id:'P'+i,part_id:body.id,point_mm:[String(x),String(y),'0']})),
    load_cases:[{id:'static',point_loads:[]}]
  }
  await s.call('create_candidate',{...next,request_id:randomUUID(),label:'Next',
    parameters:{parts_spec:[body],floor_check_inputs}})
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getDraftMeta().candidate_id==='different')
  assert.equal(await page.inputValue('#cmd'),'Keep my input')
  const sent=requests.filter(x=>x==='chat').length
  await page.press('#cmd','Enter')
  assert.equal(await page.innerText('#selChip'),'请重选')
  assert.equal(requests.filter(x=>x==='chat').length,sent)
  await page.fill('#cmd','')
  const current=await meta()
  await s.call('assign_material',{...next,request_id:randomUUID(),part_id:body.id,process_id:'sheet_metal',
    expected_draft_digest:current.draft_digest,expected_draft_seq:current.draft_seq,
    manufacturing_constraints:{sheet_thickness_mm:2,bends:[{inner_radius_mm:5,angle_deg:177}]}})
  await s.call('construct_geometry',{...next,request_id:randomUUID()})
  await s.call('run_engineering_check',{...next,scope:'engineering',request_id:randomUUID()})
  await page.click('#edit')
  await page.waitForFunction(()=>document.querySelector('#panel').innerText.includes('PASS_WITHIN_ASSUMPTIONS'))
  await shot('engineering-before')
  const prior=count()
  const dfm=await s.call('run_engineering_check',{...next,scope:'dfm',part_id:body.id,request_id:randomUUID()})
  assert.equal(dfm.dfm_report.overall_status,'FAIL')
  await page.waitForFunction(()=>document.querySelector('#panel').innerText.includes('FAIL'))
  const state=await page.evaluate(()=>window.__I2P_WORKSPACE__.getState())
  assert.equal(state.verification_status.active_candidate_engineering,'FAIL')
  assert.equal(state.dfm_evidence_records.length,dfm.saved_evidence_count)
  assert(state.pending_decisions.some(d=>d.kind==='DFM_RISK_MITIGATION_APPROVAL'))
  assert.equal(count(),prior)
  await shot('engineering-after')
  // No saved message text is required to replay a lost acknowledgment after reload.
  await page.reload()
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta().candidate_id==='different')
  const question='Which checks are pending?'
  await page.route('**/chat',async r=>{assert((await r.fetch()).ok());await r.abort()},{times:1})
  await page.fill('#cmd',question)
  await page.click('#go')
  await page.waitForFunction(()=>!document.querySelector('#go').disabled)
  assert(!await page.evaluate(q=>JSON.stringify(sessionStorage).includes(q),question))
  await page.reload()
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta().candidate_id==='different')
  const ask=async()=>{
    await page.fill('#cmd',question)
    await page.click('#go')
    await page.waitForFunction(()=>!document.querySelector('#cmd').value)
    const {items}=await s.call('get_product_state',{project_id,detail_level:'inbox'})
    return items.filter(m=>m.message===question)
  }
  const previous=await ask()
  assert.equal(previous.length,1)
  assert.equal(previous[0].purpose,'CONSULTATION')
  const repeat=await ask()
  assert.equal(repeat.length,2)
  assert.notEqual(repeat[0].request_id,repeat[1].request_id)
}
