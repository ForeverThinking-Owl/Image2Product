// Produce one consistent set of adapters and desktop installer. No external services.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
import {buildPackages} from './package.mjs'
import {desktopSource,installerName} from './desktop.mjs'
import {clientFiles,desktop} from './client-files.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const dist=path.join(root,'dist'),work=path.join(root,'build')
const folders=['image2project-plugin','image2project-skill','dsh-image2project','image2project-doubao']
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const stat=file=>fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
const read=file=>fs.readFile(file,'utf8')
const schema='i2p-client-build/1'
async function inventory(dir, previous){
  const files={}
  for(const name of folders){
    const folder=path.join(dir,name)
    const manifest=previous && Object.keys(previous).filter(key=>key.startsWith(name+'/')).map(key=>key.slice(name.length+1))
    for(const file of await clientFiles(folder,manifest)){
      files[name+'/'+file]=sha(await fs.readFile(path.join(folder,file)))
    }
  }
  const installer=path.join(dir,installerName)
  if(!(await fs.lstat(installer)).isFile())throw Error('Invalid installer')
  files[installerName]=sha(await fs.readFile(installer))
  return files
}
async function checkedInventory(dir, replacing=false){
  if(!(await fs.lstat(dir)).isDirectory())throw Error('Invalid build directory')
  const names=[...folders,installerName,'BUILD.json']
  const file=path.join(dir,'BUILD.json')
  if(!isDeepStrictEqual((await fs.readdir(dir)).sort(),names.sort())||!(await fs.lstat(file)).isFile())throw Error('Unexpected build contents')
  const content=await read(file)
  const meta=JSON.parse(content)
  // A superseded package must match its own inventory. Only current packages can be verified for use.
  if(meta.schema!==schema||!meta.files||!isDeepStrictEqual(await inventory(dir,replacing?meta.files:null),meta.files))
    throw Error('Modified build contents in '+dir)
  return {meta,hash:sha(content)}
}
async function verify(dir){
  const {meta,hash}=await checkedInventory(dir)
  const version=(await read(path.join(root,'VERSION'))).trim()
  const installer=path.join(dir,installerName)
  if(meta.version!==version||!isDeepStrictEqual(meta.core,desktop.core)||
     await read(installer)!==await desktopSource(dir))throw Error('Build inventory mismatch')
  const result=JSON.parse(execFileSync(process.execPath,[installer,'--verify'],{encoding:'utf8'}))
  if(!result.verified||result.version!==version)throw Error('Installer verification failed')
  return {version,manifest_sha256:hash,installer_sha256:meta.files[installerName],files:Object.keys(meta.files).length}
}
async function build(){
  await fs.mkdir(work,{recursive:true})
  if(!(await fs.lstat(work)).isDirectory())throw Error('Invalid build root')
  const lock=path.join(work,'building')
  await fs.mkdir(lock)
  const backup=path.join(work,'previous')
  try{
    // Never execute a prior installer. Check every file before replacing generated output.
    if(await stat(backup)){
      await checkedInventory(backup,true)
      if(!await stat(dist))await fs.rename(backup,dist)
    }
    const stage=path.join(lock,'dist')
    const metadata=await buildPackages(stage)
    await fs.writeFile(path.join(stage,installerName),await desktopSource(stage))
    const info={schema,...metadata,files:await inventory(stage)}
    await fs.writeFile(path.join(stage,'BUILD.json'),JSON.stringify(info,null,2)+'\n')
    const receipt=await verify(stage)
    const old=await stat(dist)
    if(old){
      const current=await checkedInventory(dist,true)
      if(await stat(backup))await fs.rm(backup,{recursive:true})
      if(current.hash===receipt.manifest_sha256)return receipt
      await fs.rename(dist,backup)
    }
    try{await fs.rename(stage,dist)}
    catch(error){
      if(old)await fs.rename(backup,dist)
      throw error
    }
    if(old)await fs.rm(backup,{recursive:true})
    return receipt
  }finally{await fs.rm(lock,{recursive:true,force:true})}
}
if(process.argv.length>3||(process.argv[2]&&process.argv[2]!=='--verify'))throw Error('Use build or verify')
execFileSync(process.execPath,['scripts/version.mjs'],{cwd:root})
console.log(JSON.stringify(process.argv[2]?await verify(path.resolve(process.env.I2P_VERIFY_DIR||dist)):await build()))
