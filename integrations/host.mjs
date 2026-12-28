// Trusted bootstrap only. No automatic discovery, process launch, or credential lookup.
import {createSession} from '../src/agent/session.mjs'
import {connectAcpV1} from './adapters/acp.mjs'
import {createSessionSender} from './adapters/sessions.mjs'
import {createHttpSender} from './adapters/http.mjs'
import {createQoderWake} from './adapters/qoderwake.mjs'

export async function attachHost({env,policy,transport,register}){
  const {kind,binding={},connected,options={},busy}=transport
  const {projectId,bindingId,epoch,current,mode}=policy
  if(!mode||typeof register!=='function'||typeof current!=='function')throw Error('BINDING_REQUIRED')
  const identity=Object.freeze({projectId,bindingId,epoch})
  let host,sender,unregister,ready=false,closed=false
  const live=()=>ready&&!closed&&current(identity)===true
  const reserved=async ref=>live()&&await host.isReserved(ref)&&live()
  const authorize=async token=>({...token,reserved:await reserved(token.ref),busy:busy?.()??false})
  const close=async()=>{
    if(closed)return
    closed=true
    try{await unregister?.()}finally{
      try{sender?.dispose?.()}finally{await host?.close()}
    }
  }
  try{
    let sessionId=policy.sessionId,submit
    const target={...binding,...identity,sessionId}
    if(kind==='acp'){
      if(mode==='embedded'||options.restricted!==true)throw Error('PRIVATE_BRIDGE_REQUIRED')
      sender=connectAcpV1(connected,options)
      sessionId=(await sender.open()).sessionId
      submit=async(ref,signal)=>{
        if(!await reserved(ref)||signal.aborted)return {state:'BLOCKED'}
        const cancel=()=>sender.cancel()
        signal.addEventListener('abort',cancel,{once:true})
        try{return await sender.submit(ref)}finally{signal.removeEventListener('abort',cancel)}
      }
    }else if(kind==='session'){
      if(['qoder-app','doubao-app','codebuddy-web'].includes(binding.route)!==(mode==='embedded'))
        throw Error('ACTION_MODE_MISMATCH')
      sender=createSessionSender(target,connected,{authorize,current:live,timeoutMs:options.timeoutMs})
      submit=(ref,signal,event)=>sender(ref,{event})
    }else if(kind==='http'&&mode!=='embedded'){
      sender=createHttpSender(target,{...options,revalidate:(_,ref)=>reserved(ref)})
      submit=ref=>sender(ref)
    }else if(kind==='wake'&&mode!=='embedded'){
      sender=createQoderWake(target,{...options,authorize,current:live})
      submit=ref=>sender.send(ref)
    }else if(kind==='callback'&&typeof connected?.submit==='function'){
      submit=async(ref,signal,event)=>await reserved(ref)&&!signal.aborted?
        connected.submit(ref,signal,event):{state:'BLOCKED'}
    }else throw Error('TRANSPORT_REQUIRED')
    host=await createSession({env,workspaceTrigger:{...policy,sessionId,current:live,submit,
      transportKey:[kind,binding.route,policy.transportKey]}})
    // Register a factory on an authenticated backend, never on the workspace HTTP server.
    // The backend supplies the real caller and unregisters tools on disconnect.
    unregister=await register({sessionId,connect:host.connectWorkspace})
    if(typeof unregister!=='function')throw Error('DISPOSER_REQUIRED')
    ready=true
    return {open:()=>host.call('open_living_workspace',{project_id:projectId}),click:host.dispatchClick,close}
  }catch(error){await close();throw error}
}
