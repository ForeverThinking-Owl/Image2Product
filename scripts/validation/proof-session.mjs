// Exercise handoff semantics on marked proofs only. No live project or manufacturing authority.
import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {writeFile,readFile,mkdtemp,lstat,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {auditBook,digest} from '../../skills/image2product/scripts/native/read-book.mjs'
import {requireValue as check} from '../../skills/image2product/scripts/native/dimensions.mjs'

const sha=value=>digest(JSON.stringify(value))
export async function openProofSession(root,status){
  const dir=await mkdtemp(join(root,'proof-'))
  const prefix='/'+randomBytes(32).toString('hex')+'/'
  let current,chain=Promise.resolve()
  const serial=job=>{
    const next=chain.then(job)
    chain=next.catch(()=>{})
    return next
  }
  const requests=new Map()
  function verify(){
    const s=structuredClone(status())
    check(s?.project&&s?.input&&s.scope==='TEST_ONLY'&&Array.isArray(s.blockers)&&!s.blockers.length&&
      [s.revision_sha256,s.formula_sha256,s.evidence_sha256].every(d=>/^[a-f0-9]{64}$/.test(d)),'PROOF_BLOCKED')
    return s
  }
  function valid(pin){
    check(current&&current.ticket===pin&&sha(verify())===current.binding,'STALE_PROOF')
    return current
  }
  async function read(pin){
    const item=valid(pin)
    const info=await lstat(item.path)
    check(info.isFile()&&info.nlink===1&&info.size===item.size,'DAMAGED_PROOF')
    const bytes=await readFile(item.path)
    check(digest(bytes)===item.sha256,'DAMAGED_PROOF')
    valid(pin)
    return bytes
  }
  function replay(id,kind,payload){
    check(typeof id==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(id),'INVALID_REQUEST')
    const key=sha({kind,payload})
    const old=requests.get(id)
    if(old){
      check(old.key===key,'REQUEST_ID_CONFLICT')
      valid(old.result.ticket)
      return {old:old.result}
    }
    return {commit:result=>{requests.set(id,{key,result});return result}}
  }
  function prepare(request,bytes){
    check(bytes instanceof Uint8Array&&bytes.length<=32*1024**2,'INVALID_PROOF_SIZE')
    const frozen=Buffer.from(bytes)
    const bound=sha(verify())
    return serial(async()=>{
      const state=verify()
      check(bound===sha(state),'STALE_PROOF')
      const sha256=digest(frozen)
      const {commit,old}=replay(request,'prepare',{bound,sha256})
      if(old){await read(old.ticket);return old}
      const audit=await auditBook(frozen,state.input)
      const ticket=randomBytes(32).toString('hex')
      const result={project:state.project,revision:state.input.revision,revision_sha256:state.revision_sha256,
        ticket,sha256,pages:audit.pages.length,scope:state.scope}
      const path=join(dir,ticket+'.pdf')
      await writeFile(path,frozen,{flag:'wx',flush:true,mode:0o600})
      check(digest(await readFile(path))===sha256&&sha(verify())===bound,'STALE_PROOF')
      current={...result,path,binding:bound,size:frozen.length,confirmed:false,previewed:false}
      return commit(Object.freeze(result))
    })
  }
  async function confirm(body,ticket){
    const item=valid(ticket)
    const {approved,request_id,sha256,revision_sha256}=body
    check(Object.keys(body).length===4&&approved===true&&item.previewed&&sha256===item.sha256&&
      revision_sha256===item.revision_sha256,'EXPLICIT_CONFIRMATION_REQUIRED')
    await read(ticket)
    const {commit,old}=replay(request_id,'confirm',{ticket,sha256,revision_sha256})
    if(old)return old
    check(!item.confirmed,'ALREADY_CONFIRMED')
    const receipt={request_id,ticket,scope:item.scope,project:item.project,revision_sha256,sha256,
      binding:item.binding,production_release:'NONE'}
    const tmp=join(dir,randomBytes(24).toString('hex')+'.tmp')
    await writeFile(tmp,JSON.stringify(receipt),{flag:'wx',mode:0o600,flush:true})
    await rename(tmp,join(dir,ticket+'.json'))
    valid(ticket)
    item.confirmed=true
    return commit(receipt)
  }
  const server=createServer({maxHeaderSize:8192,requestTimeout:5000},async(req,res)=>{
    const deny=code=>{res.writeHead(code,{'Cache-Control':'no-store'});res.end()}
    if(req.headers.host!==authority||!req.url.startsWith(prefix)||req.headers['transfer-encoding']||
       req.headers.origin&&req.headers.origin!==origin||
       req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site']))return deny(403)
    const match=/^([0-9a-f]{64})\/(preview|confirm|download)$/.exec(req.url.slice(prefix.length))
    if(!match)return deny(404)
    const [,pin,action]=match
    try{
      const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Cross-Origin-Resource-Policy':'same-origin'}
      if(action==='confirm'){
        if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||
          !(Number(req.headers['content-length'])<=2048))return deny(403)
        const chunks=[]
        for await(const bytes of req)chunks.push(bytes)
        const body=JSON.parse(Buffer.concat(chunks))
        const receipt=await serial(()=>confirm(body,pin))
        res.writeHead(200,{...headers,'Content-Type':'application/json'})
        return res.end(JSON.stringify(receipt))
      }
      if(req.method!=='GET')return deny(405)
      await serial(async()=>{
        const item=valid(pin)
        if(action==='download'&&!item.confirmed)return deny(403)
        const bytes=await read(pin)
        valid(pin)
        const mode=action==='preview'?'inline':'attachment'
        res.writeHead(200,{...headers,'Content-Type':'application/pdf','Content-Length':bytes.length,
          'Content-Disposition':mode+'; filename="TEST-R'+item.revision+'.pdf"'})
        res.end(bytes)
        if(action==='preview')item.previewed=true
      })
    }catch{deny(409)}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const authority='127.0.0.1:'+server.address().port
  const origin='http://'+authority
  return {prepare,dir,origin,base:origin+prefix,close:async()=>{
    const closed=once(server,'close')
    server.close();server.closeAllConnections()
    await closed
  }}
}
