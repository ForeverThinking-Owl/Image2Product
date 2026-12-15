// Legacy v1 projects only. Locally, publish verified individual files and pointers.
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

const permitted=/^(?:inspection-[a-f0-9]{64}\/(?:manifest\.json|event\.json|inspection-record\.json|inspection\.html|inspection-results\.csv|findings\.csv)|[a-f0-9]{64}\/(?:project\.json|index\.html)|overview-[a-f0-9]{64}\.html|audit-[a-f0-9]{64}\/(?:audit\.html|audit\.json|risks\.csv|traceability\.csv)|dir-[a-f0-9]{32}\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*\.(?:json|html|csv|pdf|dxf|step|glb|svg|png|webp|txt|jpg|jpeg))$/
async function publish(runs,result,inventory,syncAsset){
  const {head,delivery,entries,roles}=inventory
  if(!id.test(result.project_id)||!pin.test(head)||!Array.isArray(entries)||entries.length>2048)fail('BAD_INVENTORY')
  const parent=path.basename(runs)==='Projects'&&await stat(path.join(runs,'.image2project-journal'))&&
    !await stat(path.join(runs,'.projects-v2'))?runs:await directory(runs,'.projects-v2')
  const dir=await directory(parent,result.project_id)
  if(await stat(path.join(dir,'.local-core')))fail('LOCAL_PROJECT_CONFLICT')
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
  const {inspection}=inventory
  if(result.inspection&&!inspection)fail('INSPECTION_NOT_SAVED')
  if(inspection){
    let cursor=inspection, number=result.inspection?.event
    const proofFiles=['event.json','inspection-record.json','inspection.html','inspection-results.csv','findings.csv']
    if(!pin.test(cursor)||roles.inspection_report!=='inspection-'+cursor+'/inspection.html'||
       !Number.isInteger(number)||number<1||number>24)fail('BAD_INSPECTION')
    let history
    while(cursor){
      if(!pin.test(cursor)||number<1)fail('BAD_INSPECTION')
      const prefix='inspection-'+cursor+'/'
      const m=JSON.parse(await read(checked(prefix+'manifest.json',cursor)))
      if(m.project_id!==result.project_id||Object.keys(m.files).length!==proofFiles.length)fail('BAD_INSPECTION')
      for(const name of proofFiles)checked(prefix+name,m.files[name])
      const proof=JSON.parse(await read(checked(prefix+'inspection-record.json',m.files['inspection-record.json'])))
      const event=JSON.parse(await read(checked(prefix+'event.json',m.files['event.json'])))
      history??=proof.history
      if(proof.project_id!==result.project_id||proof.state.case_id!==result.inspection.case_id||
          proof.state.event!==number||proof.revision!==event.revision||proof.state.revision_sha256!==event.pin||
          !chain.has(event.pin)||proof.history.length!==number||
          JSON.stringify(history[number-1])!==JSON.stringify(event))fail('BAD_INSPECTION')
      cursor=m.parent
      number--
    }
    if(number!==0)fail('BAD_INSPECTION')
  }
  // Never rewind a concurrent edit or replace an unrelated pre-upgrade project.
  const headFile=path.join(dir,'HEAD')
  const guard=path.join(dir,'.publish.lock')
  const handle=await fs.open(guard,'wx',0o600).catch(()=>fail('WORKSPACE_BUSY'))
  try{
    if(await stat(path.join(dir,'.local-core')))fail('LOCAL_PROJECT_CONFLICT')
    if(await stat(headFile)&&!chain.has((await read(headFile,64)).toString()))fail('LOCAL_HISTORY_CONFLICT')
    if(result.cases&&Array.isArray(result.cases.current)){
      const cases=result.cases.current.map(({case_id,event})=>({case_id,event}))
      if(cases.every(c=>/^[a-z0-9][a-z0-9_-]{0,59}$/i.test(c.case_id)&&Number.isInteger(c.event))){
        await save(path.join(dir,'cases-'+head),JSON.stringify({cases,total:result.cases.current_count}))
      }
    }
    if(inspection)await save(path.join(dir,'evidence-'+inspection),inspection)
    if(Number.isSafeInteger(result.remote_expires_at))await save(path.join(dir,'remote-expiry'),String(result.remote_expires_at))
    if(delivery)await save(path.join(dir,'delivery-'+head),delivery)
    await save(headFile,head)
  }finally{await handle.close();await fs.rm(guard,{force:true})}
  result.files=pointers
}

