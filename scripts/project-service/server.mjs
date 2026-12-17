// Compatibility transport for project.mjs. Independent of the calculation API.
// Only the service account can connect. Never expose this socket through a proxy.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {execFileSync, spawn} from 'node:child_process'
import {archive} from './archive.mjs'
import {inventory,download,roles} from './inventory.mjs'
import {temporary} from './retention.mjs'

process.umask(0o077)
const env=process.env
const socket=env.I2P_PROJECT_SOCKET
const root=env.I2P_PROJECT_ROOT
const sessions=path.join(root,'sessions')
const {cli,sha256,legacy}=await archive(env.I2P_ARCHIVE)
function privateDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir,{mode:0o700})
  const st=fs.lstatSync(dir)
  if (!path.isAbsolute(dir) || !st.isDirectory() || st.uid!==process.getuid() ||
      (st.mode&0o077) || fs.realpathSync(dir)!==dir) throw Error('Private canonical directory required')
  return dir
}
if (process.platform!=='linux' || path.resolve(socket)!==socket || Buffer.byteLength(socket)>100)
  throw Error('Use a private Linux socket')
privateDir(path.dirname(socket))
privateDir(root)
if (fs.readdirSync(root).some(n=>!['sessions','.temporary'].includes(n))) throw Error('Dedicated project root required')
privateDir(sessions)
const lease=fs.openSync(sessions,fs.constants.O_DIRECTORY|fs.constants.O_RDONLY)
execFileSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','ignore','ignore',lease]})
const childEnv=Object.fromEntries(['PATH','LANG','I2P_CAD_PYTHON','I2P_PYTHON']
  .filter(k=>env[k]).map(k=>[k,env[k]]))
const {ok,...descriptor}=JSON.parse(execFileSync(process.execPath,[cli,'--describe'],{
  env:{...childEnv,I2P_RUNS_ROOT:sessions},timeout:15000,maxBuffer:128*1024
}))
const {maxInput,maxOutput}=descriptor
if (!ok || (legacy ? descriptor.journal_layout!==undefined : descriptor.journal_layout!=='projects'))
  throw Error('Unsupported project layout')
