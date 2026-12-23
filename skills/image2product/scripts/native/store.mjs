import {storeEntry} from '../local.mjs'
import {implemented,dispatch} from './dispatch.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,open,mkdir,mkdtemp,rename,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {requireValue as check} from './dimensions.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
const canonical=v=>JSON.stringify(v,Array.isArray(v)?undefined:Object.keys(v).sort())
const schema='i2p-open/1'
const folders=['design','assets','outputs']
const meta='.image2product'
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
  check(identity(id),'INVALID_PROJECT_ID')
  const folder=await directory(join(root,id))
  const base=await directory((await storeEntry(folder)).file)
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
    check(row.revision===i&&row.project_id===doc.project_id&&digest(row.preview_sha256),'INVALID_OPEN_HISTORY')
    rows.push({dir,pin,row})
    pin=row.previous
  }
  check(pin===null,'INVALID_OPEN_HISTORY')
  return rows
}
// Audit only immutable captures. Live files, receipts and engineering approval are separate scopes.
async function snapshotAudit(root,head,args){
  const {doc}=head
  check(args.expected_revision===doc.revision&&args.expected_revision_sha256===(doc.head??''),'STALE_REVISION')
  const history=[]
  let budget=512*1024**2
  for(const {dir,pin,row} of await readHistory(head)){
    check(row.files&&typeof row.files==='object'&&!Array.isArray(row.files)&&
      Object.hasOwn(row.files,'design/'+row.source)&&Object.hasOwn(row.files,'outputs/'+row.model),'INVALID_SNAPSHOT')
    const files=Object.entries(row.files)
    check(files.length<=131,'SNAPSHOT_LIMIT')
    const names=new Set()
    for(const [key,sha] of [...files,['preview.html',row.preview_sha256]]){
      const [area,...parts]=key.split('/')
      check(digest(sha)&&!names.has(key.toLowerCase()),'INVALID_SNAPSHOT')
      names.add(key.toLowerCase())
      let path=dir
      if(key!=='preview.html'){
        check(folders.includes(area)&&parts.length&&parts.length<=12&&[...parts.join('/')].length<=180,'UNSAFE_FILE_NAME')
        for(const part of parts){
          check(part&&!/[. ]$|[\\:*?"<>|\x00-\x1f]/.test(part)&&
            !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i.test(part),'UNSAFE_FILE_NAME')
        }
        path=await directory(join(dir,area))
        for(const part of parts.slice(0,-1))path=await directory(join(path,part))
      }
      const bytes=await read(join(path,parts.at(-1)??key),Math.min(96*1024**2,budget),sha)
      check(bytes.length>0,'EMPTY_SNAPSHOT_FILE')
      budget-=bytes.length
    }
    history.push({revision:row.revision,revision_sha256:pin,files:files.length,preview_sha256:row.preview_sha256})
  }
  check((await readHead(root,doc.project_id)).raw.equals(head.raw),'STALE_REVISION')
  return {ok:true,execution:'local',schema_version:'i2p-snapshot-audit/1',project_id:doc.project_id,
    scope:'IMMUTABLE_SOURCES_MODELS_ASSETS_AND_PREVIEWS',history,engineering_status:'NOT_EVALUATED',production_release:'NONE'}
}
// Some restricted Node versions permit a scoped file write but deny fsync.
// Only that exact denial may use closed-file verification instead of a durable flush.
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
async function create(root,id,args){
  let step='IDENTITY'
  try{ return await createAt(root,id,args,v=>{step=v}) }
  catch(e){
    if(e.code&&/^E[A-Z_]+$/.test(e.code))throw Error('STORE_'+step+'_'+e.code)
    throw e
  }
}
async function createAt(root,id,args,at){
  const final=join(root,id)
  const doc={schema,project_id:id,brief:args.brief,source_type:args.source_type??'unknown',created:new Date().toISOString(),
    start_sha256:hash(canonical(args)),revision:0,head:null}
  if(!await stat(final)){
    at('STAGING')
    const stage=await mkdtemp(join(root,'.create-'))
    let published=false
    try{
      at('DIRECTORIES')
      for(const name of [...folders,meta,join(meta,'history')])await mkdir(join(stage,name),{mode:0o700})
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
export async function openRequest(root,start,args){
  const {file,header}=await storeEntry(await directory(root),'-journal')
  const marker=await read(file,64)
  check(marker.equals(Buffer.from(header)),'INVALID_PROJECT_STORE')
  if(!start&&args.project_id==='environment'&&Object.keys(args).length===1){
    const probe=await mkdtemp(join(root,'.probe-'))
    try{await writeFile(join(probe,'probe'),'ok',{flag:'wx',mode:0o600})}
    finally{await rm(probe,{recursive:true,force:true})}
    const methods=dispatch('i2p_discover',{}).methods.map(r=>r.method)
    const pending=methods.filter(k=>!implemented.includes(k))
    return {ok:true,execution:'local',schema_version:'i2p-project-environment/1.1',node:process.version,
      storage:'local',workspace_writable:true,engineering:'local',production_release:'NONE',
      calculation:{mode:'local',status:pending.length?'PARTIAL':'READY',native_methods:implemented,
        pending_native:pending,scope:'LOCAL_CONDITIONAL'},
      cad:{status:'ON_DEMAND',engine:'OCCT_WASM'},production_pdf:{status:'CONDITIONAL',scopes:['PROFILE_ASSEMBLY','OPEN_CASEWORK','STANDALONE_FLAT_PLATE','FIXED_DOWEL_PAIR']}}
  }
  let head
  if(start){
    check(Object.keys(args).every(k=>['brief','request_id','source_type'].includes(k))&&args.brief.trim()&&args.brief.isWellFormed(),'START_REQUIRES_BRIEF_ONLY')
    check(['unknown','simulation','project'].includes(args.source_type??'unknown'),'INVALID_SOURCE_TYPE')
    const token=args.request_id
    check(token===undefined||token.trim()&&token.isWellFormed(),'INVALID_REQUEST_ID')
    const id=token?hash(canonical([schema,token])).slice(0,32):randomUUID().replaceAll('-','')
    head=await create(root,id,args)
  }else{
    if(!identity(args.project_id)||!Object.keys(args).every(k=>['project_id','expected_revision','expected_revision_sha256','reply','request_id'].includes(k))||
      !['','resume','history','audit','summary'].includes((args.reply??'').trim().toLowerCase()))return null
    const folder=join(root,args.project_id)
    if(!(await stat(folder))?.isDirectory()||!await stat((await storeEntry(folder)).file))return null
    head=await readHead(root,args.project_id)
  }
  if(args.reply?.trim().toLowerCase()==='audit')return snapshotAudit(root,head,args)
  const {doc,folder}=head
  if(doc.revision){
    if(start)return {...await (await import('./journal.mjs')).describe(head),replayed_start:true}
    return null
  }
  check(args.expected_revision===undefined||args.expected_revision===0,'STALE_REVISION')
  check(args.expected_revision_sha256===undefined||args.expected_revision_sha256==='','REVISION_MISMATCH')
  const result={ok:true,execution:'local',project_id:doc.project_id,revision:0,revision_sha256:null,brief:doc.brief,source_type:doc.source_type??'unknown',
    created:doc.created,selection:{label:[...doc.brief].slice(0,80).join('')},review_state:'AWAITING_MODEL',
    design_state:'AWAITING_MODEL',engineering_status:'NOT_EVALUATED',production_release:'NONE',folder,
    guide:{resume:{project_id:doc.project_id,expected_revision:0,expected_revision_sha256:''}},
    instruction:'Use host tools to design. Save opaque sources in design and GLB (metres), STL or triangulated OBJ in outputs. Submit guide.resume, a fresh request_id and design_result with relative paths, or a rebuild recipe. Inspect the actual model before review.'}
  for(const k of folders)result[k]=await directory(join(folder,k))
  if(args.reply?.trim().toLowerCase()==='history')result.history=[]
  if(doc.imported_from)result.imported_from=doc.imported_from
  return result
}
