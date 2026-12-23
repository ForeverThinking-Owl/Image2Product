import {mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const base=mkdtempSync(join(tmpdir(),'i2p-check-'))
const home=join(base,'local')
const env={SystemRoot:process.env.SystemRoot,HOME:base,USERPROFILE:base,TEMP:base,TMP:base,TMPDIR:base,PATH:'',
  I2P_HOME:home,I2P_LOCAL_WEB:'0',I2P_OFFLINE:'1'}
const installer='dist/Image2Product-G44.mjs'
const prior=process.argv[2],expected=process.argv[3]
let active=installer
const run=(...args)=>execFileSync(process.execPath,[active,'--no-open',...args],
  {env,windowsHide:true,encoding:'utf8',timeout:60000,stdio:'pipe'})
try{
  mkdirSync(home)
  const marker=join(home,'preserved.txt')
  writeFileSync(marker,'untouched')
  const profile=join(base,'.workbuddy')
  mkdirSync(profile)
  const config=join(profile,'mcp.json')
  const other={command:'unrelated'}
  writeFileSync(config,JSON.stringify({mcpServers:{other}}))
  let previous
  if(prior){
    const {createHash}=await import('node:crypto')
    assert.match(expected,/^[a-f0-9]{64}$/)
    const bytes=readFileSync(prior)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),expected)
    assert.notEqual(createHash('sha256').update(readFileSync(installer)).digest('hex'),expected)
    active=join(base,'previous.mjs')
    writeFileSync(active,bytes,{flag:'wx'})
    assert.equal(JSON.parse(run('--connect','workbuddy')).ok,true)
    previous=readFileSync(config,'utf8')
    active=installer
  }
  run()
  const files=readdirSync(home,{recursive:true})
  assert(files.some(v=>v.endsWith('index.html')))
  assert(!files.some(v=>/\.(py|whl|pyc|pyd)$|\.workspace-session$/.test(v)))
  run()
  for(const flag of ['--connect','--connect','--check']){
    const report=JSON.parse(run(flag,'workbuddy'))
    assert(report.ok,report.error)
    const {mcpServers}=JSON.parse(readFileSync(config))
    assert.deepEqual(Object.keys(mcpServers).sort(),['image2product','other'])
    assert.deepEqual(mcpServers.other,other)
    assert.equal(mcpServers.image2product.command,process.execPath)
  }
  const before=readFileSync(config,'utf8')
  if(prior){
    assert.notEqual(before,previous)
    assert.equal(JSON.parse(run('--disconnect','workbuddy')).profile,'disconnected')
    active=join(base,'previous.mjs')
    assert.equal(JSON.parse(run('--connect','workbuddy')).ok,true)
    assert.equal(readFileSync(config,'utf8'),previous)
    active=installer
    assert.equal(JSON.parse(run('--connect','workbuddy')).ok,true)
    assert.equal(readFileSync(config,'utf8'),before)
  }
  const custom=JSON.parse(before)
  custom.mcpServers.image2product.command='custom'
  writeFileSync(config,JSON.stringify(custom))
  assert.throws(()=>run('--disconnect','workbuddy'))
  assert.deepEqual(JSON.parse(readFileSync(config)),custom)
  writeFileSync(config,before)
  assert.equal(JSON.parse(run('--disconnect','workbuddy')).profile,'disconnected')
  assert.deepEqual(JSON.parse(readFileSync(config)),{mcpServers:{other}})
  assert.equal(JSON.parse(run('--connect','workbuddy')).ok,true)
  const codex=join(base,'.codex')
  mkdirSync(codex)
  const toml=join(codex,'config.toml'),original='# preserve custom text\n'
  writeFileSync(toml,original)
  if(prior){
    active=join(base,'previous.mjs')
    assert.equal(JSON.parse(run('--connect','codex')).ok,true)
    active=installer
  }
  assert.equal(JSON.parse(run('--connect','codex')).ok,true)
  assert.equal(readFileSync(toml,'utf8').split(' managed begin').length,2)
  assert.ok(readFileSync(toml,'utf8').includes('[mcp_servers.image2product]'))
  assert.equal(JSON.parse(run('--disconnect','codex')).profile,'disconnected')
  assert.equal(readFileSync(toml,'utf8'),original)
  assert.equal(readFileSync(marker,'utf8'),'untouched')
  console.log(JSON.stringify({install:true,rollback:prior?expected:null,reinstall:true,disconnect:true,customPreserved:true,isolatedProfiles:['workbuddy','codex'],unrelatedPreserved:true,hostLaunched:false}))
} catch(e){
  console.error(String(e.stdout??'').replaceAll(base,'<test>').slice(-700),String(e.stderr??'').replaceAll(base,'<test>').slice(-700))
  throw Error(String(e.message).split('\n')[0].replaceAll(base,'<test>'))
} finally{rmSync(base,{recursive:true,force:true})}
