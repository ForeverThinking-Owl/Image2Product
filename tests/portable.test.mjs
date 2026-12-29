import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {createRequire} from 'node:module'
import {spawn,spawnSync} from 'node:child_process'
import {join,resolve,dirname} from 'node:path'
import {constants,copyFileSync,mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {entries,structure} from './market-zip.mjs'
import {plan} from '../scripts/market-entry.mjs'

const root=process.cwd()
function fixture(t){
  const base=mkdtempSync(join(tmpdir(),'i2p portable-'))
  t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:4}))
  const env={...process.env,I2P_HOME:base,I2P_MARKET_CACHE:join(base,'cache'),I2P_RUNS_ROOT:join(base,'projects'),I2P_OFFLINE:'1'}
  const run=(args,{input='',cwd=base,ok=true}={})=>{
    const r=spawnSync(process.execPath,args,{cwd,input,env,encoding:'utf8',maxBuffer:4194304,timeout:210000})
    assert.ifError(r.error)
    if(ok)assert.equal(r.status,0,r.stderr)
    else {assert.notEqual(r.status,0);return r.stderr}
    return r.stdout
  }
  return {base,run,env}
}
function checkClient(run,entry){
  const config=JSON.parse(run([entry,'mcp-config']))
  assert.deepEqual(config,{command:process.execPath,args:[realpathSync(entry),'mcp']})
  const lines=[
    {id:1,method:'initialize',params:{clientInfo:{name:randomUUID(),version:'0.0.0'},protocolVersion:'2025-06-18',capabilities:{}}},
    {method:'notifications/initialized'},
    {id:2,method:'tools/list',params:{}},
    {id:3,method:'tools/call',params:{name:'inspect_product_capabilities',arguments:{}}}
  ]
  const input=lines.map(m=>JSON.stringify({jsonrpc:'2.0',...m})).join('\n')+'\n'
  const results=run(config.args,{input}).trim().split('\n').map(s=>JSON.parse(s))
  assert.equal(results.length,3)
  const result=id=>results.find(m=>m.id===id).result
  assert.equal(result(1).protocolVersion,'2025-06-18')
  assert.ok(result(1).capabilities.tools)
  assert.deepEqual(result(2).tools,JSON.parse(run([entry,'tools'])))
  assert.equal(JSON.parse(result(3).content[0].text).environment.ok,true)
}

test('unknown MCP client can discover and inspect the source from an unrelated cwd',t=>{
  const {run}=fixture(t)
  checkClient(run,resolve('src/cli.mjs'))
})
test('portable Skill runs detached, with the identical market core and explicit setup',async t=>{
  const {run,base,env}=fixture(t),dir=join(base,'artifacts')
  run(['scripts/portable.mjs',dir],{cwd:root})
  run(['scripts/markets.mjs',dir],{cwd:root})
  const read=name=>JSON.parse(readFileSync(join(dir,name)))
  const market=read('release-manifest.json'),portable=read('portable-manifest.json')
  assert.equal(market.core,portable.core)
  assert.ok(market.packages.every(p=>p.target!=='portable'))
  assert.equal(portable.packages.length,1)
  const pkg=portable.packages[0],files=entries(readFileSync(join(dir,pkg.file)))
  assert.equal(pkg.target,'portable')
  structure(files,'portable')
  assert.throws(()=>plan('untrusted-layout',[]),/INVALID_TARGET/)
  const install=join(base,'未登记的宿主')
  for(const [relative,data] of files){
    const path=join(install,relative)
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,data)
  }
  const folder=join(install,'imagine2product'),entry=join(folder,'scripts','i2p.mjs')
  const skill=readFileSync(join(folder,'SKILL.md'),'utf8')
  assert.ok(skill.includes('\n# 妙造 · Imagine2Product\n'))
  assert.ok(skill.includes('## Connect through available capabilities'))
  assert.doesNotMatch(skill,/\.\.\/\.\.\/README|node src\/cli|PLUGIN_ROOT|WorkBuddy|SkillHub|Qoder/i)
  assert.equal(JSON.parse(run([entry,'diagnose'])).installed,false)
  assert.match(run([entry,'install','core'],{ok:false}),/EXPLICIT_INSTALL_PERMISSION_REQUIRED/)
  env.npm_config_cache=join(base,'npm')
  env.npm_config_offline='false'
  run([entry,'install','core','--allow-install'])
  env.npm_config_cache=join(base,'offline-empty')
  env.npm_config_offline='true'
  assert.equal(JSON.parse(run([entry,'install','core','--allow-install'])).reused,true)
  assert.equal(JSON.parse(run([entry,'version'])).core,market.core)
  checkClient(run,entry)
  const result=JSON.parse(run([entry,'diagnose','--verify']))
  assert.equal(result.step.volume_mm3,1000)
  await checkReceiver(run,entry,base,env)
  const md=join(folder,'SKILL.md')
  writeFileSync(md,skill+'unexpected')
  assert.match(run([entry,'version'],{ok:false}),/CHECKSUM_FAILED/)
  if(process.env.I2P_VERIFIED_PORTABLE){
    const dest=resolve(process.env.I2P_VERIFIED_PORTABLE)
    mkdirSync(dest,{recursive:true})
    copyFileSync(join(dir,pkg.file),join(dest,pkg.file),constants.COPYFILE_EXCL)
  }
})

