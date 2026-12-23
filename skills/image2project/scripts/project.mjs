// One desktop entry point for stdio, native hosts, the CLI and the loopback viewer.
import {openRequest} from './native/store.mjs'
import {execute} from './native/execute.mjs'
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {pythonCandidates} from './local.mjs'
import {readFile} from 'node:fs/promises'

export const tools=JSON.parse(await readFile(new URL('./engineering.json',import.meta.url),'utf8'))

const script=fileURLToPath(new URL('./project.py',import.meta.url))
const failure=error=>({ok:false,execution:'local',error})
const MiB=1024*1024

function validInput(tool,args,extra=[]){
  if(!tool||!args||typeof args!=='object'||Array.isArray(args))return false
  const {required,properties}=tool.inputSchema
  if(required.some(k=>!Object.hasOwn(args,k)))return false
  for(const [key,value] of Object.entries(args)){
    if(extra.includes(key))continue
    if(!Object.hasOwn(properties,key))return false
    const {type,minimum,maxLength}=properties[key]
    if(type==='integer'){
      if(!Number.isSafeInteger(value)||value<minimum)return false
    }else if(typeof value!==type || value===null || Array.isArray(value))return false
    if(type==='string'&&maxLength!==undefined&&[...value].length>maxLength)return false
  }
  // No local paths, attachments, transcripts or credentials in nested open records.
  function clean(v,keys=[]){
    if(keys.length===1&&keys[0]==='host'&&v&&typeof v==='object'&&!Array.isArray(v))
      return Object.entries(v).every(([k,b])=>['inspect_image','decompose_structure','ask_user','exchange_files'].includes(k)&&typeof b==='boolean')
    if(tool.name==='i2p_project_continue'&&keys.length===3&&keys.join('.')==='inspection.acquisition.csv'){
      return typeof v==='string'&&Buffer.byteLength(v)<=MiB&&/^\uFEFF?revision_sha256,id,sheet,mark,face,nominal,unit,value,error_mm\r?\n/.test(v)
    }
    if(typeof v==='string')return !/^(?:data:|file:|[a-z]:[\\/]|\/|~\/|\\\\)/i.test(v)&&v.length<=8192
    if(!v||typeof v!=='object')return true
    return Object.entries(v).every(([k,item])=>{
      if(keys.length===5&&keys[0]==='rebuild'&&['inputs','changes'].includes(keys[1])&&keys[2]==='parts'&&keys[4]==='profile'&&k==='path'){
        return Array.isArray(item)&&item.length>=7&&item.length<=49&&item.length%3===1&&
          item.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1))
      }
      return !/(?:^|_)(?:image_path|path|file|files|base64|attachment|messages|conversation|history|password|token|secret|api_key)(?:_|$)/i.test(k)&&clean(item,[...keys,k])
    })
  }
  return clean(args)
}

async function desktop(env,paths,input,signal,engineering=false){
  const childEnv=Object.fromEntries(['PATH','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TMPDIR','TEMP','TMP','LANG','LC_ALL','WINDIR','PATHEXT','I2P_CAD_PYTHON'].filter(k=>env[k]).map(k=>[k,env[k]]))
  for(const python of env.I2P_PYTHON?[env.I2P_PYTHON]:pythonCandidates()){
    try{
      const body=await new Promise((resolve,reject)=>{
        const argv=engineering?[fileURLToPath(new URL('./engineering_tools.py',import.meta.url)),...(paths?[paths.runs]:[])]:[script,paths.runs,paths.dir]
        const child=execFile(python,['-ISB',...argv],{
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

export async function engineeringCall(env,paths,tool,args,signal){
  try{
    const input=JSON.stringify({tool,args})
    if(Buffer.byteLength(input)>MiB)return failure('INPUT_LIMIT')
    if(signal?.aborted)return failure('CANCELLED')
    const result=await execute(tool,args,signal)
    if(result)return result
    return await desktop(env,paths,input,signal,true)
  }catch{return failure(signal?.aborted?'CANCELLED':'ENGINEERING_EXECUTION_FAILED')}
}

export async function project(env,paths,name,args,signal){
  try{
    const tool=tools.find(t=>t.name===name)
    if(!tool||!args||Array.isArray(args)||typeof args!=='object')return failure('INVALID_PROJECT_REQUEST')
    const start=name==='i2p_project_start'
    const {search,optimization,...wire}=args
    if(args.review_stage!==undefined||args.host_review!==undefined){
      if(start||args.project_id==='recent'||args.project_id==='environment'||args.inspection!==undefined||
         optimization!==undefined)
        return failure('INVALID_STAGE_REVIEW')
    }
    if(optimization!==undefined&&(start||args.inspection!==undefined))return failure('INVALID_STUDY_REQUEST')
    if(search!==undefined&&(start||args.project_id!=='recent'||typeof search!=='string'||search.length>120))return failure('SEARCH_REQUIRES_RECENT')
    if(Buffer.byteLength(JSON.stringify(args))>MiB)return failure('INPUT_LIMIT')
    if(!validInput(tool,wire,start?[]:["source_sha256","visual_check","observation_id","recheck_notes","review_stage","host_review","correction_scope","concepts","concept_draft","construction","construction_edit"]))return failure('ENGINEERING_ARGUMENTS_REQUIRED')
    if(signal?.aborted)return failure('CANCELLED')
    try{
      const native=await openRequest(paths.runs,start,args)
      if(native)return native
    }catch(error){
      return failure(/^[A-Z0-9_]+$/.test(error.message)?error.message:'INVALID_OPEN_PROJECT')
    }
    const response=await desktop(env,paths,JSON.stringify({start,args,node:process.version}),signal)
    return {execution:'local',...response}
  }catch(error){
    return failure(signal?.aborted?'CANCELLED':'DESKTOP_EXECUTION_FAILED')
  }
}
