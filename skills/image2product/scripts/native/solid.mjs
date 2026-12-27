import {Worker} from 'node:worker_threads'

export function inspectSolids(input,{signal,timeout=60000}={}) {
  signal?.throwIfAborted()
  if(!Number.isInteger(timeout)||timeout<1||timeout>120000||Buffer.byteLength(JSON.stringify(input))>2**20)
    throw Error('INVALID_SOLID_JOB')
  const worker=new Worker(new URL('./solid-worker.mjs',import.meta.url),{
    workerData:input,resourceLimits:{maxOldGenerationSizeMb:256},execArgv:[],env:{}
  })
  return new Promise((resolve,reject)=>{
    const cancel=()=>finish(Error('CANCELLED'))
    const timer=setTimeout(()=>finish(Error('GEOMETRY_TIMEOUT')),timeout)
    signal?.addEventListener('abort',cancel,{once:true})
    let done=false
    function finish(err,value,exited=false){
      if(done)return
      done=true
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
      if(!exited)void worker.terminate()
      if(err)reject(err)
      else resolve(value)
    }
    // Wait for the one-shot worker's natural exit before handing its result
    // back. A forced termination can overlap V8's WASM code cleanup.
    let reply
    worker.once('message',msg=>{reply=msg})
    worker.once('error',finish)
    worker.once('exit',code=>{
      if(code!==0||!reply)return finish(Error('GEOMETRY_WORKER_EXIT'),null,true)
      finish(reply.error?Error(reply.error):null,reply.value,true)
    })
  })
}
