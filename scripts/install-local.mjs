#!/usr/bin/env node
// Local installer. The build supplies a file table with independent SHA-256 identities.
import fs from 'node:fs/promises'
import disk from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {createInterface} from 'node:readline/promises'
import {isDeepStrictEqual,parseArgs} from 'node:util'
const bundle=/*BUNDLE*/null
if (!bundle || Number(process.versions.node.split('.')[0])<24) throw Error('Use the complete installer with Node 24+')
const {values:options}=parseArgs({options:{
  verify:{type:'boolean'},version:{type:'boolean'},'no-open':{type:'boolean'},detect:{type:'boolean'},
  setup:{type:'boolean'},disconnect:{type:'string'},connect:{type:'string'},check:{type:'string'}
}})
if(Object.keys(options).filter(k=>k!=='no-open').length>1)throw Error('Choose one setup action')
const digest=data=>createHash('sha256').update(data).digest('hex')
if(!/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(bundle.version))throw Error('Invalid version')
for(const [rel,id] of Object.entries(bundle.files)){
  if(!/^(image2product-plugin|dsh-image2product)\/[a-zA-Z0-9._/-]+$/.test(rel)||
     rel.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('Invalid package path')
  if(!/^[a-f0-9]{64}$/.test(id)||digest(Buffer.from(bundle.blobs[id],'base64'))!==id)throw Error('Invalid blob: '+rel)
}
for(const name of ['image2product-plugin','dsh-image2product']){
  const id=bundle.files[name+'/package.json']
  if(JSON.parse(Buffer.from(bundle.blobs[id],'base64')).version!==bundle.version)throw Error('Version mismatch')
}
if(options.verify||options.version){
  console.log(options.version?bundle.version:JSON.stringify({version:bundle.version,files:Object.keys(bundle.files).length,verified:true}))
  process.exit(0)
}
const namespaces=/*NAMESPACES*/null
const installation=/*INSTALLATION*/null
/*HOSTS*/
const target=await chooseHost()
const checking=!!(options.check||options.disconnect)
const env={...process.env}

const {home,runtime}=installation(env,homedir(),path,disk,!checking)
env.I2P_HOME=home

for(const folder of [home,runtime]){
  if(!checking)await fs.mkdir(folder,{recursive:true,mode:0o700})
  if(!(await fs.lstat(folder)).isDirectory())throw Error('Invalid installation directory')
}
const parent=path.join(runtime,'plugins')
const root=path.join(parent,bundle.version+'-'+digest(JSON.stringify(bundle.files)).slice(0,12))
if(!checking)await fs.mkdir(parent,{recursive:true,mode:0o700})
if(!(await fs.lstat(parent)).isDirectory())throw Error('Invalid plugin parent')
const exists=await fs.lstat(root).catch(e=>{if(e.code!=='ENOENT')throw e})
if(checking&&!exists)throw Error('This build is not installed. Run setup first.')
if (exists && !exists.isDirectory())throw Error('Invalid plugin folder')
const tmp=exists?null:await fs.mkdtemp(path.join(parent,'install-'))
try{
  for(const [rel,id] of Object.entries(bundle.files)){
    const file=path.join(tmp||root,rel)
    if(tmp){
      await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700})
      await fs.writeFile(file,Buffer.from(bundle.blobs[id],'base64'),{flag:'wx',mode:/(\.command|image2product\.mjs)$/.test(file)?0o700:0o600})
    }
    if(!(await fs.lstat(file)).isFile()||digest(await fs.readFile(file))!==id)throw Error('File check failed: '+rel)
  }
  if(tmp)await fs.rename(tmp,root)
}finally{
  if(tmp)await fs.rm(tmp,{recursive:true,force:true})
}
const plugin=path.join(root,'image2product-plugin')
const entry=path.join(plugin,'skills/image2product/scripts/image2product.mjs')
const locations={plugin,dsh:path.join(root,'dsh-image2product')}
if(target==='workbuddy'){
  const bridge=/*BRIDGE*/null
  const file=path.join(runtime,'workbuddy-image2product.mjs')
  if(!checking){
    // Publish only if absent. Never overwrite a customized launcher.
    const stage=await fs.mkdtemp(path.join(runtime,'.bridge-'))
    try{
      const source=path.join(stage,'entry')
      await fs.writeFile(source,bridge,{flag:'wx',mode:0o600})
      await fs.link(source,file).catch(error=>{if(error.code!=='EEXIST')throw error})
    }finally{await fs.rm(stage,{force:true,recursive:true})}
  }
  const info=await fs.lstat(file)
  if(!info.isFile()||info.nlink!==1||info.size!==Buffer.byteLength(bridge)||await fs.readFile(file,'utf8')!==bridge)
    throw Error('Unexpected WorkBuddy launcher. Preserve local edits and inspect the installation.')
  locations.launcher=file
}
if(options.disconnect){
  if(target==='dsh')throw Error('Use the desktop host plugin manager for DeepSeek Harness.')
  const result=await bindProfile({host:target,target:hosts[target][1],plugin,check:false},locations)
  console.log(JSON.stringify(result))
  if(result.error)process.exitCode=1
}else if(!target){
  console.log(JSON.stringify(locations,null,2))
  const result=spawnSync(process.execPath,[entry,'local',...(options['no-open']?[]:['--open'])],{stdio:'inherit',env})
  process.exitCode=result.status??1
}else{
  const report=await connect(target,locations,entry,env,checking)
  if(options.setup){
    if(report.ok){
      console.log('Local setup complete  '+hosts[target][0])
      console.log(report.access)
      if(!report.access.includes(report.index))console.log('Offline index: '+report.index)
      if(report.temporary_workspace)console.log('The connector now uses a permanent workspace. The test folder is unchanged.')
      console.log(target==='pi'?'Run /reload in Pi.':target==='dsh'?'Reopen DeepSeek Harness.':
        'If prompted, review and enable Image2Product in the host. Refresh or start a new session.')
      console.log('Ask your agent to open the Image2Product workspace. Home shows the most recent connection.')
    }else{
      console.error('Setup incomplete  '+report.error)
      console.error(report.next)
    }
  }else console.log(JSON.stringify(report,null,2))
  if(!report.ok)process.exitCode=1
}
