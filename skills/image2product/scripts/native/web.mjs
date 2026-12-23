import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readHead,read,readHistory} from './store.mjs'
import {atomic,recent,describe,pinned,bytesAt,mutate,locked,inbox} from './journal.mjs'
import {observe,share,meshes} from './observe.mjs'
import {reviewState,handoff} from './handoff.mjs'
import {clientDigest} from '../client-digest.mjs'
import {requireValue as check} from './dimensions.mjs'

const load=name=>readFile(new URL('../'+name,import.meta.url))
const script=fileURLToPath(import.meta.url)
const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const headers={'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'SAMEORIGIN'}
const pathRE=/^http:\/\/127\.0\.0\.1:\d{1,5}\/[a-f0-9]{48}\/$/
export async function listen(root,{timeout=1800000}={}){
  const prefix='/'+randomBytes(24).toString('hex')+'/'
  const cache=new Map()
  let timer,viewer
  const server=createServer({requestTimeout:15000,maxHeaderSize:8192},async(req,res)=>{
    function send(code,body,type='application/json',extra={}){
      res.writeHead(code,{...headers,'Content-Type':type,...extra})
      res.end(type==='application/json'?JSON.stringify(body):body)
    }
    const deny=code=>send(code,{error:'ACCESS_DENIED'})
    const h=req.headers
    if(h.host!==authority||!req.url.startsWith(prefix)||h.origin&&h.origin!==origin||
      h['sec-fetch-site']&&!['same-origin','none'].includes(h['sec-fetch-site'])&&!(req.url===prefix&&req.method==='GET'&&h['sec-fetch-mode']==='navigate'))return deny(403)
    const name=req.url.slice(prefix.length)
    clearTimeout(timer)
    timer=setTimeout(()=>server.close(),timeout)
    try{
      if(req.method==='GET'){
        if(name==='health')return send(200,{ok:true})
        if(name==='')return send(200,await load('workspace.html'),'text/html; charset=utf-8',{
          'Content-Security-Policy':"default-src 'none'; script-src 'self' 'nonce-i2pmap'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; frame-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"})
        if(name==='workspace.js')return send(200,await load('native/workspace.js'),'text/javascript')
        if(['three.core.js','three.module.js','OrbitControls.js'].includes(name)){
          viewer??=JSON.parse(await load('viewer.json'))
          return send(200,Buffer.from(viewer.assets[name],'base64'),'text/javascript')
        }
        if(name==='projects')return send(200,await recent(root))
        const match=/^(preview|download)\/([a-f0-9]{32})\/(\d+)\/([a-f0-9]{64})\/([a-f0-9]{64})\/([a-f0-9]{64})$/.exec(name)
        if(!match)return deny(404)
        const [,action,project_id,number,expected_revision_sha256,ticket,sha256]=match
        const {bytes,revision,pages}=await handoff(root,{project_id,expected_revision:+number,expected_revision_sha256,
          handoff:{action,ticket,sha256}},{browser:true})
        if(action==='preview')return send(200,{pages})
        return send(200,bytes,'application/pdf',{'Content-Disposition':(action==='preview'?'inline':'attachment')+
          '; filename="I2P-R'+revision+'.pdf"; filename*=UTF-8'+ "''"+encodeURIComponent(project_id.slice(0,8)+'_核对图纸_R'+revision+'.pdf')})
      }
      if(req.method!=='POST'||h.origin!==origin||h['content-type']!=='application/json'||h['transfer-encoding']||
        !(Number(h['content-length'])>0&&Number(h['content-length'])<=65536))return deny(403)
      const chunks=[]
      for await(const chunk of req)chunks.push(chunk)
      const a=JSON.parse(Buffer.concat(chunks))
      const head=await readHead(root,a.project_id)
      if(name==='state'){
        const state=await locked(root,a.project_id,async current=>{
          const state=await describe(current,true)
          if(!state.model)return state
          const review=await reviewState(current,state.guide.resume)
          const queue=await inbox(current,await readHistory(current),state)
          return {...state,pending:queue.pending,...review,engineering_status:review.blockers.length?'BLOCKED':state.engineering_status}
        })
        return send(200,state)
      }
      if(name==='review'){
        const {review}=await import('./review.mjs')
        return send(200,await review(root,head,a))
      }
      if(name==='observe')return send(200,await observe(head,a))
      if(name==='share')return send(200,await locked(root,a.project_id,h=>share(h,a)))
      if(name==='mesh')return send(200,meshes(await bytesAt((await pinned(head,a)).item,'outputs/model.glb')))
      if(name==='model'||name==='image'){
        const {item}=await pinned(head,a)
        const b=await bytesAt(item,name==='image'?'assets/reference.bin':'outputs/model.glb')
        return send(200,b,name==='image'?(b[0]===137?'image/png':'image/jpeg'):'model/gltf-binary')
      }
      if(name==='draft'){
        check(a.restore_revision||a.rebuild?.changes&&!a.rebuild.inputs,'LOCAL_EDIT_ONLY')
        const request={...a,request_id:randomUUID()}
        const result=await mutate(root,request,null,{preview:true})
        if(cache.size>=64)cache.delete(cache.keys().next().value)
        cache.set(result.preview_sha256,{request,until:Date.now()+300000})
        return send(200,result)
      }
      if(name==='apply'){
        const hit=cache.get(a.preview_sha256)
        check(hit?.request.project_id===a.project_id&&hit.until>=Date.now(),'STALE_DRAFT')
        const next=await mutate(root,hit.request,null,{previewHash:a.preview_sha256})
        if(!next.ok)return send(409,next)
        return send(200,next)
      }
      if(name==='prepare')return send(200,await handoff(root,{...a,request_id:randomUUID(),handoff:{action:'prepare'}},{browser:true}))
      if(name==='confirm'){
        check(a.handoff?.action==='confirm','CONFIRM_ONLY')
        return send(200,await handoff(root,a,{browser:true}))
      }
      return deny(404)
    }catch(e){return send(409,{error:/^[A-Z0-9_. -]{1,90}$/.test(e.message)?e.message:'INVALID_OR_STALE_REQUEST'})}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const authority='127.0.0.1:'+server.address().port,origin='http://'+authority
  timer=setTimeout(()=>server.close(),timeout)
  server.on('close',()=>clearTimeout(timer))
  return {url:origin+prefix,server}
}
if(process.argv[1]===script&&process.argv[2]==='--serve'&&process.send){
  const {url}=await listen(process.argv[3])
  process.send({url},()=>process.disconnect())
}
async function start(root){
  const child=spawn(process.execPath,[script,'--serve',root],{
    detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc'],
    env:Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','TMPDIR','HOME','USERPROFILE'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))})
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{child.kill();reject(Error('WORKSPACE_TIMEOUT'))},12000)
    child.once('message',v=>{clearTimeout(timer);child.unref();resolve(v.url)})
    child.once('error',e=>{clearTimeout(timer);reject(e)})
    child.once('exit',()=>{clearTimeout(timer);reject(Error('WORKSPACE_FAILED'))})
  })
}
export async function launch(paths,web,open){
  const {home,runtime,dir,runs,config,knowledge,resources}=paths
  const file=join(dir,'.workspace-session'),index=join(dir,'index.html')
  let url=''
  if(web!=='0'){
    const build=await clientDigest()
    try{
      const prior=JSON.parse(await read(file,2048))
      if(prior.build===build&&prior.root===runs&&pathRE.test(prior.url)){
        const r=await fetch(prior.url+'health',{signal:AbortSignal.timeout(800),redirect:'error'})
        if(r.ok&&(await r.json()).ok)url=prior.url
      }
    }catch{}
    if(!url){
      url=await start(runs)
      check(pathRE.test(url),'INVALID_SESSION')
      await atomic(file,JSON.stringify({url,build,root:runs}))
    }
  }
  const list=(await recent(runs)).map(p=>'<li>'+escape(p.brief)+' · R'+(p.revision??'?')+'</li>').join('')
  await atomic(index,'<!doctype html><!-- workspace-v2 --><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Image2Product</title><h1>Image2Product</h1>'+
    (url?'<a href="'+url+'" rel="noreferrer">Open workspace / 打开工作区</a>':'Read only / 只读')+'<ul>'+list+'</ul>')
  if(open&&process.platform==='win32'){
    const child=spawn('rundll32.exe',['url.dll,FileProtocolHandler',url||index],{windowsHide:true,stdio:'ignore'})
    child.on('error',()=>{});child.unref()
  }
  return {home,runtime,config,root:dir,index,projects:runs,knowledge,resources,online:!!url}
}
