// ACP v1, a dedicated trusted local process per binding. No shell, automatic login or auto approval.
import {isAbsolute} from 'node:path'
import {spawn} from 'node:child_process'
import {StringDecoder} from 'node:string_decoder'

const presets = {
  qoder:['qoder','--acp'], dsh:['pnpm','dsh','--profile','acp'],
  qwen:['qwen','--acp'], kimi:['kimi','acp'], trae:['traecli','acp','serve'],
  gemini:['gemini','--acp'], copilot:['copilot','--acp','--stdio'],
  codebuddy:['codebuddy','--acp'], 'codebuddy-server':['codebuddy-acp-server','--acp-version','v1'],
  opencode:['opencode','acp'], vibe:['vibe-acp'], goose:['goose','acp'], grok:['grok','agent','stdio']
}
for(const v of Object.values(presets))Object.freeze(v)
export const acpProfiles=Object.freeze(presets)
const validRef=r=>typeof r==='string'&&/^[a-f0-9]{32}$/.test(r)
const absolute=p=>typeof p==='string'&&isAbsolute(p)&&!p.includes('\0')
const error=(code,status='BLOCKED')=>Object.assign(Error(code),{code,status})

// Optional launcher. Only a trusted coordinator may supply paths and a minimal allowlisted env.
// DSH's repository example must instead use connectAcpV1 with an independently validated process.
export function launchAcpV1({profile,executable,cwd,env={},...opts}){
  if(!Object.hasOwn(presets,profile)||profile==='dsh'||!absolute(executable)||!absolute(cwd)
      ||/\.(cmd|bat)$/i.test(executable))throw error('BAD_LAUNCH')
  const process=spawn(executable,presets[profile].slice(1),{
    cwd,env,shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']
  })
  return connectAcpV1(process,{...opts,cwd})
}

// process: trusted ChildProcess or compatible duplex fixture. Dedicated to one workspace and identity.
// mcp: restricted stdio server configuration, supplied by trusted code. No arbitrary host settings.
export function connectAcpV1(process,{cwd,mcp,timeoutMs=120000,onProgress=()=>{}}){
  const {stdin,stdout}=process
  let seq=0,pending,sessionId,closed=false,phase='NEW',buffer='',cancelled=false,denied=false
  const decoder=new StringDecoder('utf8'),seen=new Set()
  const notify=kind=>{try{Promise.resolve(onProgress(kind)).catch(()=>{})}catch{}}
  function stop(reason){
    if(closed)return
    closed=true;phase='CLOSED'
    if(pending){
      const last=pending;pending=undefined
      clearTimeout(last.timer)
      last.reject(error(reason,last.method==='session/prompt'?'UNKNOWN':'BLOCKED'))
    }
    try{stdin.end()}catch{}
    try{process.kill?.()}catch{}
  }
  function write(msg){
    try{stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')}
    catch{stop('ACP_IO')}
  }
  function request(method,params){
    if(closed||pending)return Promise.reject(error(closed?'CLOSED':'BUSY'))
    return new Promise((resolve,reject)=>{
      const id=++seq
      pending={id,method,resolve,reject,timer:setTimeout(()=>stop('ACP_TIMEOUT'),timeoutMs)}
      write({id,method,params})
    })
  }
  function receive(m){
    if(m?.jsonrpc!=='2.0')return stop('BAD_FRAME')
    if(m.method){
      const active=phase==='RUNNING'&&m.params?.sessionId===sessionId
      if(m.id!=null){
        if(m.method!=='session/request_permission')return write({id:m.id,error:{code:-32601,message:'Unsupported method'}})
        // Never allow privileged requests automatically. Reject once, or cancel if no safe choice.
        const options=m.params?.options
        const no=active&&!cancelled&&Array.isArray(options)&&options.find(o=>o?.kind==='reject_once'&&typeof o.optionId==='string')
        if(active){denied=true;notify('PERMISSION_BLOCKED')}
        const outcome=no?{outcome:'selected',optionId:no.optionId}:{outcome:'cancelled'}
        return write({id:m.id,result:{outcome}})
      }
      if(active&&m.method==='session/update'&&!cancelled)notify('SESSION_UPDATE')
      return
    }
    if(!pending||m.id!==pending.id)return
    if(m.error||!m.result)return stop('ACP_RPC_ERROR')
    const last=pending;pending=undefined;clearTimeout(last.timer);last.resolve(m.result)
  }
  stdout.on('data',chunk=>{
    if(closed)return
    try{
      buffer+=typeof chunk==='string'?chunk:decoder.write(chunk)
      for(let split;(split=buffer.indexOf('\n'))>=0;){
        if(split>1048576)return stop('FRAME_LIMIT')
        const line=buffer.slice(0,split).trim();buffer=buffer.slice(split+1)
        if(line)receive(JSON.parse(line))
        if(closed)return
      }
      if(buffer.length>1048576)stop('FRAME_LIMIT')
    }catch{stop('BAD_FRAME')}
  })
  for(const channel of [stdin,stdout,process])channel.on('error',()=>stop('ACP_IO'))
  process.once('exit',()=>stop('ACP_EXIT'))
  stdout.once('end',()=>stop('ACP_EOF'))
  stdout.once('close',()=>stop('ACP_EOF'))
  async function open(){
    if(phase!=='NEW')throw error(phase)
    phase='OPENING'
    try{
      if(!absolute(cwd)||!absolute(mcp?.command)||!Array.isArray(mcp.args)
          ||!mcp.args.every(v=>typeof v==='string'&&!v.includes('\0'))
          ||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>2147483647)throw error('BAD_BINDING')
      const server={name:'imagine2product',command:mcp.command,args:[...mcp.args],env:[]}
      const hello=await request('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'imagine2product',version:'1'}})
      if(hello.protocolVersion!==1)throw error('NOT_V1')
      const result=await request('session/new',{cwd,mcpServers:[server]})
      if(closed||typeof result.sessionId!=='string'||!result.sessionId)throw error('NO_SESSION')
      sessionId=result.sessionId
      phase='READY'
      return {sessionId,protocolVersion:1}
    }catch(e){stop('OPEN_FAILED');throw e}
  }
  async function submit(ref){
    if(!validRef(ref))throw error('BAD_REF')
    if(phase!=='READY')throw error(phase==='RUNNING'?'BUSY':phase)
    if(seen.has(ref))throw error('DUPLICATE')
    seen.add(ref);phase='RUNNING';cancelled=denied=false
    try{
      const text='Imagine2Product. Use resolve_workspace_request for this bound reference only: '+ref
      const result=await request('session/prompt',{sessionId,prompt:[{type:'text',text}]})
      const reason=result.stopReason
      if(!['end_turn','max_tokens','max_turn_requests','refusal','cancelled'].includes(reason)){
        stop('UNKNOWN_STOP');throw error('UNKNOWN_STOP','UNKNOWN')
      }
      return {status:'ACCEPTED',stopReason:reason,permissionDenied:denied,cancelRequested:cancelled,reconcile:true}
    }finally{if(!closed)phase='READY'}
  }
  function cancel(){
    if(phase!=='RUNNING'||cancelled||pending?.method!=='session/prompt')return false
    cancelled=true
    write({method:'session/cancel',params:{sessionId}})
    return true
  }
  return {open,submit,cancel,dispose:()=>stop('DISPOSED'),get phase(){return phase}}
}