const layout=legacy?'legacy':'projects'
const storage=temporary(root,privateDir,layout)
const {dev,ino}=fs.statSync(sessions)
const identity={
  api:'i2p-project-http/2',runtime_sha256:sha256,ttl:storage.ttl,
  storage:createHash('sha256').update(JSON.stringify([sessions,dev,ino])).digest('hex'),
  journal_layout:layout,descriptor
}
const binding=createHash('sha256').update(JSON.stringify(identity)).digest('hex')
let active=null
// Queue leases expire without a heartbeat, including after a Cloud crash.
const held=new Map()
const cleanup=storage.start(owner=>owner===active || (held.get(owner)??0)>Date.now())
function dispatch(body,root,seconds,res) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'i2p-job-'))
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[cli],{
      cwd:tmp,detached:true,stdio:['pipe','pipe','ignore',lease],
      env:{...childEnv,HOME:root,I2P_RUNS_ROOT:root,TMPDIR:tmp,TMP:tmp,TEMP:tmp,
        OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',MKL_NUM_THREADS:'1',NUMEXPR_NUM_THREADS:'1'}
    })
    let stopped=false,size=0
    const chunks=[]
    function stop() {
      if (stopped) return
      stopped=true
      if (child.pid) {
        try { process.kill(-child.pid,'SIGKILL') }
        catch (e) { if (e.code!=='ESRCH') child.kill('SIGKILL') }
      }
    }
    const timer=setTimeout(stop,seconds*1000)
    res.once('close',stop)
    child.once('error',stop)
    child.stdout.on('data',chunk=>{
      size+=chunk.length
      if (size>maxOutput+1) stop()
      else chunks.push(chunk)
    })
    child.once('close',code=>{
      clearTimeout(timer)
      res.off('close',stop)
      if (stopped || ![0,1].includes(code)) return reject(Error('Outcome unknown'))
      resolve(Buffer.concat(chunks))
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(body)
  }).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}))
}
async function handle(req,res) {
  res.setHeader('Connection','close')
  res.setHeader('Content-Type','application/json')
  const deny=status=>{res.writeHead(status);res.end('{}')}
  const h=req.headers
  if (h.host!=='localhost' || h.origin || h.authorization || h['transfer-encoding'] ||
      Object.values(req.headersDistinct).some(v=>v.length!==1)) return deny(403)
  if (req.method==='GET' && req.url==='/v2/describe') return res.end(JSON.stringify(identity))
  if (req.method!=='POST' || !['/v2/dispatch','/v2/inventory','/v2/file','/v2/expired','/v2/hold'].includes(req.url)) return deny(404)
  const owner=h['x-session'], length=Number(h['content-length'])
  const limit=req.url==='/v2/inventory'?maxOutput:maxInput
  if (h['if-match']!==binding || h['content-type']!=='application/json' ||
      !/^[a-f0-9]{64}$/.test(owner) || !Number.isInteger(length) || length<1 || length>limit) return deny(400)
  const chunks=[]
  for await (const chunk of req) chunks.push(chunk)
  if (!req.complete || res.destroyed) return
  const body=Buffer.concat(chunks), data=JSON.parse(body)
  if (req.url==='/v2/hold') {
    const now=Date.now()
    for (const [key,until] of held) if (until<=now) held.delete(key)
    if (held.size>=512 && !held.has(owner)) return deny(429)
    held.set(owner,now+30000)
    return res.end('{"held":true}')
  }
  if (req.url==='/v2/file') {
    const bytes=download(owner,data)
    res.setHeader('Content-Type','application/octet-stream')
    return res.end(bytes)
  }
  if (req.url==='/v2/expired') return res.end(JSON.stringify({expired:storage.gone(owner,data.target)}))
  const folder=path.join(sessions,owner)
  if (req.url==='/v2/inventory') {
    if (!fs.existsSync(folder)) return deny(404)
    return res.end(JSON.stringify(inventory(data,privateDir(folder),owner,storage)))
  }
  const seconds=Number(h['x-timeout-seconds'])
  if (!Number.isInteger(seconds) || seconds<1 || seconds>1800) return deny(400)
  if (active) return deny(503)
  active=owner
  try {
    const args=data.arguments
    if (!args || typeof args!=='object' || Array.isArray(args)) return deny(400)
    const target=data.tool==='i2p_project_continue'?args.project_id:args.selection?
      createHash('sha256').update('i2p-selection:'+JSON.stringify([args.selection.source_id,args.selection.target_id])).digest('hex').slice(0,32):
      args.request_id && createHash('sha256').update('i2p-project:'+args.request_id).digest('hex').slice(0,32)
    if (storage.gone(owner,target)) return res.end(JSON.stringify({protocol:descriptor.protocol,
      version:descriptor.version,ok:false,error:{code:'PROJECT_EXPIRED'}}))
    const reply=JSON.parse(await dispatch(body,privateDir(folder),seconds,res))
    storage.completed(owner,reply.result,args)
    if (reply.result?.files) reply.result.files=roles(reply.result,owner,storage.journal)
    res.end(JSON.stringify(reply,(_,v)=>typeof v==='string' && v.includes(root)?'[remote]':v))
  } finally { active=null }
}
const server=http.createServer({requestTimeout:10000,headersTimeout:5000},(req,res)=>{
  handle(req,res).catch(()=>{if (!res.destroyed) {res.writeHead(503);res.end('{}')}})
})
server.maxConnections=12
server.listen(socket,()=>console.log(JSON.stringify({api:identity.api,runtime_sha256:sha256,storage:identity.storage})))
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{cleanup();server.close()})
