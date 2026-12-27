import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import disk from 'node:fs'
import {createHash} from 'node:crypto'
const stat=file=>fs.lstat(file).catch(error=>{if(error.code!=='ENOENT')throw error})
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
export function nativeEnv(){
  const env={...process.env}
  const folder=fileURLToPath(new URL('../../../../',import.meta.url))
  const plugins=path.dirname(folder)
  if(!env.I2P_HOME&&path.basename(plugins)==='plugins'&&path.basename(path.dirname(plugins))==='Runtime'&&
      /-([a-f0-9]{12})$/.test(path.basename(folder))){
    env.I2P_HOME=path.dirname(path.dirname(plugins))
  }
  return env
}

export function namespaces(){
  const family='Image2'
  return {current:family+'Product',previous:family+'Project'}
}
export async function storeEntry(dir,suffix=''){
  const {current,previous}=namespaces()
  const entry=name=>path.join(dir,'.'+name.toLowerCase()+suffix)
  const now=entry(current),prior=entry(previous)
  if(await stat(prior)){
    if(await stat(now))throw Error('Ambiguous project storage')
    return {file:prior,header:previous+'/1\n'}
  }
  return {file:now,header:current+'/1\n'}
}

// Respect explicit paths and previously owned stores. Never claim another profile.
export function installation(env,profile,paths,io,create){
  const windows=paths.sep==='\\'
  for(const value of [profile,env.I2P_HOME,env.I2P_RUNS_ROOT].filter(Boolean)){
    if(!paths.isAbsolute(value)||(windows&&paths.parse(value).root.length<3)){
      throw Error('Use absolute I2P_HOME and I2P_RUNS_ROOT paths, including the drive on Windows.')
    }
  }
  const join=paths.join
  const {current,previous}=namespaces()
  function location(parent){
    const present=join(parent,current),prior=join(parent,previous)
    if(env.I2P_HOME||io.existsSync(present))return present
    try{
      const dir=join(prior,'Workspace'),marker=join(dir,'.'+previous.toLowerCase()+'-workspace')
      if(io.existsSync(marker)&&io.lstatSync(prior).isDirectory()&&io.lstatSync(dir).isDirectory()
        &&io.lstatSync(marker).isFile()&&io.readFileSync(marker,'utf8')===previous+'/1\n')return prior
    }catch{/* An inaccessible profile is never adopted. */}
    return present
  }
  const visible=location(profile)
  const has=(dir,file)=>io.existsSync(join(dir,file))
  let home=env.I2P_HOME||visible
  // Reuse a profile installation even if a D: drive is added later.
  if(windows&&!env.I2P_HOME&&!has(visible,'Workspace')&&!has(visible,'Runtime')){
    const drive=location('D:\\')
    // Never adopt another account's shared drive workspace. The exclusive
    // marker also tests actual write access on Windows, where W_OK is insufficient.
    const owner=join(drive,'.'+paths.basename(drive).toLowerCase()+'-profile')
    const tag=createHash('sha256').update(profile.toLowerCase()).digest('hex')
    if(io.existsSync('D:\\')){
      try{
        if(create)io.mkdirSync(drive,{recursive:true})
        if(!io.existsSync(drive))home=drive
        else if(io.lstatSync(drive).isDirectory()){
          if(!io.existsSync(owner)&&!io.readdirSync(drive).length){
            if(create)io.writeFileSync(owner,tag,{flag:'wx',mode:0o600})
            else home=drive
          }
          if(io.existsSync(owner)&&io.lstatSync(owner).isFile()&&io.readFileSync(owner,'utf8')===tag)home=drive
        }
      }catch(error){
        if(error.code==='EEXIST'&&io.readFileSync(owner,'utf8')===tag)home=drive
        // A missing or read-only drive falls back to the user profile.
      }
    }
  }
  home=paths.resolve(home)
  const base=join(home,'Workspace')
  return {home,base,runtime:join(home,'Runtime')}
}

export function localPaths(env=process.env,create=false){
  const {home,base,runtime}=installation(env,homedir(),path,disk,create)
  const standard=path.join(base,'Projects')
  const runs=path.resolve(env.I2P_RUNS_ROOT||standard)
  const store=path.relative(standard,runs)?path.join('Stores',hash(runs).slice(0,12)):''
  const dir=path.join(base,store)
  const config=path.join(home,'Config',store)
  const resources=path.join(dir,'Resources')
  const knowledge=path.join(dir,'Knowledge')
  return {home,dir,runs,runtime,config,resources,knowledge}
}

async function folder(dir){
  await fs.mkdir(dir,{recursive:true,mode:0o700})
  if(!(await fs.lstat(dir)).isDirectory())throw Error('Use a dedicated workspace directory')
  // Never replace an unrelated index in a pre-existing folder.
  const {file:marker,header}=await storeEntry(dir,'-workspace')
  if(!await stat(marker)){
    for(const file of ['index.html','.local-session','.viewer.lock','.workspace-session','.workspace.lock']){
      if(await stat(path.join(dir,file)))throw Error('Choose an empty workspace')
    }
    await fs.writeFile(marker,header,{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  if(!(await fs.lstat(marker)).isFile()||await fs.readFile(marker,'utf8')!==header)throw Error('Invalid workspace')
}

export async function prepareWorkspace({home,dir,runs,runtime,config,resources,knowledge}){
  await fs.mkdir(home,{recursive:true,mode:0o700})
  if(!(await fs.lstat(home)).isDirectory())throw Error('Use a dedicated installation directory')
  await folder(dir)
  for(const target of [runtime,config,resources,knowledge,runs]){
    await fs.mkdir(target,{recursive:true,mode:0o700})
    if(!(await fs.lstat(target)).isDirectory())throw Error('Use real directories for projects and documents')
  }
  const {file:marker,header}=await storeEntry(runs,'-journal')
  const entries=await fs.readdir(runs)
  if(entries.length && !entries.includes(path.basename(marker)))throw Error('Choose an empty dedicated project store')
  if(!entries.length){
    await fs.writeFile(marker,header,{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  if(!(await fs.lstat(marker)).isFile() || await fs.readFile(marker,'utf8')!==header)throw Error('Invalid project store')
}
