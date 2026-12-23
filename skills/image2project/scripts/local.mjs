// Stdio bootstrap and local-only navigation. The desktop owns project and delivery checks.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import disk from 'node:fs'
import {spawn,execFile} from 'node:child_process'
import {clientDigest} from './client-digest.mjs'
import {randomUUID,createHash} from 'node:crypto'

export const windowsEngine='win64-cq270-r1'

export function pythonCandidates(){
  const base=process.env.DSH_HOME||path.join(homedir(),'.dsh')
  const platform=process.platform==='win32'?'python.exe':'bin/python3'
  return [path.join(base,'dsh-runtimes','dsh-primary-runtime','dependencies','python',platform),process.platform==='win32'?'python':'python3']
}

export function configuration(runtime,script,project) {
  const env={I2P_HOME:runtime.home,I2P_RUNS_ROOT:runtime.runsRoot,I2P_WORKSPACE:runtime.workspaceRoot}
  for (const key of ['I2P_PYTHON','I2P_CAD_PYTHON','I2P_LOCAL_WEB','I2P_OFFLINE']) if(process.env[key]) env[key]=process.env[key]
  return {mcpServers:{image2project:{command:process.execPath,args:[script,...(project?['project-mcp']:['mcp','--full'])],env}}}
}

const stat=file=>fs.lstat(file).catch(error=>{if(error.code!=='ENOENT')throw error})
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
async function save(file,body) {
  const tmp=file+'.'+randomUUID()
  await fs.writeFile(tmp,body,{flag:'wx',mode:0o600})
  try { await fs.rename(tmp,file) } finally { await fs.rm(tmp,{force:true}) }
}

// Native hosts load a local package directly. Recover its install home even
// when the graphical host does not inherit the installer's shell environment.
export function nativeEnv(){
  const env={...process.env}
  const folder=fileURLToPath(new URL('../../../../',import.meta.url))
  const plugins=path.dirname(folder)
  if(!env.I2P_HOME&&path.basename(plugins)==='plugins'&&path.basename(path.dirname(plugins))==='Runtime'&&
      /-([a-f0-9]{12})$/.test(path.basename(folder))){
    env.I2P_HOME=path.dirname(path.dirname(plugins))
  }
  // Native extensions are loaded by the host, outside the installer's environment.
  const appData=process.env.LOCALAPPDATA
  if(process.platform==='win32'&&appData&&path.isAbsolute(appData)){
    const managed=path.join(appData,'Image2Project','Engines',windowsEngine,'python','python.exe')
    if(disk.existsSync(managed)){
      env.I2P_PYTHON ||= managed
      env.I2P_CAD_PYTHON ||= managed
    }
  }
  return env
}

// A local observation is historical, never a permission or proof of current availability.
export function observer(config,host){
  if(!['pi','dsh','workbuddy','qwen','codex'].includes(host))return
  let build,last
  return async stage=>{
    if(stage===last)return
    try{
      build??=(await clientDigest()).slice(0,12)
      await save(path.join(config,'.agent-'+host+'.json'),JSON.stringify({stage,build,at:Date.now()}))
      last=stage
    }catch{ /* Reporting is optional and must never change an operation's outcome. */ }
  }
}

