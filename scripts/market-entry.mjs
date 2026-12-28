// Runs from a read-only skill. Installation is an explicit command, never a side effect of a tool.
import fs from 'node:fs'
import {join,dirname,isAbsolute,relative,sep} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {homedir} from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const hash=data=>createHash('sha256').update(data).digest('hex')
const assert=(v,m)=>{if(!v)throw Error(m)}
// Only formatting may change in the flat metadata emitted by the builder.
// Reconstruct the original header, then check the digest of the entire document.
function skillBytes(bytes,header){
  const source=new TextDecoder('utf8',{fatal:true}).decode(bytes).replaceAll('\r\n','\n')
  const end=source.indexOf('\n---\n',4)
  assert(source.startsWith('---\n')&&end>4,'INVALID_SKILL_HEADER')
  const fields=new Map(header.split('\n').map(line=>{
    const i=line.indexOf(': ')
    return [line.slice(0,i),line.slice(i+2)]
  }))
  // A YAML emitter can expand a simple flow list or wrap a plain scalar.
  // Accept only the same ordered tokens and text; no new keys or YAML directives.
  const metadata=source.slice(4,end)
    .replace(/^([\w-]+):((?:\n *- [\w-]+)+)$/gm,(_,key,list)=>
      key+': ['+list.trim().split(/\n */).map(row=>row.slice(2)).join(', ')+']')
    .replace(/\n +(?=[^ \t\n-])/g,' ')
  for(const line of metadata.split('\n')){
    if(!line.trim())continue
    const pair=/^([\w-]+):[ \t]+(.+?)\s*$/.exec(line)
    assert(pair&&fields.has(pair[1]),'INVALID_SKILL_FIELD')
    const [,key,value]=pair,expected=fields.get(key)
    assert(value===expected||(!expected.startsWith('[')&&
      (value===JSON.stringify(expected)||value==="'"+expected.replaceAll("'","''")+"'")),'SKILL_METADATA_CHANGED '+key)
    fields.delete(key)
  }
  assert(!fields.size,'SKILL_METADATA_MISSING')
  return Buffer.from('---\n'+header+source.slice(end))
}
function verify(base,files,header){
  base=fs.realpathSync.native(base)
  for(const [name,sha] of Object.entries(files)){
    assert(!isAbsolute(name)&&!name.includes('\\')&&!name.split('/').some(k=>!k||k==='.'||k==='..'),'INVALID_PATH')
    const file=join(base,name)
    assert(fs.existsSync(file)&&fs.realpathSync.native(file)===file&&fs.lstatSync(file).isFile(),'INVALID_RESOURCE '+name)
    let data=fs.readFileSync(file)
    if(name==='SKILL.md')data=skillBytes(data,header)
    else if(!name.endsWith('.f32')&&hash(data)!==sha){
      const text=new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(data)
      data=Buffer.from(text.replaceAll('\r\n','\n'))
    }
    assert(hash(data)===sha,'CHECKSUM_FAILED '+name)
  }
}
function dependencies(dir){
  const base=join(dir,'node_modules'),sum=createHash('sha256')
  for(const file of fs.readdirSync(base,{recursive:true}).sort()){
    const path=join(base,file),stat=fs.lstatSync(path)
    if(stat.isSymbolicLink()){assert(file.startsWith('.bin'+sep),'INVALID_MODULE_LINK');continue}
    if(stat.isFile())sum.update(file+'\0'+hash(fs.readFileSync(path)))
  }
  return sum.digest('hex')
}
async function main([action,mode,consent]){
  assert(Number(process.versions.node.split('.')[0])>=24,'NODE_24_REQUIRED')
  const manifest=read(join(root,'scripts/manifest.json'))
  const {version,core,files,target}=manifest
  assert(['workbuddy','skillhub','qoder'].includes(target)&&hash(JSON.stringify(files))===core,'INVALID_MANIFEST')
  verify(root,{'SKILL.md':manifest.skill,'scripts/i2p.mjs':manifest.entry},manifest.header)
  const source=join(root,'scripts/runtime')
  verify(source,files)
  const pkg=read(join(source,'package.json'))
  assert(version===pkg.version&&pkg.name==='image2product-agent','PACKAGE_IDENTITY_MISMATCH')
  const info={version,target,core}
  if(action==='version')return console.log(JSON.stringify(info))
  const base=process.env.I2P_MARKET_CACHE||join(homedir(),'.image2product','runtime-cache')
  assert(isAbsolute(base),'ABSOLUTE_PRIVATE_CACHE_REQUIRED')
  const cache=join(base,core+'-'+process.platform+'-'+process.arch+'-'+process.versions.modules)
  const setup=action==='install'
  if(setup)assert(['core','full'].includes(mode)&&consent==='--allow-install','EXPLICIT_INSTALL_PERMISSION_REQUIRED')
  const ready=kind=>join(cache,kind+'.json')
  function installed(kind){
    if(!fs.existsSync(ready(kind)))return
    const {name,modules}=read(ready(kind))
    assert(/^stage-[\w-]+$/.test(name),'INVALID_CACHE_POINTER')
    const dir=join(cache,name)
    verify(dir,files)
    assert(dependencies(dir)===modules,'CACHE_DAMAGED_REINSTALL_'+kind)
    return dir
  }
  if(setup){
    fs.mkdirSync(cache,{recursive:true,mode:0o700})
    const {DatabaseSync}=await import('node:sqlite')
    const db=new DatabaseSync(join(cache,'install.sqlite'))
    try{
      for(let n=0;;n++){
        try{db.exec('BEGIN IMMEDIATE');break}
        catch(e){if(e.errcode!==5||n>=900)throw e;await delay(200)}
      }
      let hit
      try{hit=installed(mode)}catch{}
      if(!hit){
        const disk=fs.statfsSync(cache)
        assert(disk.bavail*disk.bsize>=(mode==='full'?256:64)*1024**2,'INSUFFICIENT_SPACE')
        const dir=fs.realpathSync.native(fs.mkdtempSync(join(cache,'stage-')))
        for(const name of Object.keys(files)){
          fs.mkdirSync(dirname(join(dir,name)),{recursive:true})
          const bytes=fs.readFileSync(join(source,name))
          fs.writeFileSync(join(dir,name),hash(bytes)===files[name]?bytes:Buffer.from(bytes.toString('utf8').replaceAll('\r\n','\n')),{flag:'wx'})
        }
        const npm=process.platform==='win32'?[process.execPath,join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')]:['npm']
        const run=(...args)=>spawnSync(npm[0],[...npm.slice(1),...args],{cwd:dir,windowsHide:true,timeout:180000,
          env:{...process.env,npm_config_fetch_retries:'1',npm_config_update_notifier:'false'}}).status===0
        assert(run('--version'),'NPM_REQUIRED')
        assert(run('ci',mode==='full'?'--include=optional':'--omit=optional','--ignore-scripts','--no-audit','--no-fund'),'LOCKED_INSTALL_FAILED_CHECK_NETWORK_OR_NPM_CACHE')
        verify(dir,files)
        const req=createRequire(join(dir,'package.json'))
        for(const key of Object.keys({...pkg.dependencies,...(mode==='full'?pkg.optionalDependencies:{})}))
          assert(req.resolve(key).startsWith(join(dir,'node_modules')+sep),'MISSING_MODULE '+key)
        const test=spawnSync(process.execPath,['src/cli.mjs','diagnose','--verify'],{cwd:dir,encoding:'utf8',timeout:120000,windowsHide:true})
        assert(test.status===0&&(mode!=='full'||JSON.parse(test.stdout).pdf==='LIBRARY_READBACK_PASS'),'RUNTIME_VERIFICATION_FAILED')
        const tmp=join(cache,randomUUID())
        fs.writeFileSync(tmp,JSON.stringify({name:relative(fs.realpathSync.native(cache),dir),modules:dependencies(dir)}),{flag:'wx'})
        fs.renameSync(tmp,ready(mode))
      }
      return console.log(JSON.stringify({...info,installed:mode,reused:!!hit}))
    }finally{db.close()}
  }
  assert(!['link-skill','unlink-skill'].includes(action),'USE_HOST_SKILL_IMPORT')
  const kind=fs.existsSync(ready('full'))?'full':'core'
  const dir=installed(kind)
  if(!dir&&action==='diagnose'&&!mode)return console.log(JSON.stringify({...info,skill:true,installed:false,occt:false,setup:'install core|full --allow-install'}))
  assert(dir,'INSTALL_REQUIRED_WITH_PERMISSION')
  const {runCli}=await import(pathToFileURL(join(dir,'src/cli.mjs')))
  await runCli(process.argv.slice(2),{...info,mode:kind,entry:fileURLToPath(import.meta.url),skill:true})
}
main(process.argv.slice(2)).catch(e=>{
  console.error(JSON.stringify({ok:false,error:e.code||e.message}))
  process.exitCode=1
})
