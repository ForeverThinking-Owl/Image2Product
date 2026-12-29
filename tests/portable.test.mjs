import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {join,resolve,dirname} from 'node:path'
import {constants,copyFileSync,mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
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
  return {base,run}
}
function checkClient(run,entry){
  const config=JSON.parse(run([entry,'mcp-config']))
  assert.deepEqual(config,{command:process.execPath,args:[entry,'mcp']})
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
test('portable Skill runs detached, with the identical market core and explicit setup',t=>{
  const {run,base}=fixture(t),dir=join(base,'artifacts')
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
  run([entry,'install','core','--allow-install'])
  assert.equal(JSON.parse(run([entry,'version'])).core,market.core)
  checkClient(run,entry)
  const result=JSON.parse(run([entry,'diagnose','--verify']))
  assert.equal(result.step.volume_mm3,1000)
  const md=join(folder,'SKILL.md')
  writeFileSync(md,skill+'unexpected')
  assert.match(run([entry,'version'],{ok:false}),/CHECKSUM_FAILED/)
  if(process.env.I2P_VERIFIED_PORTABLE){
    const dest=resolve(process.env.I2P_VERIFIED_PORTABLE)
    mkdirSync(dest,{recursive:true})
    copyFileSync(join(dir,pkg.file),join(dest,pkg.file),constants.COPYFILE_EXCL)
  }
})
