// Only the service computes. Locally, publish verified individual files and pointers.
import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

const readJSON=async name=>JSON.parse(await fs.readFile(new URL(name,import.meta.url),'utf8'))
const lock=await readJSON('core.lock.json')
export const tools=await readJSON('engineering.json')
const sha=b=>createHash('sha256').update(b).digest('hex')
const pin=/^[a-f0-9]{64}$/, id=/^[a-f0-9]{32}$/
const MiB=1024**2
const fail=code=>{throw Object.assign(Error(code),{remoteCode:code})}
const stat=file=>fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
async function directory(parent,name){
  const dir=path.join(parent,name)
  await fs.mkdir(dir,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e})
  if(!(await fs.lstat(dir)).isDirectory())fail('UNSAFE_DIRECTORY')
  return dir
}
async function read(file,max=64*MiB){
  const info=await fs.lstat(file)
  if(!info.isFile()||info.nlink!==1||info.size>max)fail('UNSAFE_FILE')
  return fs.readFile(file)
}
async function save(file,bytes){
  const tmp=file+'.'+randomUUID()
  try{
    await fs.writeFile(tmp,bytes,{flag:'wx',mode:0o600,flush:true})
    await fs.rename(tmp,file)
  }finally{await fs.rm(tmp,{force:true})}
}

async function identity(dir,origin){
  const file=path.join(dir,'.engineering-'+sha(origin).slice(0,16))
  if(!await stat(file)){
    await fs.writeFile(file,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600,flush:true})
      .catch(e=>{if(e.code!=='EEXIST')throw e})
  }
  const token=(await read(file,64)).toString()
  if(!pin.test(token))fail('INVALID_WORKSPACE_KEY')
  return token
}

const permitted=/^(?:[a-f0-9]{64}\/(?:project\.json|index\.html)|overview-[a-f0-9]{64}\.html|audit-[a-f0-9]{64}\/(?:audit\.html|audit\.json|risks\.csv|traceability\.csv)|dir-[a-f0-9]{32}\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*\.(?:json|html|csv|pdf|dxf|step|glb|svg|png|webp|txt|jpg|jpeg))$/
async function publish(runs,result,inventory,syncAsset){
  const {head,delivery,entries,roles}=inventory
  if(!id.test(result.project_id)||!pin.test(head)||!Array.isArray(entries)||entries.length>2048)fail('BAD_INVENTORY')
  const parent=path.basename(runs)==='Projects'&&await stat(path.join(runs,'.image2project-journal'))&&
    !await stat(path.join(runs,'.projects-v2'))?runs:await directory(runs,'.projects-v2')
  const dir=await directory(parent,result.project_id)
  const files=new Map()
  let size=0
  for(const {name,digest,size:bytes} of entries){
    if(!permitted.test(name)||!pin.test(digest)||files.has(name)||!Number.isSafeInteger(bytes)||bytes<0||
        bytes>64*MiB||(size+=bytes)>512*MiB)fail('BAD_INVENTORY')
    const parts=name.split('/')
    if(parts.length===2)await directory(dir,parts[0])
    const target=path.join(dir,name)
    files.set(name,{target,digest})
    if(await stat(target)){
      if(sha(await read(target))!==digest)fail('LOCAL_FILE_CHANGED')
      continue
    }
    const body=await syncAsset(digest,bytes)
    if(body.length!==bytes||sha(body)!==digest)fail('DIGEST_MISMATCH')
    await save(target,body)
  }
  function checked(name,digest){
    const asset=files.get(name)
    if(!asset||asset.digest!==digest)fail('BAD_INVENTORY')
    return asset.target
  }
  let current=head, revision=result.revision
  const chain=new Set()
  while(current){
    if(!pin.test(current)||chain.has(current))fail('BAD_REVISION')
    chain.add(current)
    const doc=JSON.parse(await read(checked(current+'/project.json',current)))
    if(doc.project_id!==result.project_id||doc.revision!==revision--)fail('BAD_REVISION')
    checked(current+'/index.html',doc.page_sha256)
    current=doc.parent
  }
  if(revision!==0)fail('BAD_REVISION')
  const pointers={}
  for(const [key,name] of Object.entries(roles)){
    if(key==='folder')continue
    if(!files.has(name))fail('BAD_ROLE')
    pointers[key]=files.get(name).target
  }
  if(delivery){
    const folder=delivery.slice(0,36)
    if(!/^dir-[a-f0-9]{96}$/.test(delivery)||roles.folder!==folder)fail('BAD_DELIVERY')
    const m=JSON.parse(await read(checked(folder+'/manifest.json',delivery.slice(36))))
    if(m.revision_sha256!==head||m.files['project.json']!==head)fail('BAD_DELIVERY')
    for(const [name,digest] of Object.entries(m.files))checked(folder+'/'+name,digest)
    pointers.folder=path.join(dir,folder)
    if((await fs.readdir(pointers.folder)).length!==Object.keys(m.files).length+1)fail('BAD_DELIVERY')
  }
  // Never rewind a concurrent edit or replace an unrelated pre-upgrade project.
  const headFile=path.join(dir,'HEAD')
  const guard=path.join(dir,'.publish.lock')
  const handle=await fs.open(guard,'wx',0o600).catch(()=>fail('WORKSPACE_BUSY'))
  try{
    if(await stat(headFile)&&!chain.has((await read(headFile,64)).toString()))fail('LOCAL_HISTORY_CONFLICT')
    if(delivery)await save(path.join(dir,'delivery-'+head),delivery)
    await save(headFile,head)
  }finally{await handle.close();await fs.rm(guard,{force:true})}
  result.files=pointers
}

