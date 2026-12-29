import {checkStore} from './storage.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,open,mkdir,mkdtemp,rename,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {requireValue as check} from '../engineering/dimensions.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const canonical=v=>JSON.stringify(v,Array.isArray(v)?undefined:Object.keys(v).sort())
const schema='i2p-open/2'
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const identity=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)

async function stat(path){
  try{return await lstat(path)}catch(e){if(e.code!=='ENOENT')throw e}
}
export async function directory(path){
  check((await stat(path))?.isDirectory(),'INVALID_PROJECT_DIRECTORY')
  return path
}
export async function read(file,limit,pin){
  const info=await stat(file)
  check(info?.isFile()&&info.nlink===1&&info.size<=limit,'INVALID_PROJECT_FILE')
  const h=await open(file,'r')
  try{
    const opened=await h.stat()
    check(opened.ino===info.ino&&opened.dev===info.dev&&opened.size===info.size,'PROJECT_FILE_CHANGED')
    const bytes=await h.readFile()
    check(bytes.length===info.size&&(!pin||hash(bytes)===pin),'PROJECT_DIGEST_MISMATCH')
    return bytes
  }finally{await h.close()}
}
const decode=bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
export async function readHead(root,id){
  const meta=await checkStore(root)
  check(identity(id),'INVALID_PROJECT_ID')
  const folder=await directory(join(root,id))
  const base=await directory(join(folder,meta))
  const raw=await read(join(base,'project.json'),65536)
  const doc=decode(raw)
  check(doc.schema===schema&&doc.project_id===id&&Number.isInteger(doc.revision)&&doc.revision>=0&&doc.revision<=1000&&
    typeof doc.brief==='string'&&(doc.revision?digest(doc.head):doc.head===null),'INVALID_PROJECT')
  return {doc,base,folder,raw}
}

// Compare original manifest bytes before parsing. Re-encoding can change decimal formatting.
export async function readHistory(head){
  const {base,doc}=head
  const history=await directory(join(base,'history'))
  const rows=[]
  let pin=doc.head
  for(let i=doc.revision;i>0;i--){
    check(digest(pin),'INVALID_HISTORY_DIGEST')
    const dir=await directory(join(history,pin))
    const bytes=await read(join(dir,'manifest.json'),512*1024,pin)
    const row=decode(bytes)
    check(row.engine==='i2p-design/2'&&row.revision===i&&row.project_id===doc.project_id&&digest(row.preview_sha256),'INVALID_OPEN_HISTORY')
    rows.push({dir,pin,row})
    pin=row.previous
  }
  check(pin===null,'INVALID_OPEN_HISTORY')
  return rows
}
export async function writeNew(file,value){
  const bytes=Buffer.from(value)
  const handle=await open(file,'wx',0o600)
  let verify=false
  try{
    await handle.writeFile(bytes)
    try{await handle.sync()}catch(e){
      if(!process.permission||e.code!=='ERR_ACCESS_DENIED'||!e.message.startsWith('fsync API is disabled'))throw e
      verify=true
    }
  }finally{await handle.close()}
  if(verify)check((await read(file,bytes.length)).equals(bytes),'WRITE_READBACK_MISMATCH')
}
async function create(root,id,args,meta){
  let step='IDENTITY'
  try{ return await createAt(root,id,args,meta,v=>{step=v}) }
  catch(e){
    if(e.code&&/^E[A-Z_]+$/.test(e.code))throw Error('STORE_'+step+'_'+e.code)
    throw e
  }
}
async function createAt(root,id,args,meta,at){
  const final=join(root,id)
  const doc={schema,project_id:id,brief:args.brief,source_type:args.source_type??'unknown',created:new Date().toISOString(),
    start_sha256:hash(canonical(args)),revision:0,head:null}
  if(!await stat(final)){
    at('STAGING')
    const stage=await mkdtemp(join(root,'.create-'))
    let published=false
    try{
      at('DIRECTORIES')
      for(const name of ['assets',meta,join(meta,'history')])await mkdir(join(stage,name),{mode:0o700})
      at('WRITE')
      await writeNew(join(stage,meta,'project.json'),canonical(doc))
      at('RENAME')
      try{await rename(stage,final);published=true}
      catch(e){if(!await stat(final))throw e}
    }finally{if(!published)await rm(stage,{recursive:true,force:true})}
  }
  at('READBACK')
  const head=await readHead(root,id)
  check(head.doc.start_sha256===doc.start_sha256,'REQUEST_ID_CONFLICT')
  return head
}
export async function startProject(root,args){
  const meta=await checkStore(root)
  check(Object.keys(args).every(k=>['brief','request_id','source_type'].includes(k))&&args.brief.trim()&&args.brief.isWellFormed(),'START_REQUIRES_BRIEF_ONLY')
  check(['unknown','simulation','project'].includes(args.source_type??'unknown'),'INVALID_SOURCE_TYPE')
  const token=args.request_id
  check(token===undefined||token.trim()&&token.isWellFormed(),'INVALID_REQUEST_ID')
  const id=token?hash(canonical([schema,token])).slice(0,32):randomUUID().replaceAll('-','')
  const {doc,folder}=await create(root,id,args,meta)
  return {project_id:doc.project_id,assets:await directory(join(folder,'assets'))}
}
