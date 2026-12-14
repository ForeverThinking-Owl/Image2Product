// Stdio bootstrap and local-only navigation. Core owns project and delivery checks.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {homedir} from 'node:os'
import {existsSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {randomUUID,createHash} from 'node:crypto'

export function configuration(runtime,script,project) {
  const env={I2P_HOME:runtime.home,I2P_RUNS_ROOT:runtime.runsRoot,I2P_WORKSPACE:runtime.workspaceRoot}
  for (const key of ['I2P_PYTHON','I2P_CAD_PYTHON','I2P_LOCAL_WEB']) if(process.env[key]) env[key]=process.env[key]
  return {mcpServers:{image2project:{command:process.execPath,args:[script,...(project?['project-mcp']:['mcp','--full'])],env}}}
}

async function save(file,body) {
  const tmp=file+'.'+randomUUID()
  await fs.writeFile(tmp,body,{flag:'wx',mode:0o600})
  try { await fs.rename(tmp,file) } finally { await fs.rm(tmp,{force:true}) }
}

// One visible home per local store. Keep existing users on their original journal.
export function localPaths(env=process.env){
  const home=path.resolve(env.I2P_HOME||path.join(homedir(),'.image2project'))
  const custom=home!==path.join(homedir(),'.image2project')
  const base=custom?path.join(home,'Workspace'):path.join(homedir(),'Image2Project')
  const previous=path.join(home,'runs')
  const standard=custom||(!existsSync(path.join(base,'Projects'))&&existsSync(previous))?previous:path.join(base,'Projects')
  const runs=path.resolve(env.I2P_RUNS_ROOT||standard)
  const suffix=createHash('sha256').update(runs).digest('hex').slice(0,12)
  const dir=runs===standard?base:path.join(base,'Stores',suffix)
  return {dir,runs}
}

async function folder(dir){
  await fs.mkdir(dir,{recursive:true,mode:0o700})
  if(!(await fs.lstat(dir)).isDirectory())throw Error('Use a dedicated workspace directory')
  // Never replace an unrelated index in a pre-existing folder.
  const marker=path.join(dir,'.image2project-workspace')
  if(!existsSync(marker)){
    for(const file of ['index.html','image2project.mcp.json','.local-session','.viewer.lock']){
      if(await fs.lstat(path.join(dir,file)).catch(e=>{if(e.code!=='ENOENT')throw e}))throw Error('Choose an empty workspace')
    }
    await fs.writeFile(marker,'Image2Project/1\n',{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  if((await fs.readFile(marker,'utf8'))!=='Image2Project/1\n')throw Error('Invalid workspace')
}

export async function refresh(dir,runs,root,python,web){
  await folder(dir)
  await fs.mkdir(runs,{recursive:true,mode:0o700})
  const script=fileURLToPath(new URL('./workspace.py',import.meta.url))
  const {pythonCandidates}=await import(pathToFileURL(path.join(root,'src/engine.js')))
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','TEMP','TMP','SYSTEMROOT','SystemRoot','USERPROFILE','LANG','LC_ALL','LC_MESSAGES','LANGUAGE'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  for(const exe of python?[python]:pythonCandidates()){
    try{
      return await new Promise((resolve,reject)=>{
        const child=spawn(exe,['-IB',script,dir,runs,root,web==='0'?'offline':'live'],
          {env,detached:true,stdio:['ignore','pipe','ignore'],windowsHide:true})
        const timer=setTimeout(()=>{child.kill();reject(Error('Workspace timeout'))},20000)
        child.once('error',err=>{clearTimeout(timer);reject(err)})
        child.once('exit',()=>{clearTimeout(timer);reject(Error('Viewer unavailable'))})
        child.stdout.once('data',buf=>{
          clearTimeout(timer)
          child.stdout.destroy()
          child.unref()
          try{resolve({index:path.join(dir,'index.html'),...JSON.parse(buf)})}catch(err){reject(err)}
        })
      })
    }catch(err){if(err.code!=='ENOENT')throw err}
  }
  throw Error('Python 3 is required')
}

export async function localHome(runtime,config,open){
  const {dir}=localPaths()
  await folder(dir)
  const mcp=path.join(dir,'image2project.mcp.json')
  await save(mcp,JSON.stringify(config,null,2)+'\n')
  const view=await runtime.workspace()
  if(open){
    const cmd=process.platform==='darwin'?'open':process.platform==='win32'?'explorer.exe':'xdg-open'
    let target=view.index
    if(view.online){
      const {url}=JSON.parse(await fs.readFile(path.join(dir,'.local-session'),'utf8'))
      if(/^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/[a-f0-9]{48}\/$/.test(url))target=url
    }
    const child=spawn(cmd,[target],{stdio:'ignore',shell:false})
    child.on('error',()=>process.stderr.write('Open the local index manually.\n'))
    child.unref()
  }
  return {ok:true,version:runtime.version,mode:'local',...view,mcp,storage:runtime.runsRoot}
}
