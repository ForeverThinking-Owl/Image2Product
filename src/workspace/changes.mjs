// Atomic replacements are the commit hints. Read metadata only, behind the existing writer lock.
import {watch} from 'node:fs'
import {readdir,lstat} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {locked} from '../design/journal.mjs'

export function changes(root){
  const streams=new Map(),tokens=new Map()
  async function snapshot(id){
    return locked(root,id,async({base})=>{
      // Derive the version from the committed files themselves. A killed writer
      // cannot leave a separate notification counter behind the last rename.
      const hash=createHash('sha256')
      const entries=folder=>readdir(folder,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e})
      async function mark(path){
        const st=await lstat(path,{bigint:true})
        hash.update(JSON.stringify([path,...[st.ino,st.size,st.mtimeNs,st.ctimeNs].map(String)]))
      }
      await mark(join(base,'project.json'))
      // Only this project's mutable sidecars. Immutable history is pinned by
      // project.json. Atomic revision slot changes also change their directory.
      for(const e of await entries(base))if(e.isDirectory()&&e.name.startsWith('evidence-'))await mark(join(base,e.name))
      async function sidecars(folder){
        const children=await entries(folder)
        for(const e of children.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
          const path=join(folder,e.name)
          if(e.isDirectory())await sidecars(path)
          else if(e.isFile()&&e.name!=='idempotency.json'&&/\.jsonl?$/.test(e.name))await mark(path)
        }
      }
      await sidecars(join(base,'ai-native'))
      return {stamp:hash.digest('hex'),base}
    })
  }
  function token(id){
    for(const [key,value] of tokens)if(value===id)return key
    if(tokens.size>=256)tokens.delete(tokens.keys().next().value)
    const key=randomUUID()
    tokens.set(key,id)
    return key
  }
  async function subscribe(key,res){
    const id=tokens.get(key)
    if(!id)throw Error('UNKNOWN_SUBSCRIPTION')
    if(!streams.has(id)){
      const clients=new Set(),epoch=randomUUID()
      let seq=0,last,task,busy=false,again=false,watcher
      const blocked=new Set()
      const send=(r,type)=>{
        if(blocked.has(r)||r.destroyed)return
        if(!r.write('id: '+epoch+'-'+seq+'\ndata: '+JSON.stringify({epoch,seq,project_id:id,type,stamp:last})+'\n\n')){
          blocked.add(r)
          r.once('drain',()=>{blocked.delete(r);if(clients.has(r))send(r,'resync')})
        }
      }
      const schedule=()=>{if(!task)task=setTimeout(scan,30)}
      async function scan(){
        task=null
        if(busy){again=true;return}
        busy=true
        try{
          const {stamp,base}=await snapshot(id)
          if(!clients.size)return
          if(stamp!==last){
            last=stamp;seq++
            for(const r of clients)send(r,'changed')
          }
          if(!watcher){
            watcher=watch(base,{recursive:true,persistent:false},(_,file)=>{
              if(!file||/\.jsonl?$/.test(String(file)))schedule()
            })
            watcher.on('error',()=>{watcher?.close();watcher=null})
          }
        }catch{ /* The periodic metadata check also covers unsupported watchers. */ }
        finally{busy=false;if(again&&clients.size){again=false;schedule()}}
      }
      const timer=setInterval(schedule,4000)
      const heartbeat=setInterval(()=>{for(const r of clients)if(!blocked.has(r))r.write('event: live\ndata: {}\n\n')},15000)
      function close(){
        clearTimeout(task);clearInterval(timer);clearInterval(heartbeat);watcher?.close()
        streams.delete(id)
        for(const r of clients)r.end('event: expired\ndata: {}\n\n')
      }
      streams.set(id,{close,add(r){
        if(clients.size>=32)throw Error('SUBSCRIBER_LIMIT')
        r.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'})
        clients.add(r)
        r.once('close',()=>{blocked.delete(r);clients.delete(r);if(!clients.size)close()})
        // A fresh snapshot replaces replay even for Last-Event-ID from an old epoch.
        send(r,'resync');schedule()
      }})
    }
    streams.get(id).add(res)
  }
  return {subscribe,token,snapshot,close(){for(const s of streams.values())s.close();tokens.clear()}}
}
