import {Worker} from 'node:worker_threads'

export const meshCoordinateBudget=1_200_000

export function inspectSolids(input,options) {
  return runWorker(input,false,options)
}

// A preview never produces STEP bytes or interference evidence.
export function previewSolids(parts) {
  return runWorker({parts},true)
}

function runWorker(input,preview,{signal,timeout=60000}={}) {
  signal?.throwIfAborted()
  // Worker threads clone STEP bytes directly. A JSON array of decimal
  // digits would count the same bytes several times against the job budget.
  const {readback,...definition}=input
  if(!Number.isInteger(timeout)||timeout<1||timeout>120000||
     (readback!=null&&!(readback instanceof Uint8Array))||
     Buffer.byteLength(JSON.stringify(definition))+(readback?.byteLength??0)>2**20)
    throw Error('INVALID_SOLID_JOB')
  const worker=new Worker(new URL('./solid-worker.mjs',import.meta.url),{
    workerData:{input,preview},resourceLimits:{maxOldGenerationSizeMb:256},execArgv:[],env:{}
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
