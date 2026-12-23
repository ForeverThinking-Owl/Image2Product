import {realpathSync,mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync,mkdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync,spawnSync} from 'node:child_process'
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
  await checkWorkBuddyMigration(base,installer,env)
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

// Exercise the pre-profile installer using only a temporary synthetic account.
async function checkWorkBuddyMigration(base,installer,env){
  const {createHash}=await import('node:crypto')
  const {namespaces}=await import('../skills/image2product/scripts/local.mjs')
  const {clientDigest}=await import('../skills/image2product/scripts/client-digest.mjs')
  const {current,previous}=namespaces(),old=previous.toLowerCase()
  const user=join(realpathSync.native(base),'migration'),home=join(user,'store'),wb=join(user,'.workbuddy')
  const runtime=join(home,'Runtime'),config=join(wb,'mcp.json'),release='0.1.0-aaaaaaaaaaaa'
  const skill=join(runtime,'plugins',release,old+'-plugin','skills',old)
  const sha=s=>createHash('sha256').update(s).digest('hex')
  const read=f=>readFileSync(f,'utf8')
  const write=(f,s)=>{mkdirSync(dirname(f),{recursive:true});writeFileSync(f,s)}
  const invoke=(flag,error)=>{
    const r=spawnSync(process.execPath,[installer,'--no-open',flag,'workbuddy'],{encoding:'utf8',windowsHide:true,
      env:{...env,HOME:user,USERPROFILE:user,I2P_HOME:home}})
    const result=JSON.parse(r.stdout)
    assert.equal(result.error,error)
    assert.equal(r.status,error||result.profile==='needs_setup'?1:0)
    return result
  }
  const source=join(skill,'scripts','local.mjs')
  write(source,'// Synthetic digest fixture')
  const pin=await clientDigest(join(skill,'scripts'))
  const launcher=join(runtime,'workbuddy.mjs')
  const bridge=JSON.parse(read(installer).split('\n').find(l=>l.startsWith('  const bridge=')).split('  const bridge=')[1])
    .replaceAll(current,previous).replaceAll(current.toLowerCase(),old)
  write(launcher,bridge)
  const entry={command:process.execPath,args:[launcher,release,pin,'project-mcp'],type:'stdio',
    env:{I2P_CONNECTOR:'workbuddy',I2P_LOCAL_WEB:'0',I2P_OFFLINE:'1',I2P_HOME:home,I2P_WORKSPACE:join(home,'Workspace'),I2P_RUNS_ROOT:join(home,'Workspace','Projects')}}
  const other={command:'untouched'},raw=JSON.stringify({mcpServers:{[old]:entry,other},preserve:true})
  const backup=config+'.i2p-previous.bak'
  write(backup,raw)
  write(config,raw)
  const guides={}
  for(const name of ['SKILL.md','references/workflow.md']){
    write(join(skill,name),name)
    write(join(wb,'skills',old,name),name)
    guides[name]=sha(name)
  }
  const guide=join(wb,'skills',old,'SKILL.md')
  const receipt=join(home,'Config','.setup-workbuddy.json')
  write(receipt,JSON.stringify({guides,backup:sha(raw),build:pin.slice(0,12)}))
  for(const [file,edit,error] of [
    [guide,'custom','CUSTOM_SKILL'],[source,'changed'],[launcher,'custom'],[backup,'{}'],
    [config,raw.replace('stdio','custom')],[config,JSON.stringify({mcpServers:{[old]:entry,image2product:entry}})]
  ]){
    const before=read(file)
    write(file,edit)
    invoke('--connect',error??'CUSTOM_CONFIG')
    assert.equal(read(config),file===config?edit:raw)
    assert.equal(read(guide),file===guide?edit:'SKILL.md')
    write(file,before)
  }
  assert.equal(invoke('--check').profile,'needs_setup')
  assert.equal(read(config),raw)
  assert.equal(invoke('--connect').migrated_from,pin.slice(0,12))
  const saved=read(config),doc=JSON.parse(saved)
  assert.deepEqual(doc.mcpServers.other,other)
  assert.equal(doc.preserve,true)
  assert.equal(doc.mcpServers[old],undefined)
  assert.deepEqual(doc.mcpServers.image2product.env,entry.env)
  assert.equal(read(backup),raw)
  assert.equal(read(join(skill,'SKILL.md')),'SKILL.md')
  assert.equal(invoke('--check').profile,'unchanged')
  assert.equal(invoke('--connect').profile,'unchanged')
  assert.equal(read(config),saved)
  console.log(JSON.stringify({legacyMigration:true,conflicts:6,settingsPreserved:true,idempotent:true}))
}
