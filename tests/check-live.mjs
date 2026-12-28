// Browser verification only. Use a host-supplied Playwright installation, never an active user profile.
import {createRequire} from 'node:module'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createSession} from '../src/agent/session.mjs'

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
    const page=await browser.newPage({viewport:{width:950,height:760},locale:'zh-CN'})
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
        constructor(url){super(url);this.addEventListener('message',()=>window.eventsSeen++)}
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
    await page.goto(workspace_url)
    await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getDraftMeta()?.candidate_id==='first',null,{timeout:15000})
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
