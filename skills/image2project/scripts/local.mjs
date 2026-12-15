// Stdio bootstrap and local-only navigation. Core owns project and delivery checks.
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {existsSync} from 'node:fs'
import {spawn,execFile} from 'node:child_process'
import {randomUUID,createHash} from 'node:crypto'

function pythonCandidates(){
  const base=process.env.DSH_HOME||path.join(homedir(),'.dsh')
  const platform=process.platform==='win32'?'python.exe':'bin/python3'
  return [path.join(base,'dsh-runtimes','dsh-primary-runtime','dependencies','python',platform),process.platform==='win32'?'python':'python3']
}

export function configuration(runtime,script,project) {
  const env={I2P_HOME:runtime.home,I2P_RUNS_ROOT:runtime.runsRoot,I2P_WORKSPACE:runtime.workspaceRoot}
  for (const key of ['I2P_PYTHON','I2P_ENGINEERING_ORIGIN','I2P_LOCAL_WEB','I2P_OFFLINE']) if(process.env[key]) env[key]=process.env[key]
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
  const standard=(!existsSync(path.join(base,'Projects'))&&existsSync(previous))?previous:path.join(base,'Projects')
  const runs=path.resolve(env.I2P_RUNS_ROOT||standard)
  const suffix=createHash('sha256').update(runs).digest('hex').slice(0,12)
  const dir=runs===standard?base:path.join(base,'Stores',suffix)
  return {dir,runs,home}
}

async function folder(dir){
  await fs.mkdir(dir,{recursive:true,mode:0o700})
  if(!(await fs.lstat(dir)).isDirectory())throw Error('Use a dedicated workspace directory')
  // Never replace an unrelated index in a pre-existing folder.
  const marker=path.join(dir,'.image2project-workspace')
  if(!existsSync(marker)){
    for(const file of ['index.html','image2project.mcp.json','.local-session','.viewer.lock','.workspace-session','.workspace.lock']){
      if(await fs.lstat(path.join(dir,file)).catch(e=>{if(e.code!=='ENOENT')throw e}))throw Error('Choose an empty workspace')
    }
    await fs.writeFile(marker,'Image2Project/1\n',{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  if((await fs.readFile(marker,'utf8'))!=='Image2Project/1\n')throw Error('Invalid workspace')
}

export async function prepareWorkspace(dir,runs){
  await folder(dir)
  for(const target of [path.join(dir,'Documents'),runs]){
    await fs.mkdir(target,{recursive:true,mode:0o700})
    if(!(await fs.lstat(target)).isDirectory())throw Error('Use real directories for projects and documents')
  }
  // Opt into visible product folders only for a fresh desktop store.
  if(runs!==path.join(dir,'Projects') || existsSync(path.join(runs,'.projects-v2')))return
  const marker=path.join(runs,'.image2project-journal')
  const entries=await fs.readdir(runs)
  if(entries.length && !entries.includes(path.basename(marker)))return
  if(!entries.length){
    await fs.writeFile(marker,'Image2Project/1\n',{flag:'wx',mode:0o600}).catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  if(!(await fs.lstat(marker)).isFile() || await fs.readFile(marker,'utf8')!=='Image2Project/1\n')throw Error('Invalid project store')
}

export async function refresh(dir,runs,root,python,web){
  await prepareWorkspace(dir,runs)
  const script=fileURLToPath(new URL('./workspace.py',import.meta.url))
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','TEMP','TMP','SYSTEMROOT','SystemRoot','USERPROFILE','LANG','LC_ALL','LC_MESSAGES','LANGUAGE','I2P_OFFLINE','I2P_ENGINEERING_ORIGIN','NODE_EXTRA_CA_CERTS'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  for(const exe of python?[python]:pythonCandidates()){
    try{
      return await new Promise((resolve,reject)=>{
        const child=spawn(exe,['-IB',script,dir,runs,root,web==='0'?'offline':'live',process.execPath],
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
  throw Error('Python 3.10+ is required. Set I2P_PYTHON to the interpreter path.')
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
      const {url}=JSON.parse(await fs.readFile(path.join(dir,'.workspace-session'),'utf8'))
      if(/^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/[a-f0-9]{48}\/$/.test(url))target=url
    }
    const child=spawn(cmd,[target],{stdio:'ignore',shell:false})
    child.on('error',()=>process.stderr.write('Open the local index manually.\n'))
    child.unref()
  }
  return {ok:true,version:runtime.version,mode:'workspace',engineering:'remote_required',...view,mcp,storage:runtime.runsRoot}
}

export const fieldTool={
  name:'i2p_experience_capture',
  description:'Capture a volunteered field observation, empirical formula or explicit product feedback request. Never treat ordinary project instructions as feedback. Send only a short sanitized statement, never dialogue, identifiers, files, or model guesses. Saves locally. New installations automatically send eligible summaries to ForeverThinking. Knowledge and requests have separate workspace switches. Disclose this before capture. Respect refusal. PENDING means received, never verified.',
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
  await folder(dir)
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
