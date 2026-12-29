// A dedicated pipe inherited from a trusted local launcher. No sockets, shell,
// endpoint selection, credentials or browser-supplied routing.
import {hostname,userInfo} from 'node:os'
import {randomUUID,randomBytes} from 'node:crypto'
import {createInterface} from 'node:readline'
import {localPaths} from '../design/storage.mjs'
import {readHead} from '../design/store.mjs'
import {loadMeta} from '../design/state.mjs'
import {attachHost} from './host.mjs'

export async function hostCommand(action,projectId,version){
  const send=data=>process.stdout.write(JSON.stringify(data)+'\n')
  if(action==='doctor')return send({version,protocol:1,transport:'private-stdio',default:'manual',paired:false,
    inputs:['callback','session','acp-v1','http','wake','schedule','embedded'],authorization:'workspace'})
  if(!['connect','status'].includes(action)||!/^[a-f0-9]{32}$/.test(projectId))throw Error('HOST_PROJECT_REQUIRED')
  const head=await readHead(localPaths(process.env).runs,projectId)
  const state=(await loadMeta(head)).workspace_binding
  if(action==='status')return send({status:state?.status??'UNBOUND',epoch:state?.epoch,online:'CHECK_CONNECTED_PIPE'})
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity})
  const challenge=randomBytes(24).toString('hex')
  let live=false,connection,peer,factory,pending
  const close=async()=>{
    live=false
    pending?.resolve({state:'UNKNOWN'})
    peer?.close()
    await connection?.close()
    lines.close()
  }
  const timer=setTimeout(()=>lines.close(),30000)
  const submit=(ref,signal)=>new Promise(resolve=>{
    const entry=pending={ref,resolve}
    signal.addEventListener('abort',()=>{if(pending===entry)pending=null;resolve({state:'UNKNOWN'})},{once:true})
    send({event:'request',ref})
  })
  send({event:'challenge',challenge,version,project_id:projectId})
  try{
    for await(const line of lines){
      if(Buffer.byteLength(line)>1048576)throw Error('INPUT_LIMIT')
      const m=JSON.parse(line)
      if(!live){
        if(m.challenge!==challenge||m.project_id!==projectId||m.protocol!==1||!['consult','propose','edit'].includes(m.scope))
          throw Error('PAIRING_FAILED')
        clearTimeout(timer)
        live=true
        const policy={projectId,userId:userInfo().username,deviceId:hostname(),sessionId:randomUUID(),
          bindingId:randomBytes(16).toString('hex'),epoch:(state?.epoch??0)+1,mode:'session',
          destination:m.destination,cost:m.cost,allowEdits:m.scope==='edit',allowProposals:m.scope==='propose',
          current:()=>live,authenticate:p=>live&&p===process.stdin}
        connection=await attachHost({policy,transport:{kind:'callback',connected:{submit}},
          register:async({connect})=>{factory=connect;return ()=>{factory=null}}})
        peer=factory(process.stdin)
        const {workspace_url}=await connection.open()
        send({event:'ready',workspace_url,tools:peer.list()})
        continue
      }
      if(m.method==='close')break
      if(m.method==='ack'&&pending&&m.ref===pending.ref){
        pending.resolve({state:['ACCEPTED','SUBMITTED'].includes(m.state)?m.state:'UNKNOWN'})
        pending=null
        continue
      }
      try{
        const result=m.method==='status'?await connection.status():await peer.call(m.method,m.params)
        send({id:m.id,result})
      }catch(error){send({id:m.id,error:error.message.split(' ')[0]})}
    }
  }finally{clearTimeout(timer);await close()}
}
