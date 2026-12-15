// All hosts use the same remote engineering transport. No local execution registry.
import {fileURLToPath} from 'node:url'
import {localPaths,prepareWorkspace,refresh,fieldTool,capture} from './local.mjs'
import {engineering,tools} from './remote.mjs'
export const pluginVersion='0.64.0-alpha.1'
export function pluginEnv(env=process.env){return {...env,I2P_PROJECT_ONLY:'1',I2P_PROJECT_GUIDED:'1'}}
export async function createRuntime(options={}){
  const env=options.env??process.env
  const {dir,runs,home}=localPaths(env)
  const root=fileURLToPath(new URL('.',import.meta.url))
  if(!options.probe)await prepareWorkspace(dir,runs)
  const workspace=()=>refresh(dir,runs,root,env.I2P_PYTHON,env.I2P_LOCAL_WEB)
  const list=()=>structuredClone(options.softwareOnly?tools:[...tools,fieldTool])
  async function call(name,args,signal){
    const result=!options.softwareOnly&&name===fieldTool.name
      ?await capture(dir,root,env.I2P_PYTHON,args,signal)
      :await engineering(env,dir,runs,name==='i2p_doctor'?'i2p_project_continue':name,
          name==='i2p_doctor'?{project_id:'environment'}:args,signal)
    if(result.ok&&!options.probe)result.workspace=await workspace().catch(()=>({available:false}))
    return result
  }
  return {home,runsRoot:runs,workspaceRoot:dir,workspace,list,call,version:pluginVersion,
    check:async()=>({...await call('i2p_project_continue',{project_id:'environment'}),tools:list().map(t=>t.name),version:pluginVersion})}
}
