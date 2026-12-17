#!/usr/bin/env node
// Local installer. The build supplies a file table with independent SHA-256 identities.
import fs from 'node:fs/promises'
import disk from 'node:fs'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {createInterface} from 'node:readline/promises'
import {parseArgs} from 'node:util'
const bundle=/*BUNDLE*/null
if (!bundle || Number(process.versions.node.split('.')[0])<20) throw Error('Use the complete installer with Node 20+')
const {values:options}=parseArgs({options:{
  verify:{type:'boolean'},version:{type:'boolean'},'no-open':{type:'boolean'},detect:{type:'boolean'},
  setup:{type:'boolean'},connect:{type:'string'},check:{type:'string'},
  core:{type:'string'},'core-cad-python':{type:'string'}
}})
if(Object.keys(options).filter(k=>!['no-open','core','core-cad-python'].includes(k)).length>1)throw Error('Choose one setup action')
if(options['core-cad-python']!==undefined&&options.core===undefined)throw Error('Use --core-cad-python with --core')
if(options.core!==undefined && (!(options.setup||options.connect)||process.env.I2P_CORE_URL))
  throw Error('Use --core with --setup or --connect and without I2P_CORE_URL')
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
if(options.verify||options.version){
  console.log(options.version?bundle.version:JSON.stringify({version:bundle.version,files:Object.keys(bundle.files).length,verified:true}))
  process.exit(0)
}
const installation=/*INSTALLATION*/null
/*HOSTS*/
const target=await chooseHost()
const checking=!!options.check
const env={...process.env}
const python=interpreter()
if(options.core!==undefined){
  // Only a path explicitly provided to setup can register an independent service.
  const entry=options.core
  const cad=options['core-cad-python']
  if(!path.isAbsolute(entry)||path.basename(entry)!=='calculate.py'||!disk.lstatSync(entry).isFile()||
      (cad!==undefined&&!path.isAbsolute(cad)))throw Error('Supply absolute Core and CAD paths')
  const args=['-ISB',entry,'--register',...(cad?['--cad-python',cad]:[])]
  const r=spawnSync(python,args,{env,encoding:'utf8',timeout:40000,windowsHide:true})
  if(r.status!==0)throw Error('Core registration failed. Check the trusted installation and optional CAD interpreter.')
  const receipt=JSON.parse(r.stdout)
  if(receipt.registered!==true||receipt.service!=='i2p-service/1'||receipt.api!=='i2p-calculation/1')
    throw Error('Incompatible Core service registration')
}
const {home,runtime}=installation(env,homedir(),path,disk,!checking)
env.I2P_HOME=home
if(target)env.I2P_PYTHON=python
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
const locations={plugin,dsh:path.join(root,'dsh-image2project')}
if(!target){
  console.log(JSON.stringify(locations,null,2))
  const result=spawnSync(process.execPath,[entry,'local',...(options['no-open']?[]:['--open'])],{stdio:'inherit',env})
  process.exitCode=result.status??1
}else{
  const report=await connect(target,locations,entry,python,env,checking)
  if(options.setup){
    if(report.ok){
      console.log('Local setup complete / 本地安装完成  '+hosts[target][0])
      console.log(report.access)
      if(!report.access.includes(report.index))console.log('Offline index: '+report.index)
      if(report.temporary_workspace)console.log('原测试目录已保留，连接器已改用固定工作区。')
      console.log(target==='pi'?'在 Pi 中使用 /reload。':target==='dsh'?'请重新打开 DeepSeek Harness。':
        '如客户端提示，请信任并启用 Image2Project，然后刷新或新建会话。')
      console.log('告诉 Agent「打开 Image2Project 工作区」。首页会显示最近的接入记录。')
    }else{
      console.error('Setup incomplete / 安装未完成  '+report.error)
      console.error(report.next)
    }
  }else console.log(JSON.stringify(report,null,2))
  if(!report.ok)process.exitCode=1
}
