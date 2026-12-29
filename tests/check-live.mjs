// Browser verification only. Use a host-supplied Playwright installation, never an active user profile.
import {createRequire} from 'node:module'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'
import {displayName,slogan} from '../scripts/brand.mjs'

const writer=process.argv[2]==='writer'
if(writer){
  const s=await createSession()
  process.on('message',async({tool,args})=>{
    try{
      const r=await s.call(tool,args)
      process.send({at:Date.now(),result:r})
    }catch(e){process.send({error:e.message})}
  })
}else await run()

function stats(data){
  const a=[...data].sort((a,b)=>a-b)
  return {n:a.length,median:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)}
}
async function checkBrand(page,lang){
  const brand=page.locator('.brand')
  assert.equal(await brand.locator('span').textContent(),displayName[lang])
  assert.equal(await brand.getAttribute('aria-label'),displayName[lang])
  assert.equal(await brand.getAttribute('title'),slogan[lang])
  const name=await page.locator('#productName').textContent()
  assert.equal(await page.title(),name===displayName[lang]?name:name+' · '+displayName[lang])
}
async function run(){
  const {chromium}=createRequire(import.meta.url)('playwright')
  const out=resolve(process.argv[2]),base=fs.mkdtempSync(join(tmpdir(),'i2p-live-'))
  fs.mkdirSync(out,{recursive:true})
  const env={...process.env,I2P_HOME:base,I2P_RUNS_ROOT:join(base,'store'),I2P_OFFLINE:'1'}
  const s=await createSession({env})
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
  const child=fork(import.meta.filename,['writer'],{env,windowsHide:true})
  const errors=[],log={browser:browser.version(),errors,latencies:[]}
  const save=()=>fs.writeFileSync(join(out,'metrics.json'),JSON.stringify(log,null,2))
  try{
    const {project_id}=await s.call('start_product',{brief:'Independent test'})
    const candidate_id='first',target={project_id,candidate_id}
    const spec={parts_spec:['A','B'].map((id,i)=>({id,role:'member',shape:'box',size_mm:[60,50,14],origin_mm:[70*i,0,0],cmf:{surface_pattern:'wood',color_hex:'#997755'}}))}
    await s.call('create_candidate',{...target,request_id:randomUUID(),label:'A',parameters:spec})
    const {workspace_url}=await s.call('open_living_workspace',{project_id})
    const shared=await browser.newContext({viewport:{width:950,height:760},locale:'zh-CN'})
    const page=await shared.newPage()
    page.on('pageerror',e=>errors.push(e.message))
    const requests=[]
    page.on('request',r=>requests.push(new URL(r.url()).pathname.split('/').at(-1)))
    await page.addInitScript(()=>{
      window.framesMs=[];window.buffers=0;window.textures=0;window.eventsSeen=0
      const proto=WebGL2RenderingContext.prototype
      for(const [name,key] of [['bufferData','buffers'],['createTexture','textures']]){
        const fn=proto[name]
        proto[name]=function(...args){window[key]++;return fn.apply(this,args)}
      }
      if(window.EventSource)window.EventSource=class extends EventSource{
        constructor(url){
          super(url)
          window.eventsClient=this
          this.addEventListener('message',e=>{
            window.lastHint=JSON.parse(e.data)
            if(window.silent)e.stopImmediatePropagation()
            else window.eventsSeen++
          })
        }
      }
      let last=0
      function frame(t){
        if(last)window.framesMs.push(t-last)
        last=t;requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    const shot=name=>page.screenshot({path:join(out,name+'.png')})
    page.on('response',r=>{if(new URL(r.url()).pathname.endsWith('/events'))log.sse={status:r.status(),origin:!!r.request().headers().origin}})
    if(process.argv.includes('--cross')){
      const {crossChecks}=await import('./workspace-cross.mjs')
      await crossChecks({s,page,target,workspace_url,shot,requests})
      assert.deepEqual(errors,[])
      save()
      return
    }
    await page.goto(workspace_url)
    await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta()?.candidate_id==='first',null,{timeout:15000})
    await checkBrand(page,'zh')
    const measure=async()=>page.evaluate(async()=>{
      const w=window.__I2P_WORKSPACE__
      const frames=[]
      for(let i=0;i<=780;i++){
        document.querySelector('#gl').dispatchEvent(new WheelEvent('wheel',{deltaY:i%2?1:-1}))
        frames.push(await new Promise(requestAnimationFrame))
      }
      return frames.slice(61).map((v,i)=>v-frames[i+60])
    })
    log.frames=process.argv.includes('--quick')?[]:await measure()
    log.frameStats=[0,1,2].map(i=>stats(log.frames.slice(i*240,i*240+240)))
    await shot('initial');save()
    if(process.argv.includes('--baseline'))return
    if(process.argv.includes('--clock')){
      await page.waitForFunction(()=>window.eventsClient?.readyState===1)
      await page.waitForTimeout(400)
      await page.clock.install({time:new Date('2024-01-01T00:00:00Z')})
      await page.clock.pauseAt(new Date('2024-01-01T00:00:01Z'))
      const old=await page.evaluateHandle(()=>window.eventsClient)
      await page.evaluate(()=>window.eventsClient.dispatchEvent(new Event('error')))
      const probe=page.waitForResponse('**/stamp',{timeout:5000})
      await page.clock.fastForward(800)
      assert.equal((await probe).status(),200)
      await page.clock.fastForward(2800)
      assert.equal(await old.evaluate(c=>c.readyState),2)
      await page.waitForTimeout(100)
      const connected=page.waitForResponse(/\/events\?/, {timeout:5000})
      await page.clock.fastForward(1600)
      assert.equal((await connected).status(),200)
      await page.waitForTimeout(100)
      await page.clock.fastForward(100)
      const resumed=await page.evaluate(()=>window.eventsClient.readyState)
      assert.equal(resumed,1)
      await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})))
      const index=requests.length
      await page.clock.fastForward(60000)
      assert.equal(requests.length,index)
      await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))
      await page.clock.resume()
      await page.waitForFunction(()=>window.eventsClient.readyState===1)
      await page.waitForTimeout(300)
      assert.equal(await page.evaluate(async()=> (await navigator.locks.query()).held.length),1)
      log.clock={firstStampByMs:800,closedByMs:3600,resumed,hiddenRequests:0}
      log.status='PASS';return
    }
    if(process.argv.includes('--faults')){
      const context=page.context(),tabs=[page]
      const ready=p=>p.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta().candidate_id==='first')
      const color=(p,value)=>p.waitForFunction(v=>window.__I2P_WORKSPACE__.getState()?.cmf_by_part.A.color_hex===v,value,{timeout:5000})
      async function change(color_hex){
        const d=await page.evaluate(()=>window.__I2P_WORKSPACE__.getDraftMeta())
        const result=await s.call('update_parameter',{...target,request_id:randomUUID(),expected_revision:0,expected_revision_sha256:'',
          expected_draft_digest:d.draft_digest,expected_draft_seq:d.draft_seq,local_op:{op:'set_appearance',target:{part_id:'A'},color_hex}})
        assert.ok(result.ok)
        return Date.now()
      }
      await page.fill('#cmd','unsent')
      for(const [value,failure] of [['#674563',{status:503,json:{ok:false,error:'SERVICE_UNAVAILABLE'}}],
        ['#321122',{status:200,contentType:'application/json',body:'{"ok":true,'}]]){
        let injected=false
        await page.route('**/state',r=>{injected=true;return r.fulfill(failure)},{times:1})
        await change(value)
        await color(page,value)
        assert(injected)
      }
      const stalled=await context.newPage()
      const hold=async route=>{await new Promise(resolve=>setTimeout(resolve,7500));await route.abort().catch(()=>{})}
      await stalled.route('**/events?*',hold,{times:1})
      await stalled.goto(workspace_url);await ready(stalled)
      tabs.push(stalled)
      log.tabs=[]
      for(const n of [2,6,8]){
        while(tabs.length<n){
          const tab=await context.newPage()
          tab.on('pageerror',e=>errors.push(e.message))
          await tab.goto(workspace_url);await ready(tab);tabs.push(tab)
        }
        const value='#5F000'+n,at=await change(value)
        await Promise.all(tabs.map(p=>color(p,value)))
        const streams=await page.evaluate(async()=> (await navigator.locks.query()).held.filter(x=>x.name.startsWith('workspace-events-')).length)
        log.tabs.push({n,ms:Date.now()-at,streams});save()
        assert(streams<=4)
      }
      await Promise.all(tabs.slice(1).map(p=>p.close()))
      await page.evaluate(()=>{window.originalInstance=window.__I2P_WORKSPACE__;window.silent=true})
      const at=await change('#7E3A15')
      await color(page,'#7E3A15')
      log.silentMs=Date.now()-at
      const fail=route=>route.abort()
      await page.route(/\/(stamp|state)$/,fail)
      await change('#7E3A16')
      await page.waitForTimeout(3500)
      assert.equal(await page.evaluate(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.A.color_hex),'#7E3A15')
      await page.unroute(/\/(stamp|state)$/,fail)
      const back=Date.now()
      await page.evaluate(()=>{window.silent=false;window.dispatchEvent(new Event('online'))})
      await color(page,'#7E3A16')
      log.offlineRecoveryMs=Date.now()-back
      await page.evaluate(()=>{
        for(const seq of [8,8,7,10])window.eventsClient.onmessage({data:JSON.stringify({...window.lastHint,seq})})
      })
      await color(page,'#7E3A16')
      const second=(await s.call('start_product',{brief:'Other'})).project_id
      await s.call('create_candidate',{project_id:second,candidate_id:'other',label:'Other',parameters:spec,request_id:randomUUID()})
      const delayed=page.waitForRequest('**/state')
      await page.route('**/state',async route=>{
        const response=await route.fetch()
        await new Promise(resolve=>setTimeout(resolve,1100))
        await route.fulfill({response}).catch(()=>{})
      },{times:1})
      await page.evaluate(()=>window.dispatchEvent(new Event('online')))
      await change('#7E3A17')
      await delayed
      await page.evaluate(async ([b,a])=>{
        const w=window.__I2P_WORKSPACE__
        await w.loadProject(b)
        if(w.getDraftMeta().candidate_id!=='other')throw Error('WRONG_PROJECT')
        await w.loadProject(a)
      },[second,project_id])
      await page.waitForTimeout(1300)
      await color(page,'#7E3A17')
      assert.equal(await page.inputValue('#cmd'),'unsent')
      assert(await page.evaluate(()=>window.originalInstance===window.__I2P_WORKSPACE__))
      assert.deepEqual(errors,[])
      const empty=(await s.call('start_product',{brief:'Empty'})).project_id
      await page.evaluate(id=>window.__I2P_WORKSPACE__.loadProject(id),empty)
      await s.call('create_candidate',{project_id:empty,candidate_id:'newDesign',label:'New design',parameters:spec,request_id:randomUUID()})
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getDraftMeta().candidate_id==='newDesign',null,{timeout:5000})
      log.openBeforeCreation=true
      log.status='PASS';return
    }
    if(process.argv.includes('--ui')){
      await page.evaluate(()=>window.__I2P_WORKSPACE__.selectPart(0))
      await page.click('#structure')
      await page.mouse.click(560,100)
      log.clear=await page.evaluate(()=>({chip:document.querySelector('#selChip').textContent,title:document.querySelector('#selChip').title,active:document.querySelectorAll('#list .on').length}))
      await page.fill('#cmd','stale')
      await page.press('#cmd','Enter')
      assert.equal(await page.inputValue('#cmd'),'stale')
      assert(!requests.includes('chat'))
      await page.click('#structure')
      log.sizes=[]
      for(const [width,height] of [[320,568],[375,580],[390,844],[540,600],[651,540],[768,960],[844,390],[1280,720],[640,360]]){
        await page.setViewportSize({width,height})
        await page.locator('#cmd').focus()
        await page.waitForTimeout(100)
        log.sizes.push(await page.evaluate(()=>{
          const hit=id=>{
            const el=document.getElementById(id),r=el.getBoundingClientRect()
            return [.12,.5,.88].every(p=>el.contains(document.elementFromPoint(r.left+p*r.width,r.top+r.height/2)))
          }
          return {w:innerWidth,h:innerHeight,input:document.querySelector('#cmd').clientWidth,go:hit('go'),zoom:hit('zoom')}
        }))
        if(width===320||width===375)await shot('width-'+width)
      }
      await page.setViewportSize({width:950,height:760})
      await page.evaluate(()=>window.__I2P_WORKSPACE__.selectPart(0))
      await page.locator('.mat > details > summary').click()
      const secondPart=page.locator('.choices input:not([disabled])').first()
      await secondPart.check()
      assert.deepEqual(await page.evaluate(()=>window.__I2P_WORKSPACE__.getDiagnostics().selected_ids),['A','B'])
      assert.match(await page.locator('#selChip').getAttribute('aria-label'),/A, B/)
      await page.locator('.mat .more-colors summary').click()
      const submitted=page.waitForRequest('**/chat')
      await page.fill('#cmd','Explicit scope')
      await page.press('#cmd','Enter')
      assert.deepEqual((await submitted).postDataJSON().selection_context.part_ids,['A','B'])
      await page.waitForFunction(()=>document.getElementById('cmd').value==='')
      await page.locator('.mat button[data-hex]').first().click()
      await page.locator('.mat .primary').click()
      assert.match(await page.innerText('#decisionText'),/A, B/)
      const quick=page.waitForRequest('**/local-edit')
      await page.click('#decision .primary')
      assert.deepEqual((await quick).postDataJSON().local_op.target.part_ids,['A','B'])
      await page.waitForFunction(()=>!document.querySelector('#decision').open)
      await page.click('#edit')
      await page.locator('#undoActions button').first().click()
      await page.waitForFunction(()=>!document.querySelector('#undoActions button')&&
        ['A','B'].every(id=>window.__I2P_WORKSPACE__.getState().cmf_by_part[id].color_hex==='#997755'))
      await page.click('#edit')
      if(!await page.locator('.mat > details').evaluate(el=>el.open))await page.locator('.mat > details > summary').click()
      await secondPart.uncheck()
      assert.deepEqual(await page.evaluate(()=>window.__I2P_WORKSPACE__.getDiagnostics().selected_ids),['A'])
      await page.locator('.mat input[type=color]').fill('#440011')
      await page.click('#review')
      await page.waitForTimeout(900)
      log.trial=await page.locator('#decision').innerText()
      await shot('trial')
      save()
      assert.equal(log.clear.active,0)
      assert.ok(!log.clear.title.includes('A'))
      assert(log.sizes.every(x=>x.input>=100&&x.go&&x.zoom))
      assert.match(log.trial,/试色/)
      assert(!requests.includes('preview-draft'))
      await page.getByText('继续编辑',{exact:true}).click()
      await page.locator('.mat details details').first().locator('summary').click()
      await page.getByText('哑光',{exact:true}).click()
      assert.equal(await page.locator('.mat input[type=range]').first().inputValue(),'0.85')
      await page.locator('.mat .primary').click()
      await page.locator('#decision .primary').click()
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState()?.cmf_by_part.A.color_hex==='#440011')
      await page.waitForFunction(()=>!document.querySelector('#decision').open)
      const cmf=await page.evaluate(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part)
      assert.equal(cmf.A.roughness,.85);assert.equal(cmf.B.color_hex,'#997755')
      await page.click('#edit')
      await page.locator('#undoActions button').first().click()
      await page.waitForFunction(()=>!document.querySelector('#undoActions button')&&window.__I2P_WORKSPACE__.getState()?.cmf_by_part.A.color_hex==='#997755')
      log.undo=true
      await page.click('#edit')
      // Only this newly created, disposable project can be approved here.
      await page.click('#review')
      await page.getByText('确认保存为设计版本',{exact:true}).click()
      await page.getByText('完成',{exact:true}).click()
      const png=async label=>{
        const file=page.waitForEvent('download')
        await page.click('#export')
        await page.locator('#menu button').filter({hasText:/PNG/}).click()
        const download=await file
        const name=download.suggestedFilename()
        assert.match(name,/^Imagine2Product-R1-/)
        const bytes=fs.readFileSync(await download.path())
        fs.writeFileSync(join(out,label+'.png'),bytes)
        return createHash('sha256').update(bytes).digest('hex')
      }
      await page.evaluate(()=>window.__I2P_WORKSPACE__.selectPart(0))
      if(!await page.locator('.mat > details').evaluate(el=>el.open))await page.locator('.mat > details > summary').click()
      log.png=[await png('R1-a'),await png('R1-b')]
      // Pause validation after the export click. A trial must cancel the
      // download even if it is discarded before the response is delivered.
      await page.locator('.mat > details > summary').click()
      const collapsed=await png('R1-before-quick-trial')
      const hold=Promise.withResolvers(),release=Promise.withResolvers()
      await page.click('#export')
      await page.route('**/state',async route=>{
        const response=await route.fetch()
        hold.resolve()
        await release.promise
        await route.fulfill({response})
      },{times:1})
      const unexpected=[]
      const onDownload=file=>unexpected.push(file.suggestedFilename())
      page.on('download',onDownload)
      await page.locator('#menu button').filter({hasText:/PNG/}).click()
      const deadline=AbortSignal.timeout(10000)
      deadline.addEventListener('abort',()=>hold.reject(deadline.reason),{once:true})
      try{
        await hold.promise
        await page.locator('.mat > details > summary').click()
        await page.locator('.mat .more-colors summary').click()
        await page.locator('.mat button[data-hex]').first().click()
        await page.locator('.mat .cmf-actions button').first().click()
        await page.locator('.mat > details > summary').click()
      }finally{release.resolve()}
      await page.locator('#tip').filter({hasText:/重新打开导出菜单/}).waitFor()
      page.off('download',onDownload)
      assert.deepEqual(unexpected,[])
      log.collapsedPng=[collapsed,await png('R1-after-quick-trial')]
      assert.equal(log.collapsedPng[0],log.collapsedPng[1])
      await page.locator('.mat > details > summary').click()
      log.png.push(await png('R1-reopened'))
      for(const value of ['#111122','#eeeeff']){
        await page.locator('.mat input[type=color]').fill(value)
        await shot('trial-'+value.slice(1))
        await page.click('#export')
        await page.getByText('放弃试色',{exact:true}).click()
        log.png.push(await png('R1-restored-'+value.slice(1)))
      }
      assert.equal(new Set(log.png).size,1)
      const state=await page.evaluate(()=>window.__I2P_WORKSPACE__.getState())
      assert.equal(state.current_revision.revision,1)
      assert.equal(state.cmf_by_part.A.color_hex,'#997755')
      log.saved=state.cmf_by_part.A.color_hex
      await page.click('#export')
      const draft=state.active_candidate
      await s.call('update_parameter',{...target,request_id:randomUUID(),expected_revision:1,
        expected_revision_sha256:state.current_revision.revision_sha256,expected_draft_seq:draft.draft_seq,
        expected_draft_digest:draft.draft_digest,local_op:{op:'set_appearance',target:{part_id:'A'},color_hex:'#002244'}})
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.A.color_hex==='#002244')
      assert(await page.locator('#menu').isHidden())
      assert.deepEqual(errors,[])
      log.status='PASS'
      return
    }
    await page.evaluate(()=>window.__I2P_WORKSPACE__.selectPart(0))
    await page.locator('.mat > details > summary').click()
    await shot('panel')
    const counters=()=>page.evaluate(()=>[buffers,textures])
    const before=await counters(),start=requests.length
    await page.evaluate(()=>{
      const el=document.querySelector('.mat input[type=color]')
      for(let i=0;i<100;i++){el.value='#'+(i+1024).toString(16).padStart(6,'0');el.dispatchEvent(new Event('input'))}
    })
    log.preview={count:100,requests:requests.slice(start),before,after:await counters()}
    assert.deepEqual(log.preview.after,before)
    assert.equal(log.preview.requests.length,0)
    await page.locator('.mat input[type=color]').press('Escape')
    await page.fill('#cmd','unsent')
    await page.waitForTimeout(600)
    log.seenBefore=await page.evaluate(()=>eventsSeen);save()
    const send=async(tool,args)=>{
      child.send({tool,args})
      const [msg]=await once(child,'message')
      assert(!msg.error,msg.error)
      assert(msg.result.ok,msg.result.error)
      return msg
    }
    const guard=async()=>page.evaluate(()=>{
      const d=window.__I2P_WORKSPACE__.getDraftMeta()
      return {expected_revision:d.revision,expected_revision_sha256:d.revision_sha256,expected_draft_digest:d.draft_digest,expected_draft_seq:d.draft_seq}
    })
    const first=await guard(),index=requests.length
    await page.evaluate(()=>{window.framesMs=[]})
    for(let i=0;i<(process.argv.includes('--quick')?3:100);i++){
      const color_hex='#'+(0x2a5321+i*521).toString(16).toUpperCase()
      const {at}=await send('update_parameter',{...target,...await guard(),request_id:randomUUID(),local_op:{op:'set_appearance',target:{part_id:'A'},color_hex}})
      await page.waitForFunction(c=>window.__I2P_WORKSPACE__.getState()?.cmf_by_part?.A?.color_hex===c,color_hex,{timeout:6000})
      await page.evaluate(()=>new Promise(requestAnimationFrame))
      log.latencies.push(Date.now()-at)
      if(i%10===0)save()
    }
    log.stats=stats(log.latencies)
    log.framesWhileEditing=await page.evaluate(()=>framesMs)
    log.intervals=stats(log.framesWhileEditing)
    log.events=await page.evaluate(()=>eventsSeen)
    log.mesh=requests.slice(index).filter(x=>x==='mesh').length
    log.buffers=(await counters())[0]-before[0]
    save();assert.equal(log.mesh,0);assert.equal(log.buffers,0)
    assert.equal(await page.inputValue('#cmd'),'unsent')
    await shot('after')
    const stale=await s.call('update_parameter',{...target,...first,request_id:randomUUID(),local_op:{op:'set_appearance',target:{part_id:'A'},color_hex:'#FEED00'}}).catch(e=>({error:e.message}))
    assert.match(stale.error,/STALE/)
    const current=await guard()
    await send('update_parameter',{...target,...current,request_id:randomUUID(),changes:{width_scale:1.1}})
    await page.waitForFunction(n=>window.__I2P_WORKSPACE__.getDraftMeta().draft_seq===n,current.expected_draft_seq+1)
    await send('create_candidate',{project_id,candidate_id:'second',label:'B',parameters:spec,request_id:randomUUID()})
    await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getDraftMeta().candidate_id==='second')
    log.switched=true
    await page.waitForTimeout(250)
    await page.context().setOffline(true)
    const ctx=await page.evaluate(()=>window.__I2P_WORKSPACE__.getDraftMeta())
    const url=new URL(workspace_url)
    for(let i=0;i<10;i++){
      const body={project_id,request_id:randomUUID(),message:'Message '+i,selection_context:{...ctx,part_id:'B',scope:'part'}}
      for(let j=0;j<2;j++){
        const res=await fetch(new URL('chat',url),{method:'POST',headers:{origin:url.origin},body:JSON.stringify(body)})
        assert.equal(res.status,200)
      }
    }
    await page.context().setOffline(false)
    await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState()?.workspace_messages?.length===10,null,{timeout:15000})
    let after_request_id
    const items=[]
    do{
      const response=await s.call('get_product_state',{project_id,detail_level:'inbox',page_size:3,...(after_request_id?{after_request_id}:{})})
      items.push(...response.items)
      after_request_id=response.next_cursor
    }while(after_request_id)
    assert.equal(new Set(items.map(m=>m.request_id)).size,10)
    log.inbox=items.length
    const receipt={project_id,request_id:items[0].request_id,owner:randomUUID(),status:'RECEIVED'}
    await s.call('workspace_receipt',receipt)
    await assert.rejects(s.call('workspace_receipt',{...receipt,owner:randomUUID()}),/ALREADY_CLAIMED/)
    log.competingClaim='blocked'
    const other=await browser.newPage({viewport:{width:390,height:780},locale:'en-US'})
    await other.addInitScript(()=>{delete window.EventSource})
    await other.goto(workspace_url)
    await other.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta().candidate_id==='second')
    await checkBrand(other,'en')
    await other.evaluate(()=>window.__I2P_WORKSPACE__.selectPart(1))
    await other.locator('.mat > details > summary').click()
    await other.waitForTimeout(250)
    await other.screenshot({path:join(out,'mobile.png')})
    log.mobile=await other.locator('.mat > details').evaluate(el=>{
      const {left,right}=el.getBoundingClientRect()
      return {left,right,inside:left>=0&&right<=innerWidth,scrollWidth:el.scrollWidth,width:el.clientWidth}
    })
    assert(log.mobile.inside&&log.mobile.scrollWidth<=log.mobile.width+1)
    const review=other.locator('.mat .primary')
    await review.scrollIntoViewIfNeeded()
    await review.click({trial:true,timeout:4000})
    await other.locator('.mat input[type=color]').fill('#ff2200')
    const old=await guard()
    await s.call('workspace_receipt',{...receipt,status:'PROCESSING'})
    const editing={...old,project_id,candidate_id:'second',request_id:receipt.request_id,request_owner:receipt.owner,
      local_op:{op:'set_appearance',target:{part_id:'B'},color_hex:'#445500'}}
    await assert.rejects(s.call('update_parameter',{...editing,request_owner:randomUUID()}),/REQUEST_LEASE_REQUIRED/)
    assert((await s.call('update_parameter',editing)).ok)
    await s.call('workspace_receipt',{...receipt,status:'DONE'})
    await page.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().workspace_messages[0].status==='DONE')
    await other.waitForTimeout(4400)
    assert.equal(await other.inputValue('.mat input[type=color]'),'#ff2200')
    await other.locator('.mat input[type=color]').press('Escape')
    await other.waitForFunction(()=>window.__I2P_WORKSPACE__.getState().cmf_by_part.B.color_hex==='#445500')
    log.unsubmittedTrialPreserved=true
    await other.close()
    assert.equal(ctx.draft_digest,old.expected_draft_digest)
    assert.deepEqual(errors,[])
    log.status='PASS'
  }finally{
    save();child.kill();await browser.close();await s.close()
    fs.rmSync(base,{recursive:true,force:true,maxRetries:4})
  }
}
