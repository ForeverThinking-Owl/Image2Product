// A standalone distribution always uses its own Core. Source installs use the pinned package.
import {readFile, lstat} from 'node:fs/promises'
import {localPaths,prepareWorkspace,refresh,fieldTool,capture} from './local.mjs'
export const pluginVersion = '0.64.0-alpha.1'
const lock = JSON.parse(await readFile(new URL('./core.lock.json',import.meta.url),'utf8'))
async function loadCore() {
  const bundled = await lstat(new URL('../runtime/',import.meta.url)).catch(e=>{
    if (e.code !== 'ENOENT') throw e
    return null
  })
  const entry = file=>new URL('../runtime/src/'+file+'.js',import.meta.url)
  const {verifyCore,root} = await import(bundled ? entry('integrity') : 'image2project-core/integrity')
  await verifyCore(lock)
  const core = await import(bundled ? entry('service') : 'image2project-core')
  if (core.protocol !== lock.protocol) throw Error('Unsupported Core protocol')
  return {core,root}
}

let pending
export async function createRuntime(options) {
  const {core,root} = await (pending ??= loadCore())
  const env=options?.env??process.env
  const {dir,runs}=localPaths(env)
  if(!options?.probe)await prepareWorkspace(dir,runs)
  const runtime = await core.createRuntime({...options,env:{...env,I2P_WORKSPACE:env.I2P_WORKSPACE||dir,I2P_RUNS_ROOT:runs}})
  if (runtime.version !== lock.version) throw Error('Incompatible Core version')
  const workspace=()=>refresh(dir,runtime.runsRoot,root,env.I2P_PYTHON,env.I2P_LOCAL_WEB)
  async function call(name,args,signal){
    if(!options?.softwareOnly && name===fieldTool.name){
      const result=await capture(dir,root,env.I2P_PYTHON,args,signal)
      if(result.ok)result.workspace=await workspace().catch(()=>({available:false}))
      return result
    }
    const result=await runtime.call(name,args,signal)
    if(!options?.probe && result?.ok && ['i2p_project_start','i2p_project_continue'].includes(name)){
      result.workspace=await workspace().catch(()=>({available:false}))
    }
    return result
  }
  const list=()=>options?.softwareOnly?runtime.list():[...runtime.list(),structuredClone(fieldTool)]
  return {...runtime,workspace,call,list,version:pluginVersion,check:async()=>({
    ...await runtime.check(),tools:list().map(t=>t.name),version:pluginVersion,core_version:runtime.version
  })}
}

export function pluginEnv(env=process.env) {
  return {...env,I2P_PROJECT_ONLY:env.I2P_PROJECT_ONLY==='0'?'0':'1',I2P_PROJECT_GUIDED:'1'}
}
