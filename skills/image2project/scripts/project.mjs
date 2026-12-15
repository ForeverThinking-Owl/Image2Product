// One desktop entry point for stdio, native hosts, the CLI and the loopback viewer.
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {pythonCandidates} from './local.mjs'
import {engineering,measurements,tools,validInput} from './remote.mjs'

const script=fileURLToPath(new URL('./project.py',import.meta.url))
const failure=error=>({ok:false,execution:'local',error})
const MiB=1024*1024

async function desktop(env,paths,input,signal){
  const childEnv=Object.fromEntries(['PATH','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TMPDIR','TEMP','TMP','LANG','LC_ALL','WINDIR','PATHEXT','I2P_CAD_PYTHON'].filter(k=>env[k]).map(k=>[k,env[k]]))
  for(const python of env.I2P_PYTHON?[env.I2P_PYTHON]:pythonCandidates()){
    try{
      const body=await new Promise((resolve,reject)=>{
        const child=execFile(python,['-ISB',script,paths.runs,paths.dir],{
          env:childEnv,encoding:'utf8',windowsHide:true,signal,timeout:510000,maxBuffer:16*MiB
        },(error,stdout)=>error?reject(error):resolve(stdout))
        child.stdin.on('error',()=>{}) // execFile reports startup and exit failures
        child.stdin.end(input)
      })
      return JSON.parse(body)
    }catch(error){
      if(error.code!=='ENOENT')throw error
    }
  }
  return failure('PYTHON_REQUIRED')
}

export async function project(env,paths,name,args,signal){
  try{
    const tool=tools.find(t=>t.name===name)
    if(!tool||!args||Array.isArray(args)||typeof args!=='object')return failure('INVALID_PROJECT_REQUEST')
    const start=name==='i2p_project_start'
    const {search,optimization,...wire}=args
    const localStudy=optimization!==undefined||(!start&&typeof args.reply==='string'&&
      ['optimize','优化','design plan','设计决策','验证计划','失败追溯'].includes(args.reply.trim().toLowerCase().replace(/[。.!！]+$/u,'')))
    if(localStudy&&(start||!(/^[a-f0-9]{32}$/).test(args.project_id)||args.inspection!==undefined))
      return failure('OPTIMIZATION_REQUIRES_LOCAL_PROJECT')
    if(search!==undefined&&(start||args.project_id!=='recent'||typeof search!=='string'||search.length>120))return failure('SEARCH_REQUIRES_RECENT')
    if(Buffer.byteLength(JSON.stringify(args))>MiB)return failure('INPUT_LIMIT')
    if(!validInput(tool,wire))return failure('ENGINEERING_ARGUMENTS_REQUIRED')
    if(!start&&args.inspection?.acquisition?.csv!==undefined)args=await measurements(args,paths.runs)
    const input=JSON.stringify({start,args,node:process.version,offline:env.I2P_OFFLINE==='1',
      remote:env.I2P_PROJECT_BACKEND==='remote'})
    const response=await desktop(env,paths,input,signal)
    // Only the desktop router may select v1. A local exception never sends inputs.
    if(response.route==='v1'){
      if(localStudy)return failure('OPTIMIZATION_REQUIRES_LOCAL_PROJECT')
      if(args.changes?.design_constraints!==undefined)return failure('CONSTRAINTS_REQUIRE_LOCAL_PROJECT')
      if(args.changes?.stability!==undefined||args.changes?.floor_contacts_mm!==undefined)return failure('STABILITY_REQUIRES_LOCAL_PROJECT')
      if(env.I2P_OFFLINE==='1')return failure('LEGACY_REMOTE_REQUIRED')
      return engineering(env,paths.config,paths.runs,name,args,signal)
    }
    return {execution:'local',...response}
  }catch(error){
    return failure(signal?.aborted?'CANCELLED':error.remoteCode||'DESKTOP_EXECUTION_FAILED')
  }
}