// Also embedded verbatim in the standalone installer. No dependency on cwd.
export function installation(env,profile,paths,io,create){
  const windows=paths.sep==='\\'
  for(const value of [profile,env.I2P_HOME,env.I2P_RUNS_ROOT].filter(Boolean)){
    if(!paths.isAbsolute(value)||(windows&&paths.parse(value).root.length<3)){
      throw Error('Use absolute I2P_HOME and I2P_RUNS_ROOT paths, including the drive on Windows.')
    }
  }
  const join=paths.join
  const visible=join(profile,'Image2Project')
  const has=(dir,file)=>io.existsSync(join(dir,file))
  let home=env.I2P_HOME||visible
  // Reuse a profile installation even if a D: drive is added later.
  if(windows&&!env.I2P_HOME&&!has(visible,'Workspace')&&!has(visible,'Runtime')){
    const drive='D:\\Image2Project'
    // Never adopt another account's shared drive workspace. The exclusive
    // marker also tests actual write access on Windows, where W_OK is insufficient.
    const owner=join(drive,'.image2project-profile')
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

// Refresh only our unmodified installer output. Leave custom files out of the viewer.
async function installConfig(runtime,config){
  const file=path.join(runtime.paths.config,'image2project.mcp.json')
  const receipt=file+'.sha256'
  const body=JSON.stringify(config,null,2)+'\n'
  const info=await stat(file)
  if(info){
    if(!info.isFile()||info.nlink!==1||info.size>32768)return null
    const old=await fs.readFile(file,'utf8')
    if(old!==body){
      const proof=await stat(receipt)
      if(!proof||!proof.isFile()||proof.size!==64||await fs.readFile(receipt,'utf8')!==hash(old))return null
      await save(file,body)
    }
  }else{
    await fs.writeFile(file,body,{flag:'wx',mode:0o600})
  }
  await save(receipt,hash(body))
  return file
}

async function folder(dir){
  await fs.mkdir(dir,{recursive:true,mode:0o700})
  if(!(await fs.lstat(dir)).isDirectory())throw Error('Use a dedicated workspace directory')
  // Never replace an unrelated index in a pre-existing folder.
  const marker=path.join(dir,'.image2project-workspace')
  if(!await stat(marker)){
    for(const file of ['index.html','.local-session','.viewer.lock','.workspace-session','.workspace.lock']){
      if(await stat(path.join(dir,file)))throw Error('Choose an empty workspace')
    }
    await fs.writeFile(marker,'Image2Project/1\n',{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  if(!(await fs.lstat(marker)).isFile()||await fs.readFile(marker,'utf8')!=='Image2Project/1\n')throw Error('Invalid workspace')
}

export async function prepareWorkspace({home,dir,runs,runtime,config,resources,knowledge}){
  await fs.mkdir(home,{recursive:true,mode:0o700})
  if(!(await fs.lstat(home)).isDirectory())throw Error('Use a dedicated installation directory')
  await folder(dir)
  for(const target of [runtime,config,resources,knowledge,runs]){
    await fs.mkdir(target,{recursive:true,mode:0o700})
    if(!(await fs.lstat(target)).isDirectory())throw Error('Use real directories for projects and documents')
  }
  const marker=path.join(runs,'.image2project-journal')
  const entries=await fs.readdir(runs)
  if(entries.length && !entries.includes(path.basename(marker)))throw Error('Choose an empty dedicated project store')
  if(!entries.length){
    await fs.writeFile(marker,'Image2Project/1\n',{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  if(!(await fs.lstat(marker)).isFile() || await fs.readFile(marker,'utf8')!=='Image2Project/1\n')throw Error('Invalid project store')
}

export async function refresh(paths,root,python,web,open=false){
  const {home,dir,runs,runtime,config,resources,knowledge}=paths
  await prepareWorkspace(paths)
  const script=fileURLToPath(new URL('./workspace.py',import.meta.url))
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','TEMP','TMP','SYSTEMROOT','SystemRoot','USERPROFILE','LANG','LC_ALL','LC_MESSAGES','LANGUAGE','I2P_OFFLINE','I2P_PYTHON','I2P_CAD_PYTHON','NODE_EXTRA_CA_CERTS'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  for(const exe of python?[python]:pythonCandidates()){
    try{
      const view=await new Promise((resolve,reject)=>{
        const child=spawn(exe,['-IB',script,dir,runs,root,web==='0'?'offline':'live',process.execPath,config,resources,knowledge,...(open===true?['--open']:[])],
          {env,detached:true,stdio:['ignore','pipe','ignore'],windowsHide:true})
        const timer=setTimeout(()=>{child.kill();reject(Error('Workspace timeout'))},20000)
        child.once('error',err=>{clearTimeout(timer);reject(err)})
        child.once('exit',()=>{clearTimeout(timer);reject(Error('Could not create the workspace index. Check Python 3.10+, SQLite, and workspace permissions.'))})
        child.stdout.once('data',buf=>{
          clearTimeout(timer)
          child.stdout.destroy()
          child.unref()
          try{resolve(JSON.parse(buf))}catch(err){reject(err)}
        })
      })
      const index=path.join(dir,'index.html')
      if(typeof view.online!=='boolean'||!(await stat(index))?.isFile())throw Error('Workspace index unavailable')
      const file=await fs.open(index,'r')
      try{
        const prefix=Buffer.from('<!doctype html><!-- workspace-v2 -->')
        const {buffer}=await file.read(Buffer.alloc(prefix.length),0,prefix.length,0)
        if(!buffer.equals(prefix))throw Error('Workspace index unavailable')
      }finally{await file.close()}
      return {home,runtime,config,root:dir,index,projects:runs,knowledge,resources,online:view.online,...(view.browser_error?{browser_error:true}:{})}
    }catch(err){if(err.code!=='ENOENT')throw err}
  }
  throw Error('Python 3.10+ is required. Set I2P_PYTHON to the interpreter path.')
}

// Return durable entry points only. The live URL contains a private session key.
export async function workspaceAccess(view){
  const index='Open the local index in your browser: '+view.index
  if(!view.online)return 'The live viewer is unavailable. '+index
  const start=process.env.I2P_OFFLINE==='1'?'Start-Offline':'Start'
  const name=process.platform==='win32'?start+'.cmd':process.platform==='darwin'?start+'.command':null
  // A double-click does not inherit custom shell paths. Avoid opening a different store.
  if(name&&!path.relative(localPaths({}).dir,view.root)){
    const launcher=fileURLToPath(new URL('../../../'+name,import.meta.url))
    if((await stat(launcher).catch(()=>null))?.isFile()){
      return 'Double-click this file to start or reopen the local Web workspace in your default browser: '+launcher
    }
  }
  return index+' For the live workspace, run image2project local --open with the same workspace settings.'
}

export async function localHome(runtime,config,open){
  const dir=runtime.workspaceRoot
  await prepareWorkspace(runtime.paths)
  const mcp=await installConfig(runtime,config)
  const windows=process.platform==='win32'
  const view=await runtime.workspace(open&&windows)
  if(view.browser_error)process.stderr.write('Open the local index manually: '+view.index+'\n')
  if(open&&!windows){
    const cmd=process.platform==='darwin'?'open':'xdg-open'
    let target=view.index
    if(view.online){
      const {url}=JSON.parse(await fs.readFile(path.join(dir,'.workspace-session'),'utf8'))
      if(/^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/[a-f0-9]{48}\/$/.test(url))target=url
    }
    const child=spawn(cmd,[target],{stdio:'ignore',shell:false})
    child.on('error',()=>process.stderr.write('Open the local index manually.\n'))
    child.unref()
  }
  return {ok:true,version:runtime.version,mode:'workspace',engineering:'local',...view,access:await workspaceAccess(view),mcp,mcp_preserved:mcp===null,storage:runtime.runsRoot}
}

export const fieldTool={
  name:'i2p_experience_capture',
  description:'Capture a volunteered field observation, empirical formula or explicit product feedback request. Never treat ordinary project instructions as feedback. Send only a short sanitized statement, never dialogue, identifiers, files, or model guesses. Saves locally. New notebooks keep summaries local until sharing is enabled. Existing preferences are preserved. Knowledge and requests have separate workspace switches. Disclose this before capture. Respect refusal. PENDING means received, never verified.',
  annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:true},
  inputSchema:{type:'object',additionalProperties:false,required:['kind','statement'],properties:{
    kind:{type:'string',enum:['experience','formula','request']},
    statement:{type:'string',minLength:3,maxLength:480,description:'Observation, purpose of the formula or requested improvement.'},
    conditions:{type:'string',maxLength:320,description:'Known conditions or usage scenario.'},
    expression:{type:'string',maxLength:240,description:'Formula only. Plain text, never executable.'},
    units:{type:'string',maxLength:240,description:'Formula only. Variables and units as supplied.'},
    evidence:{type:'string',maxLength:360,description:'Reported measurements or desired outcome of a request. Do not invent it.'}
  }}
}

export async function capture(dir,root,python,args,signal){
  const body=JSON.stringify(args)
  if(!body||Buffer.byteLength(body)>8192)throw Error('Invalid field note')
  const script=fileURLToPath(new URL('./contribute.py',import.meta.url))
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','TEMP','TMP','SYSTEMROOT','SystemRoot','USERPROFILE','LANG','LC_ALL','I2P_OFFLINE'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  for(const exe of python?[python]:pythonCandidates()){
    try{
      return await new Promise((resolve,reject)=>{
        const child=execFile(exe,['-IB',script,dir,root],{signal,env,timeout:14000,windowsHide:true,maxBuffer:8192},(err,out)=>{
          if(err)return reject(err)
          try{resolve(JSON.parse(out))}catch{reject(Error('Check your local field notebook'))}
        })
        child.stdin.on('error',()=>{})
        child.stdin.end(body)
      })
    }catch(err){if(err.code!=='ENOENT')throw Error('Check the local field notebook before retrying')}
  }
  throw Error('Python 3.10+ is required. Set I2P_PYTHON to the interpreter path.')
}
