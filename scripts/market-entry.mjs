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
// Closed archive schemas protect unpacking. No host identity participates in selection.
export const packageProfiles={
  portable:{prefix:'imagine2product/',layout:'flat-v1',fields:''},
  workbuddy:{prefix:'imagine2product/',layout:'flat-v1',fields:'display_name display_name_en description_zh description_en author'},
  skillhub:{prefix:'',layout:'flat-v1',fields:'slug displayName summary tags license homepage'},
  qoder:{prefix:'imagine2product/',layout:'tree-v1',fields:''}
}
export function safeName(name){
  assert(typeof name==='string'&&name.split('/').every(p=>/^[a-zA-Z0-9_.-]+$/.test(p)&&!p.endsWith('.')&&
    !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)),'INVALID_PATH '+name)
  return name
}
export const isBinary=name=>/\.(f32|png)$/.test(name)
export function plan(target,names){
  assert(Object.hasOwn(packageProfiles,target),'INVALID_TARGET')
  const flat=packageProfiles[target].layout==='flat-v1',seen=new Set(),paths={}
  for(const name of names){
    safeName(name)
    const source=/^(LICENSE|THIRD-PARTY\.txt|package(-lock)?\.json|src\/(cli\.mjs|(agent|host|engineering|design|delivery|workspace)\/[\w./-]+\.(mjs|html|js|f32|json)))$/.test(name)
    assert((source||name==='src/workspace/assets/imagine2product.png')&&!name.includes('/.')&&!name.startsWith('src/agent/dsh/'),'INVALID_SOURCE '+name)
    const numeric=flat&&name.endsWith('.f32')
    const leaf=name==='LICENSE'?'LICENSE.txt':name==='THIRD-PARTY.txt'?name:'rt--'+name.replaceAll('/','--')+(numeric?'.json':'')
    const path=safeName('scripts/'+(flat?leaf:'runtime/'+name))
    assert(!seen.has(path.toLowerCase()),'DUPLICATE_PATH '+path)
    seen.add(path.toLowerCase())
    paths[name]={path,codec:numeric?'f32le-json':'raw'}
  }
  return paths
}
export function numbers(bytes){
  assert(bytes.length%4===0,'INVALID_FLOAT_SIZE')
  const values=[]
  for(let i=0;i<bytes.length;i+=4){
    const v=bytes.readFloatLE(i)
    assert(Number.isFinite(v),'INVALID_FLOAT')
    values.push(Object.is(v,-0)?'-0':String(Number(v.toPrecision(9))))
  }
  return Buffer.from('['+values.join(',')+']')
}
export function decode(data,size){
  assert(Number.isSafeInteger(size)&&size>0&&size%4===0&&size<=64*1024*1024&&data.length<=size*6+2,'INVALID_FLOAT_SIZE')
  // Bound the token count and grammar before allocating the restored buffer.
  const text=data.toString('latin1')
  assert(text[0]==='['&&text.at(-1)===']','INVALID_FLOAT_COUNT')
  let count=1
  for(let i=1;i<text.length;i++)if(text[i]===',')count++
  assert(count===size/4,'INVALID_FLOAT_COUNT')
  const out=Buffer.alloc(size)
  let offset=0
  for(const token of text.slice(1,-1).split(',')){
    const value=Number(token)
    assert(/^-?(0|[1-9]\d*)(\.\d+)?(e[+-]?\d+)?$/.test(token)&&Number.isFinite(Math.fround(value)),'INVALID_FLOAT')
    out.writeFloatLE(value,offset)
    offset+=4
  }
  return out
}
export function checkTree(base,names,{installedTarget}={}){
  const expected=new Set(names),dirs=new Set()
  for(const name of names){
    safeName(name)
    for(let p=dirname(name);p!=='.';p=dirname(p))dirs.add(p)
  }
  function visit(rel){
    for(const item of fs.readdirSync(join(base,rel),{withFileTypes:true})){
      const name=rel+item.name
      if(installedTarget&&item.isFile()&&!item.isSymbolicLink()&&
        (name==='.DS_Store'||(installedTarget==='skillhub'&&name==='_meta.json')))continue
      assert(!item.isSymbolicLink()&&(item.isDirectory()?dirs.has(name):item.isFile()&&expected.delete(name)),
        'UNEXPECTED_RESOURCE '+name+' (use a fresh directory)')
      if(item.isDirectory())visit(name+'/')
    }
  }
  visit('')
  assert(!expected.size,'INVALID_RESOURCE '+expected.values().next().value)
}
function resource(base,name,max=Infinity){
  const file=join(base,safeName(name))
  assert(fs.existsSync(file)&&fs.realpathSync.native(file)===file&&fs.lstatSync(file).isFile(),'INVALID_RESOURCE '+name)
  assert(fs.statSync(file).size<=max,'RESOURCE_LIMIT '+name)
  return fs.readFileSync(file)
}
function normalized(bytes,name,sha){
  if(!isBinary(name)&&hash(bytes)!==sha){
    const text=new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(bytes)
    bytes=Buffer.from(text.replaceAll('\r\n','\n'))
  }
  assert(hash(bytes)===sha,'CHECKSUM_FAILED '+name)
  return bytes
}
function verify(base,files){
  for(const [name,sha] of Object.entries(files))assert(hash(resource(base,name))===sha,'CHECKSUM_FAILED '+name)
}
function unpack(base,m){
  const {target,layout,version,files,header,resources}=m
  const keys=Object.keys(files),paths=plan(target,keys)
  const spec=packageProfiles[target]
  assert(layout===spec.layout&&JSON.stringify(Object.keys(resources).sort())===JSON.stringify([...keys].sort()),'INVALID_LAYOUT')
  const fields=header.split('\n').map(line=>line.split(': ')[0]).join(' ')
  assert(fields===('name description version '+spec.fields).trim()&&header.startsWith('name: imagine2product\n')&&
    header.split('\n')[2]==='version: '+version&&(target!=='skillhub'||header.includes('\nslug: imagine2product\n')),'TARGET_HEADER_MISMATCH')
  checkTree(base,['SKILL.md','scripts/i2p.mjs','scripts/manifest.json',...Object.values(paths).map(p=>p.path)],{installedTarget:target})
  assert(hash(skillBytes(resource(base,'SKILL.md'),header))===m.skill,'CHECKSUM_FAILED SKILL.md')
  normalized(resource(base,'scripts/i2p.mjs'),'scripts/i2p.mjs',m.entry)
  const restored={}
  for(const [name,{path,codec}] of Object.entries(paths)){
    const record=resources[name]
    assert(record?.path===path&&record.codec===codec&&Number.isSafeInteger(record.bytes)&&record.bytes>=0&&record.bytes<=64*1024*1024,'INVALID_MAPPING '+name)
    const numeric=codec==='f32le-json'
    const published=normalized(resource(base,path,record.bytes*(numeric?6:2)+2),path,record.sha256)
    const bytes=numeric?decode(published,record.bytes):published
    assert(bytes.length===record.bytes&&hash(bytes)===files[name],'RESTORE_FAILED '+name)
    restored[name]=bytes
  }
  return restored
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
  const baseDir=fs.realpathSync.native(root)
  const manifest=JSON.parse(resource(baseDir,'scripts/manifest.json'))
  const {version,core,files,target}=manifest
  assert(Object.hasOwn(packageProfiles,target)&&hash(JSON.stringify(files))===core,'INVALID_MANIFEST')
  const restored=unpack(baseDir,manifest)
  const pkg=JSON.parse(restored['package.json'])
  const lock=JSON.parse(restored['package-lock.json'])
  assert(version===lock.version&&version===lock.packages[''].version&&restored.LICENSE&&restored['THIRD-PARTY.txt'],'INVALID_PACKAGE')
  assert(version===pkg.version&&pkg.name==='imagine2product-agent','PACKAGE_IDENTITY_MISMATCH')
  const info={version,target,core}
  if(action==='mcp-config')return console.log(JSON.stringify({command:process.execPath,args:[fileURLToPath(import.meta.url),'mcp']}))
  if(action==='version')return console.log(JSON.stringify(info))
  const base=process.env.I2P_MARKET_CACHE||join(homedir(),'.imagine2product','runtime-cache')
  assert(isAbsolute(base),'ABSOLUTE_PRIVATE_CACHE_REQUIRED')
  const cache=join(base,core+'-'+process.platform+'-'+process.arch+'-'+process.versions.modules)
  const setup=action==='install'
  if(setup)assert(['core','full'].includes(mode)&&consent==='--allow-install','EXPLICIT_INSTALL_PERMISSION_REQUIRED')
  const ready=kind=>join(cache,kind+'.json')
  function installed(kind){
    if(!fs.existsSync(ready(kind)))return
    const {name,modules}=read(ready(kind))
    assert(/^stage-[\w-]+$/.test(name),'INVALID_CACHE_POINTER')
    const dir=join(fs.realpathSync.native(cache),name)
    assert(!fs.lstatSync(dir).isSymbolicLink(),'INVALID_CACHE_POINTER')
    verify(dir,files)
    assert(dependencies(dir)===modules,'CACHE_DAMAGED_REINSTALL_'+kind)
    return dir
  }
  if(setup){
    fs.mkdirSync(cache,{recursive:true,mode:0o700})
    const {DatabaseSync}=await import('node:sqlite')
    const db=new DatabaseSync(join(cache,'install.sqlite'))
    let pendingStage,pendingPointer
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
        pendingStage=fs.mkdtempSync(join(cache,'stage-'))
        const dir=fs.realpathSync.native(pendingStage)
        for(const name of Object.keys(files)){
          fs.mkdirSync(dirname(join(dir,name)),{recursive:true})
          fs.writeFileSync(join(dir,name),restored[name],{flag:'wx'})
        }
        const npm=process.platform==='win32'?[process.execPath,join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')]:['npm']
        const run=(...args)=>{
          const child=spawnSync(npm[0],[...npm.slice(1),...args],{cwd:dir,windowsHide:true,timeout:180000,
            env:{...process.env,npm_config_fetch_retries:'2',npm_config_update_notifier:'false'}})
          assert(!child.error,'NPM_'+args[0]+'_'+child.error?.code)
          return child.status===0
        }
        assert(run('--version'),'NPM_REQUIRED')
        assert(run('ci',mode==='full'?'--include=optional':'--omit=optional','--ignore-scripts','--no-audit','--no-fund'),'LOCKED_INSTALL_FAILED_CHECK_NETWORK_OR_NPM_CACHE')
        verify(dir,files)
        const req=createRequire(join(dir,'package.json'))
        for(const key of Object.keys({...pkg.dependencies,...(mode==='full'?pkg.optionalDependencies:{})}))
          assert(req.resolve.paths(key)&&fs.existsSync(join(dir,'node_modules',key))&&req.resolve(key).startsWith(join(dir,'node_modules')+sep),'MISSING_MODULE '+key)
        const test=spawnSync(process.execPath,['src/cli.mjs','diagnose','--verify'],{cwd:dir,encoding:'utf8',timeout:120000,windowsHide:true})
        assert(!test.error,'DIAGNOSE_'+test.error?.code)
        assert(test.status===0&&(mode!=='full'||JSON.parse(test.stdout).pdf==='LIBRARY_READBACK_PASS'),'RUNTIME_VERIFICATION_FAILED')
        const tmp=join(cache,randomUUID())
        const fd=fs.openSync(tmp,'wx')
        pendingPointer=tmp
        try{fs.writeFileSync(fd,JSON.stringify({name:relative(fs.realpathSync.native(cache),dir),modules:dependencies(dir)}))}
        finally{fs.closeSync(fd)}
        fs.renameSync(tmp,ready(mode))
        pendingPointer=pendingStage=undefined
      }
      return console.log(JSON.stringify({...info,installed:mode,reused:!!hit}))
    }catch(error){
      // Roll back only objects created by this attempt, while holding the lock.
      for(const path of [pendingPointer,pendingStage])if(path){
        try{fs.rmSync(path,{recursive:path===pendingStage,force:true,maxRetries:3})}
        catch(e){(error.cleanup_errors??=[]).push({object:path===pendingStage?'stage':'pointer',code:e.code||'CLEANUP_FAILED'})}
      }
      throw error
    }finally{db.close()}
  }
  assert(!['link-skill','unlink-skill'].includes(action),'USE_HOST_SKILL_IMPORT')
  const chosen=process.env.I2P_RUNTIME_MODE
  assert(!chosen||['core','full'].includes(chosen),'INVALID_RUNTIME_MODE')
  const kind=chosen||(fs.existsSync(ready('full'))?'full':'core')
  let dir
  try{dir=installed(kind)}catch(error){
    error.recovery=kind==='full'?'Repair full with permission or explicitly set I2P_RUNTIME_MODE=core to verify a separate core (no PDF).':'Repair core with permission.'
    throw error
  }
  if(!dir&&action==='diagnose'&&!mode)return console.log(JSON.stringify({...info,source:target==='portable'?'portable':'market',node:process.version,mode:kind,cache:'missing',formats:[],permissions:{entry_read:true,install:'REQUIRES_PERMISSION',loopback:'NOT_TESTED'},skill:true,installed:false,occt:false,setup:'install core|full --allow-install'}))
  assert(dir,'INSTALL_REQUIRED_WITH_PERMISSION')
  const {runCli}=await import(pathToFileURL(join(dir,'src/cli.mjs')))
  await runCli(process.argv.slice(2),{...info,mode:kind,entry:fileURLToPath(import.meta.url),skill:true})
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(e=>{
  console.error(JSON.stringify({ok:false,error:e.code||e.message,recovery:e.recovery,cleanup_errors:e.cleanup_errors}))
  process.exitCode=1
})
