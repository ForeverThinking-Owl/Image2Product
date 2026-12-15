#!/usr/bin/env node
// Local installer. The build supplies a file table with independent SHA-256 identities.
import fs from 'node:fs/promises'
import disk from 'node:fs'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
const bundle=/*BUNDLE*/null
if (!bundle || Number(process.versions.node.split('.')[0])<20) throw Error('Use the complete installer with Node 20+')
const options=process.argv.slice(2)
if(options.length>1||options.some(s=>!['--no-open','--version','--verify'].includes(s)))throw Error('Unknown option')
const digest=data=>createHash('sha256').update(data).digest('hex')
if(!/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(bundle.version))throw Error('Invalid version')
for(const [rel,id] of Object.entries(bundle.files)){
  if(!/^(image2project-plugin|dsh-image2project)\/[a-zA-Z0-9._/-]+$/.test(rel)||
     rel.split('/').some(part=>!part||part==='.'||part==='..'))throw Error('Invalid package path')
  if(!/^[a-f0-9]{64}$/.test(id)||digest(Buffer.from(bundle.blobs[id],'base64'))!==id)throw Error('Invalid blob: '+rel)
}
for(const name of ['image2project-plugin','dsh-image2project']){
  const id=bundle.files[name+'/package.json']
  if(JSON.parse(Buffer.from(bundle.blobs[id],'base64')).version!==bundle.version)throw Error('Version mismatch')
}
if(options.includes('--verify')||options.includes('--version')){
  console.log(options.includes('--version')?bundle.version:JSON.stringify({version:bundle.version,files:Object.keys(bundle.files).length,verified:true}))
  process.exit(0)
}
const installation=/*INSTALLATION*/null
const dshPython=path.join(process.env.DSH_HOME||path.join(homedir(),'.dsh'),'dsh-runtimes','dsh-primary-runtime','dependencies','python',process.platform==='win32'?'python.exe':'bin/python3')
const python=process.env.I2P_PYTHON||((await fs.stat(dshPython).catch(()=>null))?.isFile()?dshPython:process.platform==='win32'?'python':'python3')
const probe=spawnSync(python,['-IB','-c','import csv, sqlite3, sys;sys.exit(sys.version_info<(3,10))'],{timeout:8000})
if(probe.status!==0)throw Error('Use Python 3.10+ with SQLite or set I2P_PYTHON to its absolute path.')
const {home,runtime}=installation(process.env,homedir(),path,disk,true)
for(const folder of [home,runtime]){
  await fs.mkdir(folder,{recursive:true,mode:0o700})
  if(!(await fs.lstat(folder)).isDirectory())throw Error('Invalid installation directory')
}
const parent=path.join(runtime,'plugins')
const root=path.join(parent,bundle.version+'-'+digest(JSON.stringify(bundle.files)).slice(0,12))
await fs.mkdir(parent,{recursive:true,mode:0o700})
if(!(await fs.lstat(parent)).isDirectory())throw Error('Invalid plugin parent')
const exists=await fs.lstat(root).catch(e=>{if(e.code!=='ENOENT')throw e})
if (exists && !exists.isDirectory())throw Error('Invalid plugin folder')
const tmp=exists?null:await fs.mkdtemp(path.join(parent,'install-'))
try{
  for(const [rel,id] of Object.entries(bundle.files)){
    const file=path.join(tmp||root,rel)
    if(tmp){
      await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700})
      await fs.writeFile(file,Buffer.from(bundle.blobs[id],'base64'),{flag:'wx',mode:/(\.command|image2project\.mjs)$/.test(file)?0o700:0o600})
    }
    if(!(await fs.lstat(file)).isFile()||digest(await fs.readFile(file))!==id)throw Error('File check failed: '+rel)
  }
  if(tmp)await fs.rename(tmp,root)
}finally{
  if(tmp)await fs.rm(tmp,{recursive:true,force:true})
}
const plugin=path.join(root,'image2project-plugin')
const entry=path.join(plugin,'skills/image2project/scripts/image2project.mjs')
console.log(JSON.stringify({plugin,dsh:path.join(root,'dsh-image2project')},null,2))
const result=spawnSync(process.execPath,[entry,'local',...(process.argv.includes('--no-open')?[]:['--open'])],{stdio:'inherit',env:{...process.env,I2P_HOME:home}})
process.exitCode=result.status??1
