// One desktop entry point for stdio, native hosts, the CLI and the loopback viewer.
import {openRequest,readHead} from './native/store.mjs'
import {execute} from './native/execute.mjs'
import {mutate,describe,recent,evidence} from './native/journal.mjs'
import {observe} from './native/observe.mjs'
import {handoff} from './native/handoff.mjs'
import {readFile} from 'node:fs/promises'

export const tools=JSON.parse(await readFile(new URL('./engineering.json',import.meta.url),'utf8'))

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

export async function engineeringCall(env,paths,tool,args,signal){
  try{
    const input=JSON.stringify({tool,args})
    if(Buffer.byteLength(input)>MiB)return failure('INPUT_LIMIT')
    if(signal?.aborted)return failure('CANCELLED')
    const result=await execute(tool,args,signal)
    if(result)return result
    if(!paths)return failure('PROJECT_REQUIRED')
    if(tool==='i2p_record')return await evidence(paths.runs,args,signal)
    if(tool==='i2p_artifact'){
      const {project_id,expected_revision,expected_revision_sha256}=args
      const scope={project_id,expected_revision,expected_revision_sha256}
      if(args.method==='drawing.pdf')return await handoff(paths.runs,{...scope,request_id:args.request_id,handoff:{action:'prepare',plan:args.inputs}})
      const {pinned,digest,bytesAt}=await import('./native/journal.mjs')
      const {item,data}=await pinned(await readHead(paths.runs,project_id),scope)
      if(data.method!==args.method||digest(data.inputs)!==digest(args.inputs))return failure('MODEL_MISMATCH')
      const report=JSON.parse(await bytesAt(item,'outputs/geometry.json'))
      for(const key of ['outputs/assembly.step','outputs/model.glb'])await bytesAt(item,key)
      return {ok:true,revision_sha256:item.pin,report:report.report,artifacts:report.artifacts,production_release:'NONE'}
    }
    return failure('UNKNOWN_TOOL')
  }catch(e){return failure(signal?.aborted?'CANCELLED':/^[A-Z_]+$/.test(e.message)?e.message:'ENGINEERING_EXECUTION_FAILED')}
}

export async function project(env,paths,name,args,signal){
  try{
    const tool=tools.find(t=>t.name===name)
    if(!tool||!args||Array.isArray(args)||typeof args!=='object')return failure('INVALID_PROJECT_REQUEST')
    const start=name==='i2p_project_start'
    const {search,...wire}=args
    if(search!==undefined&&(start||args.project_id!=='recent'||typeof search!=='string'||search.length>120))return failure('SEARCH_REQUIRES_RECENT')
    if(Buffer.byteLength(JSON.stringify(args))>MiB)return failure('INPUT_LIMIT')
    if(!validInput(tool,wire))return failure('ENGINEERING_ARGUMENTS_REQUIRED')
    if(signal?.aborted)return failure('CANCELLED')
    try{
      const native=await openRequest(paths.runs,start,args)
      if(native)return native
    }catch(error){
      return failure(/^[A-Z0-9_]+$/.test(error.message)?error.message:'INVALID_OPEN_PROJECT')
    }
    const root=paths.runs
    if(args.project_id==='recent')return {ok:true,projects:(await recent(root)).filter(r=>!search||r.brief.includes(search))}
    const head=await readHead(root,args.project_id)
    if(args.design_result||args.rebuild||args.restore_revision)return await mutate(root,args,signal)
    if(args.observation)return await observe(head,args)
    if(args.handoff)return await handoff(root,args)
    if(args.expected_revision!==undefined&&args.expected_revision!==head.doc.revision)return failure('STALE_REVISION')
    if(args.expected_revision_sha256!==undefined&&args.expected_revision_sha256!==head.doc.head)return failure('REVISION_MISMATCH')
    if(!Object.keys(args).every(k=>['project_id','expected_revision','expected_revision_sha256','request_id','reply','brief'].includes(k))||
       !['resume','history',''].includes(args.reply??''))return failure('UNSUPPORTED_PROJECT_ACTION')
    return await describe(head,args.reply==='history')
  }catch(error){
    return failure(signal?.aborted?'CANCELLED':/^[A-Z0-9_. -]{1,90}$/.test(error.message)?error.message:'DESKTOP_EXECUTION_FAILED')
  }
}
