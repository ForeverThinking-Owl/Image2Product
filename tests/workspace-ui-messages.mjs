// Real-Chromium regression checks for V120-C1 (fast multi-reply notices,
// deduplication, answer_version, history suppression, project isolation) and
// V120-C2 (expiry/reconcile/reauthorize status priority without refresh).
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

export async function runMessageUiChecks({browser,local,workspace_url,project_id,shotsDir}){
  const origin=new URL(workspace_url).origin
  const baseState=async()=>{
    const r=await fetch(new URL('state',workspace_url),{method:'POST',headers:{origin},body:JSON.stringify({project_id})})
    const j=await r.json()
    assert.ok(j.ok,j.error)
    return j
  }
  const initial=await baseState()
  const baseCtx={project_id,candidate_id:initial.active_candidate_full.candidate_id,
    draft_seq:initial.draft_seq,draft_digest:initial.draft_digest,revision:0,revision_sha256:'',scope:'product',intent:'consultation'}

  // Shared helper to clone state with synthetic workspace_messages
  const withMessages=(base,msgs,bump)=>({
    ...base,
    stamp:base.stamp+'-c12-'+bump,
    state:{...base.state,workspace_messages:msgs}
  })

  const makeMsg=(id,extra={})=>({
    request_id:id,
    message:'Request '+id.slice(0,4),
    status:'SAVED',
    bound:true,
    selection_context:baseCtx,
    ...extra
  })

  const page=await browser.newPage({viewport:{width:1200,height:820},locale:'zh-CN'})
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))

  const {project_id:project2}=await local.call('start_product',{brief:'Project Two Isolation'})
  await local.call('create_candidate',{project_id:project2,candidate_id:'p2',request_id:randomUUID(),label:'P2',
    parameters:{parts_spec:[{id:'Z',shape:'box',size_mm:[18,12,8],origin_mm:[0,0,0]}]}})

  let currentPayload=withMessages(initial,[],0)
  let holdState=false
  const held=[]

  await page.route('**/stamp',r=>r.fulfill({json:{ok:true,stamp:currentPayload.stamp}}))
  await page.route('**/state',async r=>{
    if(holdState){
      await new Promise(resolve=>held.push(resolve))
    }
    await r.fulfill({json:currentPayload})
  })
  const pushUpdate=async(msgs,bump)=>{
    currentPayload=withMessages(initial,msgs,bump)
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  }
  const releaseAll=()=>{while(held.length)held.shift()()}

  try{
    // --- C1 Case 1: empty inbox -> hold state -> complete 2 different requests -> release once ---
    await page.goto(workspace_url)
    await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getState()?.workspace_messages?.length===0)
    const r1=randomUUID(),r2=randomUUID()
    holdState=true
    currentPayload=withMessages(initial,[
      makeMsg(r1,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'First fast answer',answer_version:1}),
      makeMsg(r2,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Second fast answer',answer_version:1})
    ],1)
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
    await page.waitForTimeout(150)
    holdState=false
    releaseAll()

    await page.waitForFunction(()=>document.querySelector('#requestMode')?.textContent?.includes('查看答复 2'))
    const tipBatch1=await page.innerText('#tip')
    assert.match(tipBatch1,/2/)
    assert.match(tipBatch1,/First fast answer/)
    assert.match(tipBatch1,/Second fast answer/)

    // Both replies individually accessible via #requestMode -> next reply button
    await page.click('#requestMode')
    await page.waitForFunction(()=>document.querySelector('#decision')?.open)
    assert.match(await page.innerText('#decisionText'),/First fast answer/)
    assert.match(await page.innerText('#decisionText'),/宿主已答复/)
    await page.locator('#decisionActions button').filter({hasText:/下一条答复 \(1\)/}).click()
    assert.match(await page.innerText('#decisionText'),/Second fast answer/)
    await page.locator('#decisionActions button').filter({hasText:/关闭/}).click()
    await page.waitForFunction(()=>!document.querySelector('#requestMode')?.textContent?.includes('查看答复'))

    // Replay identical state -> zero duplicate notices or toast
    await page.evaluate(()=>document.querySelector('#tip').hidden=true)
    await pushUpdate(currentPayload.state.workspace_messages,2)
    await page.waitForTimeout(250)
    assert.ok(!((await page.innerText('#requestMode')).includes('查看答复')))

    // --- C1 Case 2: 2 pending requests visible -> complete both together ---
    const p1=randomUUID(),p2=randomUUID()
    await pushUpdate([
      ...currentPayload.state.workspace_messages,
      makeMsg(p1,{status:'PROCESSING',progress_text:'analyzing A'}),
      makeMsg(p2,{status:'PROCESSING',progress_text:'analyzing B'})
    ],3)
    await page.waitForFunction(id=>window.__I2P_WORKSPACE__?.getState()?.workspace_messages?.some(m=>m.request_id===id),p2)
    await pushUpdate([
      makeMsg(r1,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'First fast answer',answer_version:1}),
      makeMsg(r2,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Second fast answer',answer_version:1}),
      makeMsg(p1,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Pending A answered',answer_version:1}),
      makeMsg(p2,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Pending B answered',answer_version:1})
    ],4)
    await page.waitForFunction(()=>document.querySelector('#requestMode')?.textContent?.includes('查看答复 2'))
    await page.click('#requestMode')
    assert.match(await page.innerText('#decisionText'),/Pending A answered/)
    await page.locator('#decisionActions button').filter({hasText:/下一条答复 \(1\)/}).click()
    assert.match(await page.innerText('#decisionText'),/Pending B answered/)
    await page.locator('#decisionActions button').filter({hasText:/关闭/}).click()

    // --- C1 Case 3: identical answer_text with newer answer_version (v2) MUST notify ---
    await pushUpdate([
      makeMsg(p1,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Pending A answered',answer_version:2})
    ],5)
    await page.waitForFunction(()=>document.querySelector('#requestMode')?.textContent?.includes('查看答复 1'))
    await page.click('#requestMode')
    assert.match(await page.innerText('#decisionTitle'),/v2/)
    await page.locator('#decisionActions button').filter({hasText:/关闭/}).click()

    // Out-of-order older version (v1) after v2 MUST be ignored
    await pushUpdate([
      makeMsg(p1,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Pending A answered',answer_version:1})
    ],6)
    await page.waitForTimeout(250)
    assert.ok(!((await page.innerText('#requestMode')).includes('查看答复')))

    // --- C2 Case 1: PROCESSING with progress -> CLAIM_EXPIRED / RECONCILE silently ---
    await page.fill('#cmd','Keep my unsent draft')
    const expId=randomUUID()
    await pushUpdate([
      makeMsg(expId,{status:'PROCESSING',progress_text:'working on plate'})
    ],7)
    await page.waitForFunction(()=>document.querySelector('#requestMode')?.textContent?.includes('处理中'))

    // Transition silently with NO user action or refresh
    await pushUpdate([
      makeMsg(expId,{status:'PROCESSING',progress_text:'working on plate',delivery_reason:'CLAIM_EXPIRED',next_action:'RECONCILE'})
    ],8)
    await page.waitForFunction(()=>{
      const t=document.querySelector('#requestMode')?.textContent??''
      return t.includes('接单已过期')&&!t.includes('处理中')
    })
    assert.equal(await page.inputValue('#cmd'),'Keep my unsent draft')
    if(shotsDir)await page.screenshot({path:shotsDir+'/c2-claim-expired.png'})

    // Clicking title menu exposes direct safe reconcile / cancel actions (never auto-resend)
    await page.click('#title')
    const expRow=page.locator('#menu .item').filter({hasText:/接单已过期/}).first()
    const rowText=await expRow.innerText()
    assert.match(rowText,/CLAIM_EXPIRED/)
    assert.match(rowText,/RECONCILE/)
    assert.match(rowText,/勿重复提交/)
    await expRow.click()
    await page.waitForFunction(()=>document.querySelector('#decision')?.open)
    assert.match(await page.innerText('#decisionTitle'),/接单已过期/)
    assert.equal(await page.locator('#decisionActions button').filter({hasText:/核对写入/}).count(),1)
    assert.equal(await page.locator('#decisionActions button').filter({hasText:/取消未写入请求/}).count(),1)
    await page.locator('#decisionActions button').filter({hasText:/关闭/}).click()

    // --- C2 Case 2: REFERENCE_EXPIRED, WAIT_FOR_IDLE, REAUTHORIZE, local SAVED ---
    const cases=[
      [makeMsg(randomUUID(),{status:'SAVED',delivery:'BLOCKED',delivery_reason:'REFERENCE_EXPIRED',next_action:'RECONCILE'}),/引用已过期/],
      [makeMsg(randomUUID(),{status:'SAVED',delivery:'BLOCKED',delivery_reason:'WAIT_IDLE',next_action:'WAIT_FOR_IDLE'}),/宿主忙，等待空闲/],
      [makeMsg(randomUUID(),{status:'SAVED',delivery:'BLOCKED',delivery_reason:'AUTHORIZATION_LOST',next_action:'REAUTHORIZE'}),/授权已失效/],
      [makeMsg(randomUUID(),{status:'SAVED',delivery:undefined,bound:false}),/已保存到本机，等待宿主读取/]
    ]
    let bump=9
    for(const [msg,re] of cases){
      await pushUpdate([msg],bump++)
      await page.waitForFunction(pat=>new RegExp(pat).test(document.querySelector('#requestMode')?.textContent??''),re.source)
    }

    // --- C1 Case 3b (R counterexample): unread v2 then delayed v1 with DIFFERENT text ---
    // Verify BOTH entry points (title menu AND #requestMode reply button) retain v2.
    for(const entry of ['menu','button']){
      const vid=randomUUID()
      await pushUpdate([makeMsg(vid,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Latest v2 answer',answer_version:2})],bump++)
      await page.waitForFunction(()=>document.querySelector('#requestMode')?.textContent?.includes('查看答复 1'))
      await pushUpdate([makeMsg(vid,{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Stale v1 answer',answer_version:1})],bump++)
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getState()?.workspace_messages?.some(m=>m.answer_text==='Latest v2 answer'))
      if(entry==='menu'){
        await page.click('#title')
        const row=page.locator('#menu .item').filter({hasText:/查看答复/}).first()
        await row.click()
      }else{
        await page.click('#requestMode')
      }
      await page.waitForFunction(()=>document.querySelector('#decision')?.open)
      assert.match(await page.innerText('#decisionTitle'),/v2/)
      assert.match(await page.innerText('#decisionText'),/Latest v2 answer/)
      assert.ok(!(await page.innerText('#decisionText')).includes('Stale v1 answer'))
      await page.locator('#decisionActions button').filter({hasText:/关闭/}).click()
      await page.waitForFunction(()=>!document.querySelector('#requestMode')?.textContent?.includes('查看答复'))
    }

    // --- C2 Case 3 (R counterexample): quiet expiry during active color trial with dropped binding/seen ---
    await page.route('**/binding',async r=>{
      const body=r.request().postDataJSON?.()
      if(body?.action==='seen')return r.abort()
      return r.continue()
    })
    await page.fill('#cmd','Keep during trial')
    await page.click('#structure')
    await page.locator('#list [data-part-id=B]').click()
    await page.locator('.mat > details > summary').click()
    await page.locator('.mat input[type=color]').fill('#440011')
    const trialExpId=randomUUID()
    currentPayload=withMessages(initial,[makeMsg(trialExpId,{status:'PROCESSING',progress_text:'running trial'})],bump++)
    await page.waitForFunction(()=>document.querySelector('#requestMode')?.textContent?.includes('处理中'),null,{timeout:8000})
    // Now transition to CLAIM_EXPIRED/RECONCILE without any click, refresh, or visibilitychange
    currentPayload=withMessages(initial,[makeMsg(trialExpId,{status:'PROCESSING',progress_text:'running trial',delivery_reason:'CLAIM_EXPIRED',next_action:'RECONCILE'})],bump++)
    await page.waitForFunction(()=>{
      const t=document.querySelector('#requestMode')?.textContent??''
      return t.includes('接单已过期')&&!t.includes('处理中')
    },null,{timeout:8000})
    // And REFERENCE_EXPIRED/RECONCILE without any user event
    currentPayload=withMessages(initial,[makeMsg(trialExpId,{status:'SAVED',delivery:'BLOCKED',delivery_reason:'REFERENCE_EXPIRED',next_action:'RECONCILE'})],bump++)
    await page.waitForFunction(()=>document.querySelector('#requestMode')?.textContent?.includes('引用已过期'),null,{timeout:8000})
    assert.equal(await page.inputValue('#cmd'),'Keep during trial')
    assert.equal(await page.inputValue('.mat input[type=color]'),'#440011')
    assert.equal(await page.innerText('#selChip'),'B')
    // Clear trial color so subsequent actions are clean
    await page.locator('.mat input[type=color]').press('Escape')

    // --- C1 Case 4 (R counterexample): reply toast in project 1 must clear when switching to project 2 ---
    await page.unroute('**/stamp')
    await page.unroute('**/state')
    await page.route('**/stamp',r=>{
      const body=r.request().postDataJSON?.()
      if(body?.project_id===project2)return r.continue()
      return r.fulfill({json:{ok:true,stamp:currentPayload.stamp}})
    })
    await page.route('**/state',r=>{
      const body=r.request().postDataJSON?.()
      if(body?.project_id===project2)return r.continue()
      return r.fulfill({json:currentPayload})
    })
    await pushUpdate([makeMsg(randomUUID(),{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Project 1 secret reply',answer_version:1})],bump++)
    await page.waitForFunction(()=>document.querySelector('#tip')?.textContent?.includes('Project 1 secret reply'))
    await page.click('#title')
    await page.locator('#menu .item').filter({hasText:/Project Two/}).first().click()
    await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta()?.candidate_id==='p2')
    assert.equal(await page.locator('#tip').isHidden(),true)
    assert.equal((await page.innerText('#tip')).includes('Project 1 secret reply'),false)

    // --- C1 Case 5: Historical initial load must NOT flood notices or toast ---
    const histPage=await browser.newPage({viewport:{width:1200,height:820},locale:'zh-CN'})
    histPage.setDefaultTimeout(12000)
    const histMsgs=[
      makeMsg(randomUUID(),{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Old history 1',answer_version:1}),
      makeMsg(randomUUID(),{status:'DONE',outcome:'CONSULTATION_ANSWERED',answer_text:'Old history 2',answer_version:1})
    ]
    const histPayload=withMessages(initial,histMsgs,'hist')
    await histPage.route('**/stamp',r=>r.fulfill({json:{ok:true,stamp:histPayload.stamp}}))
    await histPage.route('**/state',r=>r.fulfill({json:histPayload}))
    await histPage.goto(workspace_url)
    await histPage.waitForFunction(()=>window.__I2P_WORKSPACE__?.getState()?.workspace_messages?.length===2)
    await histPage.waitForTimeout(200)
    assert.ok(!((await histPage.innerText('#requestMode')).includes('查看答复')))
    assert.equal(await histPage.locator('#tip').isHidden(),true)
    await histPage.close()

    assert.deepEqual(errors,[])
    return {
      c1_batch_empty:2,
      c1_batch_pending:2,
      c1_replay_duplicates:0,
      c1_version_bump:'v2',
      c1_out_of_order_ignored:true,
      c1_v2_retained_menu_and_button:true,
      c1_toast_cleared_on_project_switch:true,
      c1_history_flood:0,
      c2_claim_expired_auto_update:true,
      c2_trial_quiet_expiry_with_dropped_seen:true,
      c2_unsent_input_preserved:true,
      c2_statuses_verified:['CLAIM_EXPIRED/RECONCILE','REFERENCE_EXPIRED','WAIT_FOR_IDLE','REAUTHORIZE','LOCAL_SAVED']
    }
  }finally{
    await page.close()
  }
}