// Strip unfilled rows only after checking ALL supplied template cells and identities.
export async function measurements(args,runs){
  const {inspection}=args, {acquisition}=inspection
  if(!id.test(args.project_id)||!Number.isInteger(args.expected_revision)||'readings' in acquisition)fail('BAD_MEASUREMENTS')
  const rows=acquisition.csv.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n')
  const filled=[rows.shift()],seen=new Set()
  let revision
  const numeric=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/
  for(const line of rows){
    const cells=line.split(',')
    const [ref,key,sheet,mark,face,nominal,unit,value,error]=cells
    revision??=ref
    if(cells.length!==9||ref!==revision||!pin.test(ref)||seen.has(key)||
       !/^[A-Za-z0-9_][A-Za-z0-9_./:-]{0,240}$/.test(key)||key.includes('..')||
       ![sheet,mark,face].every(v=>/^[a-z0-9_.-]{0,96}$/i.test(v))||
       !(unit==='mm'?numeric.test(nominal)&&(!value||numeric.test(value))&&(!error||value&&numeric.test(error)):
         unit==='flag'&&/^(true|false)$/i.test(nominal)&&(!value||/^(true|false)$/i.test(value))&&!error))fail('BAD_MEASUREMENTS')
    seen.add(key)
    if(value)filled.push(line)
  }
  if(filled.length===1)fail('BAD_MEASUREMENTS')
  const nested=path.join(runs,'.projects-v2')
  const parent=await stat(nested)?nested:runs
  const folder=path.join(parent,args.project_id)
  if(await stat(folder)){
    if(!(await stat(parent)).isDirectory()||!(await stat(folder)).isDirectory()||
       (await read(path.join(folder,'HEAD'),64)).toString()!==revision)fail('BAD_MEASUREMENTS')
    const file=path.join(folder,revision,'project.json')
    const raw=await read(file)
    if(sha(raw)!==revision||JSON.parse(raw).revision!==args.expected_revision)fail('BAD_MEASUREMENTS')
    const pointer=path.join(folder,'delivery-'+revision)
    if(await stat(pointer)){
      const ref=(await read(pointer,100)).toString()
      if(!/^dir-[a-f0-9]{96}$/.test(ref))fail('BAD_DELIVERY')
      const delivery=path.join(folder,ref.slice(0,36))
      if(!(await stat(delivery))?.isDirectory())fail('BAD_DELIVERY')
      const manifest=await read(path.join(delivery,'manifest.json'))
      if(sha(manifest)!==ref.slice(36))fail('BAD_DELIVERY')
      const template=await read(path.join(delivery,'measurements.csv'))
      if(sha(template)!==JSON.parse(manifest).files['measurements.csv'])fail('BAD_DELIVERY')
      const reference=new Set(template.toString().split(/\r?\n/).slice(1).map(line=>line.slice(0,-2)))
      if(rows.some(line=>!reference.has(line.split(',').slice(0,7).join(','))))fail('BAD_MEASUREMENTS')
    }
  }
  const request_id=args.request_id??sha(JSON.stringify([args.project_id,inspection.case_id,acquisition.id]))
  return {...args,request_id,inspection:{...inspection,acquisition:{...acquisition,csv:filled.join('\n')+'\n'}}}
}

export function validInput(tool,args){
  if(!tool||!args||typeof args!=='object'||Array.isArray(args))return false
  if(Object.keys(args).some(k=>!Object.hasOwn(tool.inputSchema.properties,k)))return false
  // No local paths, attachments, transcripts or credentials in nested open records.
  function clean(v,keys=[]){
    if(tool.name==='i2p_project_continue'&&keys.length===3&&keys.join('.')==='inspection.acquisition.csv'){
      return typeof v==='string'&&Buffer.byteLength(v)<=MiB&&/^\uFEFF?revision_sha256,id,sheet,mark,face,nominal,unit,value,error_mm\r?\n/.test(v)
    }
    if(typeof v==='string')return !/^(?:data:|file:|[a-z]:[\\/]|\/|~\/|\\\\)/i.test(v)&&v.length<=8192
    if(!v||typeof v!=='object')return true
    return Object.entries(v).every(([k,item])=>!/(?:^|_)(?:image_path|path|file|files|base64|attachment|messages|conversation|history|password|token|secret|api_key)(?:_|$)/i.test(k)&&clean(item,[...keys,k]))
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
    if(name==='i2p_project_continue'&&args.inspection?.acquisition?.csv!==undefined){
      args=await measurements(args,runs)
    }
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
        if(Number.isSafeInteger(record.expires_at))r.remote_expires_at=record.expires_at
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
      INSPECTION_NOT_SAVED:'Inspection report has not been saved locally. Retrieve this case with inspection.get before expiry.',
      BAD_MEASUREMENTS:'Check the exported template, revision, duplicate rows and numeric readings. Send only filled rows.',
      INPUT_LIMIT:'Split the filled rows into a measurement followed by append events with distinct acquisition IDs.',
      DESKTOP_LIMIT:'The service is at capacity or paused. Do not retry automatically.',
      LOCAL_HISTORY_CONFLICT:'Keep the existing local history and select a new product identifier.',
      LOCAL_FILE_CHANGED:'Preserve the modified local copy separately before restoring the original.',
      UPDATE_REQUIRED:'Use a desktop release matching the engineering service.'
    }
    return {ok:false,...remote,error:code,stage,...(job?{job}:{}),next:guidance[code]||
      'Keep local files. Check the remote service and resume the project before repeating an edit or export.'}
  }
}
