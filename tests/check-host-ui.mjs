// Real browser and workspace, isolated scripted input. No commercial account or user decisions.
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {createSession} from '../src/agent/session.mjs'
import {runMessageUiChecks} from './workspace-ui-messages.mjs'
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
    allowProposals:true,destination:'Fixture',cost:'Offline',current:()=>true,authenticate:p=>p===local,
    async submit(ref){
      dispatches++
      const {request_id,selection_context,purpose}=await caller.call('resolve_workspace_request',{ref})
      assert.equal(selection_context.part_id,'B')
      const owner=randomUUID()
      const receipt=(status,extra)=>caller.call('workspace_receipt',{status,project_id,request_id,owner,...extra})
      const {item:{claim_generation}}=await receipt('RECEIVED')
      if(purpose==='CMF'){
        const a={project_id,request_id,owner,claim_generation}
        await assert.rejects(caller.call('cmf_context',{...a,owner:randomUUID()}),/CLAIM_REQUIRED/)
        const {basis_ref,parts}=await caller.call('cmf_context',a)
        assert.deepEqual(parts.map(p=>p.id),['B'])
        const defaultOption={part_ids:['B'],reason:'Proposal',source:'proposal',assumptions:'no image',preserve:'size',verify:'sample'}
        const options=['#ff00ff','#55ddff','#005522'].map(color_hex=>({...defaultOption,cmf:{color_hex}}))
        const save=extra=>caller.call('propose_cmf',{...a,basis_ref,proposal_id:request_id,answer_text:'Choices ready',options,...extra})
        await assert.rejects(save({basis_ref:'stale'}),/STALE_CMF_OPTIONS/)
        await assert.rejects(save({options:[{...options[0],part_ids:['C']}]}),/OUTSIDE_SELECTION/)
        await assert.rejects(save({options:[{...options[0],source:'image_estimate'}]}),/INVALID_COLOR_SOURCE/)
        assert.equal((await save()).design_changed,false)
        assert.equal((await save()).replayed,true)
        return {state:'ACCEPTED'}
      }
      assert.equal(purpose,'CONSULTATION')
      await gate
      await receipt('ANSWERED',{claim_generation,answer_text:'Read-only answer',clarification_options:['Clarify selection']})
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
  await page.locator('.mat .cmf-actions button').first().click()
  await page.fill('#cmd','')
  await page.click('#requestMode')
  await page.getByText('Clarify selection',{exact:true}).last().click()
  assert.equal(await page.inputValue('#cmd'),'Clarify selection')
  assert.equal(dispatches,1)
  await page.fill('#cmd','Clarify selection and explain')
  await page.press('#cmd','Enter')
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().workspace_messages[1]?.status==='DONE')
  const [originalQuestion,followUp]=(await snapshot()).state.workspace_messages
  assert.equal(followUp.parent_request_id,originalQuestion.request_id)
  assert.notEqual(followUp.request_id,originalQuestion.request_id)
  assert.equal(followUp.message,'Clarify selection and explain')
  await page.click('#title')
  await action(/比较 CMF|Compare CMF/)
  await page.fill('#cmd','Three suggestions')
  await page.press('#cmd','Enter')
  await page.locator('.mat .proposal').nth(2).waitFor()
  assert.equal(dispatches,3)
  const sample=async label=>{
    const points=await page.evaluate(async()=>{
      const w=window.__I2P_WORKSPACE__
      w.setViewImmediate(0,.55,1)
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      return [0,60].map(x=>w.projectWorldToClient([x+10,7,4.5]))
    })
    const image=await page.screenshot(process.env.I2P_CMF_SHOTS?{path:join(process.env.I2P_CMF_SHOTS,label+'.png')}:{})
    return page.evaluate(async({src,points})=>{
      const img=new Image()
      img.src=src
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=img.width;canvas.height=img.height
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0)
      return points.map(({clientX:x,clientY:y})=>Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3))
    },{src:'data:image/png;base64,'+image.toString('base64'),points})
  }
  const original=await sample('original')
  await page.locator('.mat .proposal').first().click()
  const trial=await sample('trial')
  console.log({original,trial})
  assert.deepEqual(trial[0],original[0])
  assert.notDeepEqual(trial[1],original[1])
  assert.equal(await color.inputValue(),'#ff00ff')
  assert.equal((await snapshot()).draft_seq,2)
  await page.locator('.mat .primary').click()
  await page.click('#decision .primary')
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.B.color_hex.toLowerCase()==='#ff00ff')
  assert.equal((await snapshot()).draft_seq,3)
  await page.waitForFunction(()=>!document.querySelector('#decision').open)
  const applied=await sample('applied')
  assert.deepEqual(trial,applied)
  await page.locator('.mat summary').filter({hasText:/制造工艺/}).click()
  await page.locator('input[list=processes]').fill('cnc_machining')
  await page.getByText('核对工艺',{exact:true}).click()
  // Hold the first recheck's mesh readback until the user clicks undo.
  const meshReady=Promise.withResolvers(),resumeMesh=Promise.withResolvers()
  let holdMesh=false,readingChecks=false,earlyUndo=false,firstCheck=true
  await page.route('**/mesh',async route=>{
    if(!holdMesh)return route.fallback()
    holdMesh=false
    const response=await route.fetch()
    readingChecks=true
    meshReady.resolve()
    await resumeMesh.promise
    await route.fulfill({response})
    readingChecks=false
  })
  page.on('request',request=>{
    if(firstCheck&&request.url().endsWith('/recheck')){holdMesh=true;firstCheck=false}
    if(request.url().endsWith('/local-edit')&&readingChecks)earlyUndo=true
  })
  const rechecked=page.waitForResponse('**/recheck')
  await page.click('#decision .primary')
  const checks=await (await rechecked).json()
  console.log(checks)
  assert.equal(checks.geometry,'PASS')
  assert.equal(checks.results[0].part_id,'B')
  assert.equal(checks.results[0].process_id,'cnc_machining')
  await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getDraftMeta().draft_seq===4)
  await Promise.race([meshReady.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('missing recheck mesh')),18000).unref())])
  await page.click('#edit')
  const restored=page.waitForResponse('**/recheck')
  await page.locator('#undoActions button').filter({hasText:/撤销工艺/}).click()
  resumeMesh.resolve()
  const afterUndo=await (await restored).json()
  assert.equal(earlyUndo,false)
  console.log({afterUndo})
  assert.equal(afterUndo.geometry,'PASS')
  assert.notEqual(afterUndo.results[0].process_id,'cnc_machining')
  assert.equal((await snapshot()).draft_seq,5)
  const uiMessages=await runMessageUiChecks({browser,local,workspace_url,project_id,shotsDir:process.env.I2P_CMF_SHOTS})
  console.log(JSON.stringify({fixture:'offline',browser:browser.version(),meshRequests,dispatches,keyboard:'B',trial:'#440011',draft_seq:5,uiMessages}))
}finally{
  await browser?.close();await host?.close();await local.close()
  await rm(dir,{recursive:true,force:true,maxRetries:4})
}
