// Real browser and workspace, isolated scripted input. No commercial account or user decisions.
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {createSession} from '../src/agent/session.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const dir=await mkdtemp(join(tmpdir(),'i2p-ui-'))
const env={...process.env,I2P_HOME:dir,I2P_RUNS_ROOT:join(dir,'data'),I2P_OFFLINE:'1'}
const local=await createSession({env})
let browser,host,caller,meshRequests=0,dispatches=0
try{
  const {project_id}=await local.call('start_product',{brief:'Isolated UI'})
  const target={project_id,candidate_id:'test'}
  const parts=ids=>ids.map((id,i)=>({id,shape:'box',size_mm:[20,14,9],origin_mm:[30*i,0,0]}))
  await local.call('create_candidate',{...target,request_id:randomUUID(),label:'Fixture',
    parameters:{parts_spec:parts(['A','B'])}})
  let release
  const gate=new Promise(done=>{release=done})
  host=await createSession({env,workspaceTrigger:{mode:'session',projectId:project_id,
    bindingId:randomUUID().replaceAll('-',''),epoch:1,userId:randomUUID(),deviceId:randomUUID(),sessionId:randomUUID(),
    destination:'Fixture',cost:'Offline',current:()=>true,authenticate:p=>p===local,
    async submit(ref){
      dispatches++
      const {request_id,selection_context,purpose}=await caller.call('resolve_workspace_request',{ref})
      assert.equal(purpose,'CONSULTATION')
      assert.equal(selection_context.part_id,'B')
      const owner=randomUUID()
      const receipt=(status,extra)=>caller.call('workspace_receipt',{status,project_id,request_id,owner,...extra})
      const {item:{claim_generation}}=await receipt('RECEIVED')
      await gate
      await receipt('ANSWERED',{claim_generation,answer_text:'Read-only answer'})
      return {state:'ACCEPTED'}
    }}})
  caller=host.connectWorkspace(local)
  const {workspace_url}=await host.call('open_living_workspace',{project_id})
  const snapshot=async()=>(await fetch(new URL('state',workspace_url),{method:'POST',
    headers:{origin:new URL(workspace_url).origin},body:JSON.stringify({project_id})})).json()
  const replace=async ids=>{
    const s=await snapshot()
    await local.call('update_parameter',{...target,request_id:randomUUID(),expected_revision:0,expected_revision_sha256:'',
      expected_draft_digest:s.draft_digest,expected_draft_seq:s.draft_seq,changes:{parts_spec:parts(ids)}})
  }
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
  const page=await browser.newPage({viewport:{width:1200,height:820},locale:'zh-CN'})
  page.setDefaultTimeout(18000)
  // Return a real mesh which became stale after it was computed.
  await page.route('**/mesh',async route=>{
    meshRequests++
    if(meshRequests>1)return route.continue()
    const response=await route.fetch()
    await replace(['A','B','C'])
    await route.fulfill({response})
  })
  await page.goto(workspace_url)
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getState()?.cmf_by_part?.C)
  assert.ok(meshRequests>=2)
  const action=async re=>page.locator('#menu .item').filter({hasText:re}).first().click()
  await page.click('#title')
  await action(/当前会话|Current session/)
  await page.locator('#decisionActions button').filter({hasText:/授权并绑定|Authorize/}).click()
  await page.waitForFunction(()=>!document.querySelector('#decision').open)
  await page.click('#structure')
  await page.locator('#list [data-part-id=B]').focus()
  await replace(['A','D','B','C'])
  await page.waitForSelector('#list [data-part-id=D]')
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.partId),'B')
  await page.keyboard.press('Enter')
  assert.equal(await page.innerText('#selChip'),'B')
  await page.click('#title')
  await action(/切换到选区咨询|Switch to ask/)
  await page.fill('#cmd','Question')
  await page.press('#cmd','Enter')
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().workspace_messages[0]?.status==='RECEIVED')
  await page.locator('.mat > details > summary').click()
  const color=page.locator('.mat input[type=color]')
  await color.fill('#440011')
  await page.fill('#cmd','Preserve')
  release()
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().workspace_messages[0]?.answer_text==='Read-only answer')
  assert.equal(await color.inputValue(),'#440011')
  assert.equal(await page.inputValue('#cmd'),'Preserve')
  assert.equal((await snapshot()).draft_seq,2)
  assert.equal(dispatches,1)
  console.log(JSON.stringify({fixture:'offline',browser:browser.version(),meshRequests,dispatches,keyboard:'B',trial:'#440011',draft_seq:2}))
}finally{
  await browser?.close();await host?.close();await local.close()
  await rm(dir,{recursive:true,force:true,maxRetries:4})
}