function validInput(tool,args){
  if(!tool||!args||typeof args!=='object'||Array.isArray(args))return false
  if(Object.keys(args).some(k=>!Object.hasOwn(tool.inputSchema.properties,k)))return false
  // No local paths, attachments, transcripts or credentials in nested open records.
  function clean(v){
    if(typeof v==='string')return !/^(?:data:|file:|[a-z]:[\\/]|\/|~\/|\\\\)/i.test(v)&&v.length<=8192
    if(!v||typeof v!=='object')return true
    return Object.entries(v).every(([k,item])=>!/(?:^|_)(?:image_path|path|file|files|base64|attachment|messages|conversation|history|password|token|secret|api_key)(?:_|$)/i.test(k)&&clean(item))
  }
  return clean(args)
}

export async function engineering(env,dir,runs,name,args,signal){
  const remote={execution:'remote',local_fallback:false}
  let job,stage='connect'
  try{
    if(env.I2P_OFFLINE==='1')fail('REMOTE_REQUIRED')
    if(!validInput(tools.find(t=>t.name===name),args))fail('ENGINEERING_ARGUMENTS_REQUIRED')
    const origin=env.I2P_ENGINEERING_ORIGIN||'https://foreverthinking.cn'
    const url=new URL(origin)
    if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password)fail('INVALID_ENGINEERING_ORIGIN')
    const body=JSON.stringify({protocol:lock.protocol,tool:name,arguments:args})
    if(Buffer.byteLength(body)>MiB)fail('INPUT_LIMIT')
    const token=await identity(dir,origin)
    const timeout=AbortSignal.timeout(600000)
    const abort=signal&&typeof AbortSignal.any==='function'?AbortSignal.any([timeout,signal]):timeout
    if(signal?.aborted)fail('CANCELLED')
    const key=args.request_id?sha(name+':'+args.request_id):randomUUID()
    async function request(suffix,post=false,bytes,digest){
      if(signal?.aborted)fail('CANCELLED')
      const headers={'X-I2P-Workspace':token,'X-I2P-Core':lock.commit}
      if(digest)headers['X-I2P-Result']=digest
      if(post)Object.assign(headers,{'Content-Type':'application/json','Idempotency-Key':key})
      const response=await fetch(origin+'/engineering/v1/jobs'+suffix,{
        method:post||digest?'POST':'GET',headers,body:post?body:undefined,redirect:'error',signal:abort
      })
      const limit=response.ok&&bytes!==undefined?bytes:20*MiB
      let length=0
      const chunks=[]
      for await(const chunk of response.body){
        if((length+=chunk.length)>limit)fail('OUTPUT_LIMIT')
        chunks.push(chunk)
      }
      const data=Buffer.concat(chunks)
      if(response.ok&&bytes!==undefined)return data
      const json=JSON.parse(data)
      if(!response.ok)fail(/^[A-Z_]{2,60}$/.test(json.error?.code)?json.error.code:'REMOTE_REJECTED')
      return json
    }
    job=(await request('',true)).id
    if(!id.test(job))fail('INVALID_JOB')
    stage='poll'
    for(let wait=250;;wait=Math.min(2000,wait*1.5)){
      await delay(wait,null,{signal:abort})
      const record=await request('/'+job)
      if(record.id!==job)fail('INVALID_JOB')
      if(['RUNNING','QUEUED'].includes(record.state))continue
      const {reply,inventory}=record
      if(record.core!==lock.commit||reply?.protocol!==lock.protocol)fail('REMOTE_OUTCOME_UNKNOWN')
      const r=reply.result
      if(!r)fail(reply.error?.code||'REMOTE_OUTCOME_UNKNOWN')
      if(r.ok&&id.test(r.project_id)){
        if(record.state!=='SUCCEEDED'||!reply.ok||!inventory)fail('MISSING_INVENTORY')
        stage='sync'
        await publish(runs,r,inventory,(digest,bytes)=>request('/'+job,false,bytes,digest))
      }
      return {...r,...remote,remote_ttl_seconds:record.ttl_seconds}
    }
  }catch(error){
    const code=error.remoteCode||(signal?.aborted?'CANCELLED':stage==='sync'?'LOCAL_SYNC_INCOMPLETE':'ENGINEERING_UNAVAILABLE')
    const guidance={
      REMOTE_REQUIRED:'Engineering requires a network connection. Offline viewing remains available.',
      PROJECT_EXPIRED:'Keep the local copy. Start with a new selection and request fresh review.',
      ENGINEERING_ARGUMENTS_REQUIRED:'Use concise engineering inputs without attachments, transcripts, private paths or secrets.',
      DESKTOP_LIMIT:'The service is at capacity or paused. Do not retry automatically.',
      LOCAL_HISTORY_CONFLICT:'Keep the existing local history and select a new product identifier.',
      LOCAL_FILE_CHANGED:'Preserve the modified local copy separately before restoring the original.',
      UPDATE_REQUIRED:'Use a desktop release matching the engineering service.'
    }
    return {ok:false,...remote,error:code,stage,...(job?{job}:{}),next:guidance[code]||
      'Keep local files. Check the remote service and resume the project before repeating an edit or export.'}
  }
}
