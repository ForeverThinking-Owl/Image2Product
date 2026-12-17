// Only new, explicitly marked engineering roots are eligible for expiry. The compatibility service owns these projects.
import fs from 'node:fs'
import path from 'node:path'
import {randomBytes,createHash} from 'node:crypto'

const join=path.join, projectId=/^[a-f0-9]{32}$/, ownerId=/^[a-f0-9]{64}$/
const hash=s=>createHash('sha256').update(s).digest('hex')
const directory=p=>!!fs.lstatSync(p,{throwIfNoEntry:false})?.isDirectory()
const entries=p=>directory(p)?fs.readdirSync(p):[]
const touch=p=>{ if(directory(p)) fs.utimesSync(p,new Date(),new Date()) }
export function temporary(root,privateDir,layout) {
  if (layout!=='legacy' && layout!=='projects') throw Error('Invalid service journal layout')
  const journal=layout==='legacy'?'.projects-v2':'Projects'
  const ttl=Number(process.env.I2P_TEMP_SECONDS??86400)
  if(!Number.isSafeInteger(ttl) || ttl<60 || ttl>604800) throw Error('Invalid temporary retention')
  const base=join(root,'.temporary'), markerFile=join(base,layout==='legacy'?'engineering-v1':'engineering-v2')
  // The independently started service must lock the empty sessions directory first.
  const initial=entries(root)
  if(!initial.length || (initial.length===1 && initial[0]==='sessions' &&
      directory(join(root,'sessions')) && !entries(join(root,'sessions')).length)) {
    privateDir(base)
    fs.writeFileSync(markerFile,'Image2Project/1\n',{flag:'wx',mode:0o600,flush:true})
  }
  privateDir(base)
  if(!fs.lstatSync(markerFile,{throwIfNoEntry:false})?.isFile() ||
     fs.readFileSync(markerFile,'utf8')!=='Image2Project/1\n')throw Error('Use a new, dedicated temporary root')
  const expired=privateDir(join(base,'expired'))
  const marker=(o,p)=>join(expired,hash(o+':'+p))
  const sessions=join(root,'sessions')
  const managed=(o,p)=>join(sessions,o,journal,p)
  const gone=(o,p)=>projectId.test(p) && fs.existsSync(marker(o,p)) && !directory(managed(o,p))
  const remove=p=>fs.rmSync(p,{recursive:true,force:true})
  function retire(p) {
    const dest=join(base,'trash-'+randomBytes(16).toString('hex'))
    fs.renameSync(p,dest)
    remove(dest)
  }
  function start(busy) {
    for(const name of entries(base)) if(/^(trash-[a-f0-9]{32})$/.test(name))remove(join(base,name))
    function sweep() {
      try {

        const cutoff=Date.now()-ttl*1000
        for(const o of entries(sessions)) {
          if(!ownerId.test(o) || busy(o))continue
          const session=privateDir(join(sessions,o)),parent=join(session,journal)
          for(const p of entries(parent)) {
            if(!projectId.test(p))continue
            const dir=managed(o,p)
            if(!directory(dir)||fs.statSync(dir).mtimeMs>cutoff)continue
            if(fs.existsSync(join(dir,'HEAD'))) {
              // Keep only a one-way concurrency guard, never an engineering payload.
              const dest=marker(o,p)
              fs.writeFileSync(dest+'.new','expired',{mode:0o600,flush:true})
              fs.renameSync(dest+'.new',dest)
            }
            retire(dir)
          }
          for(const n of ['.concepts','.cache']) {
            const cache=join(session,n)
            if(directory(cache) && fs.statSync(cache).mtimeMs<=cutoff)retire(cache)
          }
        }
      }catch{console.error('Temporary storage cleanup failed. Inspect engineering storage.')}
    }
    sweep()
    const timer=setInterval(sweep,Math.min(60000,ttl*100))
    timer.unref()
    return ()=>clearInterval(timer)
  }
  function completed(owner,result,args) {
    const id=result?.project_id??args?.project_id
    if(projectId.test(id))touch(managed(owner,id))
    // Candidate outputs are consumed by the legacy job before the worker completes.
    const candidates=join(sessions,owner,'.concepts')
    if(directory(candidates))retire(candidates)
  }
  return {start,completed,gone,ttl,journal}
}
