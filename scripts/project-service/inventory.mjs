// All paths stay in the operator's private archive. Cloud receives names and digests.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomBytes} from 'node:crypto'

const MiB=1024**2, pin=/^[a-f0-9]{64}$/
const hash=data=>createHash('sha256').update(data).digest('hex')
const grants=new Map()

function read(file,limit=64*MiB){
  const stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.nlink!==1||stat.size>limit||fs.realpathSync(file)!==file)throw Error('Invalid asset')
  return fs.readFileSync(file)
}

// Derive the inventory exclusively from archived output and immutable project pointers.
function describe(record,root,journal){
  const r=record.reply.result
  const base=path.join(root,journal,r.project_id)
  const assets=new Map(), entries=[], roles={}
  function add(name,expected){
    if(entries.length>=2048)throw Error('Inventory limit')
    const target=path.join(base,name)
    const bytes=read(target)
    const digest=hash(bytes)
    if(expected && digest!==expected)throw Error('Changed asset')
    assets.set(digest,target)
    entries.push({name,digest,size:bytes.length})
    return bytes
  }
  const head=read(path.join(base,'HEAD'),64).toString()
  let current=head, rev=r.revision
  while(current){
    if(!pin.test(current)||rev<1)throw Error('Invalid revision')
    const doc=JSON.parse(add(current+'/project.json',current))
    if(doc.project_id!==r.project_id||doc.revision!==rev--||!pin.test(doc.page_sha256))throw Error('Stale revision')
    add(current+'/index.html',doc.page_sha256)
    current=doc.parent
  }
  if(rev!==0)throw Error('Missing revision')
  let delivery
  if(r.files?.folder){
    const pointer=read(path.join(base,'delivery-'+head),100).toString()
    if(!/^dir-[a-f0-9]{96}$/.test(pointer))throw Error('Invalid delivery')
    const dir=pointer.slice(0,36)
    if(r.files.folder!==path.join(base,dir))throw Error('Stale delivery')
    const manifest=JSON.parse(add(dir+'/manifest.json',pointer.slice(36)))
    if(manifest.revision_sha256!==head||manifest.files['project.json']!==head)throw Error('Invalid manifest')
    for(const [name,digest] of Object.entries(manifest.files)){
      if(!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(name)||!pin.test(digest))throw Error('Invalid entry')
      add(dir+'/'+name,digest)
    }
    delivery=pointer
    roles.folder=dir
  }
  // Only the requested specimen and its authenticated parents may leave the store.
  let inspection
  if(r.inspection){
    const report=r.files?.inspection_report
    const relative=typeof report==='string'&&report.startsWith(base+'/')?report.slice(base.length+1):''
    const match=/^inspection-([a-f0-9]{64})\/inspection\.html$/.exec(relative)
    if(!match)throw Error('Missing inspection report')
    inspection=match[1]
    let cursor=inspection, number=r.inspection.event
    const allowed=['event.json','inspection-record.json','inspection.html','inspection-results.csv','findings.csv']
    if(!Number.isInteger(number)||number<1||number>24)throw Error('Invalid inspection count')
    while(cursor){
      if(!pin.test(cursor)||number<1)throw Error('Invalid inspection chain')
      const dir='inspection-'+cursor+'/'
      const manifest=JSON.parse(add(dir+'manifest.json',cursor))
      if(manifest.project_id!==r.project_id||Object.keys(manifest.files).length!==allowed.length)throw Error('Invalid specimen')
      for(const file of allowed){
        const digest=manifest.files[file]
        if(!pin.test(digest))throw Error('Invalid inspection digest')
        const data=add(dir+file,digest)
        if(file==='inspection-record.json'){
          const proof=JSON.parse(data)
          if(proof.project_id!==r.project_id||proof.state.case_id!==r.inspection.case_id||
             proof.state.event!==number||!entries.some(e=>e.name===proof.state.revision_sha256+'/project.json'))throw Error('Stale specimen')
        }
      }
      number--
      cursor=manifest.parent
    }
    if(number!==0)throw Error('Incomplete specimen')
    for(const [role,file] of Object.entries({inspection_report:'inspection.html',inspection_record:'inspection-record.json',
      inspection_results:'inspection-results.csv',findings:'findings.csv'}))roles[role]='inspection-'+inspection+'/'+file
  }
  for(const [role,target] of Object.entries(r.files??{})){
    if(typeof target!=='string'||!target.startsWith(base+'/'))continue
    const name=target.slice(base.length+1)
    if(/^overview-[a-f0-9]{64}\.html$/.test(name))add(name)
    if(/^audit-[a-f0-9]{64}\/audit\.html$/.test(name)){
      for(const file of ['audit.html','audit.json','risks.csv','traceability.csv'])add(path.dirname(name)+'/'+file)
    }
    if(entries.some(a=>a.name===name))roles[role]=name
  }
  return {assets,inventory:{head,delivery,inspection,entries,roles}}
}

// Old receipts can point at a prior mount. Accept only relative roles underneath
// the same subject, layout and project. Never resolve a caller-provided root.
export function roles(result,owner,journal) {
  const marker='/'+owner+'/'+journal+'/'+result.project_id+'/'
  const roles={}
  for (const [key,value] of Object.entries(result.files??{})) {
    if (typeof value!=='string') continue
    const name=value.startsWith('/') ? (value.includes(marker)?value.split(marker).at(-1):'') : value
    if (/^[\w.-]+(?:\/[\w.-]+)*$/.test(name) && !name.split('/').some(n=>n==='.'||n==='..')) roles[key]=name
  }
  return roles
}

export function inventory(result,root,owner,storage) {
  if (!/^[0-9a-f]{32}$/.test(result.project_id)) throw Error('Invalid project')
  const base=path.join(root,storage.journal,result.project_id)
  const files=roles(result,owner,storage.journal)
  for (const key of Object.keys(files)) files[key]=path.join(base,files[key])
  const {assets,inventory}=describe({reply:{result:{...result,files}}},root,storage.journal)
  const expires_at=Math.floor(fs.statSync(base).mtimeMs/1000)+storage.ttl
  const ticket=randomBytes(32).toString('hex')
  if(grants.size>=64)grants.delete(grants.keys().next().value)
  grants.set(ticket,{owner,assets,until:Date.now()+600000})
  return {inventory,expires_at,ticket}
}

export function download(owner,{ticket,digest}) {
  const grant=grants.get(ticket)
  if (!grant || grant.owner!==owner || grant.until<Date.now() || !grant.assets.has(digest))
    throw Error('Poll again')
  const data=read(grant.assets.get(digest))
  if (hash(data)!==digest) throw Error('Changed file')
  return data
}