async function checkReceiver(run,entry,cwd,env){
  const invoke=(name,data)=>JSON.parse(run([entry,'call',name],{input:JSON.stringify(data)}))
  const {project_id}=invoke('start_product',{brief:'Offline private receiver'})
  assert.ok(invoke('create_candidate',{project_id,candidate_id:'temp',label:'Test',request_id:randomUUID(),
    parameters:{parts_spec:[{id:'X',shape:'box',size_mm:[10,10,10],origin_mm:[0,0,0]}]}}).ok)
  assert.equal(JSON.parse(run([entry,'host','doctor'])).protocol,1)
  const status=()=>JSON.parse(run([entry,'host','status',project_id])).status
  assert.equal(status(),'UNBOUND')
  const child=spawn(process.execPath,[entry,'host','connect',project_id],{env,cwd,windowsHide:true,timeout:45000})
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const read=async()=>JSON.parse((await lines.next()).value)
  const send=data=>child.stdin.write(JSON.stringify(data)+'\n')
  const call=async(method,params)=>{
    const id=randomUUID()
    send({id,method,params})
    const row=await read()
    assert.equal(row.id,id)
    assert.ok(!row.error,row.error)
    return row.result
  }
  let browser
  try{
    const hello=await read()
    assert.equal(hello.event,'challenge')
    send({challenge:hello.challenge,project_id,scope:'consult',protocol:1,destination:randomUUID(),cost:'Offline fixture'})
    const {workspace_url,tools}=await read()
    assert.deepEqual(tools.map(t=>t.name).sort(),['resolve_workspace_request','workspace_receipt'])
    const post=async(route,body={})=>(await fetch(new URL(route,workspace_url),{method:'POST',
      headers:{origin:new URL(workspace_url).origin},body:JSON.stringify({project_id,...body})})).json()
    const control=async action=>assert.ok((await post('binding',{action,token:(await call('status')).token})).ok)
    await control('bind')
    await control('pause')
    assert.equal(status(),'PAUSED')
    await control('resume')
    const message=randomUUID(),answer_text='Reply '+randomUUID()
    const state=await post('state')
    let page
    if(process.env.I2P_HOST_BROWSER==='1'){
      browser=await createRequire(import.meta.url)('playwright').chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
      page=await browser.newPage()
      await page.goto(workspace_url)
      await page.waitForFunction(()=>window.__I2P_WORKSPACE__?.getState()?.cmf_by_part?.X)
      await page.fill('#cmd',message)
      await page.press('#cmd','Enter')
    }else{
      const response=await post('chat',{message,request_id:randomUUID(),selection_context:{candidate_id:'temp',draft_seq:state.draft_seq,
        draft_digest:state.draft_digest,scope:'product',revision:0,revision_sha256:'',intent:'consultation'}})
      assert.equal(response.delivery,'RESERVED')
    }
    const {event,ref}=await read()
    assert.equal(event,'request')
    send({method:'ack',ref,state:'ACCEPTED'})
    const request=await call('resolve_workspace_request',{ref})
    assert.equal(request.message,message)
    const args={project_id,request_id:request.request_id,owner:randomUUID()}
    const {item}=await call('workspace_receipt',{...args,status:'RECEIVED'})
    await call('workspace_receipt',{...args,status:'ANSWERED',claim_generation:item.claim_generation,answer_text})
    if(page)await page.getByText(answer_text,{exact:false}).first().waitFor({timeout:8000})
    assert.equal((await post('state')).state.workspace_messages[0].answer_text,answer_text)
    await control('unbind')
    assert.equal(status(),'UNBOUND')
    console.log('Offline detached fixture, visible reply:',!!page)
  }finally{
    await browser?.close()
    if(child.exitCode===null&&!child.killed){
      const done=new Promise(resolve=>child.once('close',resolve))
      child.stdin.end('{"method":"close"}\n')
      await done
    }
  }
}
