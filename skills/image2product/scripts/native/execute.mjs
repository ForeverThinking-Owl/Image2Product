import {Worker} from 'node:worker_threads'
import {dispatch,implemented} from './dispatch.mjs'

export function execute(tool,args,signal){
  if(tool!=='i2p_compute'||!implemented.includes(args?.method))return dispatch(tool,args)
  return new Promise(resolve=>{
    signal?.throwIfAborted()
    const worker=new Worker(new URL('./compute-worker.mjs',import.meta.url),{
      workerData:args,execArgv:[],env:{},resourceLimits:{maxOldGenerationSizeMb:128}
    })
    let done=false
    const stop=error=>finish({ok:false,execution:'local',error})
    const abort=()=>stop('CANCELLED')
    const timer=setTimeout(()=>stop('CALCULATION_TIMEOUT'),args.method.startsWith('cad.')||args.method==='profile.design'?70000:15000)
    function finish(result,exited=false){
      if(done)return
      done=true
      clearTimeout(timer)
      signal?.removeEventListener('abort',abort)
      if(!exited)void worker.terminate()
      resolve(result)
    }
    signal?.addEventListener('abort',abort,{once:true})
    let reply
    worker.once('message',result=>{reply=result})
    worker.once('error',()=>stop('CALCULATION_WORKER_FAILED'))
    worker.once('exit',code=>finish(code===0&&reply?reply:{
      ok:false,execution:'local',error:code===0?'INVALID_NATIVE_RESPONSE':'CALCULATION_WORKER_EXIT'
    },true))
  })
}
