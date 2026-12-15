// The desktop owns workspace discovery. Keep the wire schemas pinned to Core.
import {fileURLToPath} from 'node:url'
import {localPaths,refresh,fieldTool,capture,observer} from './local.mjs'
import {tools} from './remote.mjs'
import {project} from './project.mjs'
export const pluginVersion='0.64.0-alpha.3'
export function pluginEnv(env=process.env){return {...env,I2P_PROJECT_ONLY:'1',I2P_PROJECT_GUIDED:'1'}}
export function desktopTools(){
  const list=structuredClone([...tools,fieldTool])
  const resume=list.find(t=>t.name==='i2p_project_continue')
  resume.description=resume.description.replace('recent as project_id alone','recent as project_id with an optional search string')
  resume.inputSchema.properties.search={type:'string',maxLength:120,description:'Local project name filter, only with project_id recent.'}
  const axis=maximum=>({type:'array',minItems:1,maxItems:15,items:{type:'number',minimum:1,maximum}})
  const metrics=['deflection','net_yield','cost','parts','hardware','features','reserve_N']
  resume.inputSchema.properties.optimization={
    type:'object',additionalProperties:false,
    description:'Local panel study only. Use separately. Compare automatically, then draft only inside user-authorized choices with guide.resume and a new request_id. Never approves or exports.',
    properties:{
      mode:{type:'string',enum:['compare','draft'],default:'compare'},
      objective:{type:'string',enum:[...metrics,'balanced'],default:'deflection',
        description:'Use balanced to score feasible alternatives across metrics. Maximize yield and minimum rated joint reserve, minimize other metrics.'},
      weights:{type:'object',additionalProperties:false,minProperties:2,
        description:'Only for balanced. Set 2 or more priorities. Cost requires complete prices and reserve_N requires declared ratings.',
        properties:Object.fromEntries(metrics.map(k=>[k,{type:'integer',minimum:1,maximum:100}]))},
      choices:{type:'object',additionalProperties:false,
        description:'Alternatives, including keeping each current value. At most 16 combinations. Omit for read-only automatic deflection trials.',
        properties:{width_mm:axis(10000),depth_mm:axis(10000),thickness_mm:axis(150),
          interior_supports:{type:'array',minItems:1,maxItems:3,items:{type:'integer',minimum:0,maximum:2},
            description:'Interior uprights dividing every shelf level into equal bays. Use full load per bay. Requires permission to change openings.'},
          divider_mount:{type:'array',minItems:1,maxItems:2,items:{type:'string',enum:['FIXED','REMOVABLE']}},
          joint_rules:{type:'array',minItems:1,maxItems:15,items:{type:'object',minProperties:1,maxProperties:120,additionalProperties:{type:'string'}},
            description:'Alternative maps of existing joint IDs to specific catalog SKUs. Preserve unlisted rules. Never infer capacities.'},
          material:{type:'array',minItems:1,maxItems:3,items:{type:'string',enum:['MDF','particleboard','plywood']}}}},
      study_sha256:{type:'string',pattern:'^[a-f0-9]{64}$',description:'Optional draft guard from compare with identical objective and choices.'}
    }}
  const id=resume.inputSchema.properties.project_id
  const local='Call with only project_id "workspace" on first connection to create or find the local workspace, even offline. Return workspace.index to the user.'
  resume.description=local+' '+resume.description
  id.description=local+' '+id.description
  id.pattern='^workspace$|'+id.pattern
  return list
}
export async function createRuntime(options={}){
  const env=options.env??process.env
  const paths=localPaths(env,!options.probe||options.setup)
  const {dir,runs,home,config,knowledge,legacy}=paths
  const root=fileURLToPath(new URL('.',import.meta.url))
  const workspace=()=>refresh(paths,root,env.I2P_PYTHON,env.I2P_LOCAL_WEB)
  const list=()=>options.softwareOnly?structuredClone(tools):desktopTools()
  // MCP discovery must not wait for Python to index a large workspace.
  const observe=observer(config,options.native||(options.stdio&&env.I2P_CONNECTOR))
  const ready=options.probe?null:workspace()
  if(options.stdio)ready.catch(error=>process.stderr.write('Image2Project workspace: '+error.message+'\n'))
  const initial=options.stdio?null:await ready
  const note=async stage=>{
    if(!observe)return
    try{await ready;await observe(stage)}catch{ /* Tool calls surface startup failures. */ }
  }
  async function call(name,args,signal){
    if(options.stdio)await ready
    if(name==='i2p_project_continue'&&args?.project_id==='workspace'){
      if(options.softwareOnly||Object.keys(args).length!==1)return {ok:false,error:'WORKSPACE_ONLY'}
      const view=await workspace()
      await note('workspace')
      return {ok:true,execution:'local',version:pluginVersion,workspace:view}
    }
    const result=!options.softwareOnly&&name===fieldTool.name
      ?await capture(legacy?dir:knowledge,root,env.I2P_PYTHON,args,signal)
      :await project(env,paths,name==='i2p_doctor'?'i2p_project_continue':name,
          name==='i2p_doctor'?{project_id:'environment'}:args,signal)
    // A committed operation must not look retryable if only the subsequent refresh failed.
    if(result.ok&&!options.probe)result.workspace=await workspace().catch(error=>({available:false,error:error.message}))
    return result
  }
  return {paths,home,note,ready,desktop:!options.softwareOnly,runsRoot:runs,workspaceRoot:dir,workspace,initial,list,call,version:pluginVersion,
    check:async()=>({...await call('i2p_project_continue',{project_id:'environment'}),tools:list().map(t=>t.name),version:pluginVersion})}
}
