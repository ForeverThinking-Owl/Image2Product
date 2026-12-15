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
  const scalar={type:['number','string']}
  const coordinate={type:'array',items:scalar,minItems:2,maxItems:2}
  const xyz={...coordinate,minItems:3,maxItems:3}
  const load={type:'object',additionalProperties:false,required:['id','point_mm','force_N'],
    properties:{id:{type:'string'},point_mm:xyz,force_N:xyz}}
  const scenario={type:'object',additionalProperties:false,required:['id','point_loads'],
    properties:{id:{type:'string'},point_loads:{type:'array',maxItems:32,items:load}}}
  const contacts={type:'array',minItems:3,maxItems:32,items:coordinate,description:'Sourced floor contact XY pairs in millimetres on Z=0, relative to the envelope minimum.'}
  const constraints={type:['object','null'],additionalProperties:false,minProperties:1,
    description:'Local requirements. Merge supplied fields. Use locked [] to release locks separately or null to clear. Priorities never authorize edits.',
    properties:{
      locked:{type:'array',uniqueItems:true,items:{type:'string',enum:['width_mm','height_mm','depth_mm','material','thickness_mm','dividers','interior_supports','divider_mount']}},
      min_clear_width_mm:{type:'number',minimum:0.001,maximum:10000},min_clear_height_mm:{type:'number',minimum:0.001,maximum:10000},
      budget:{type:'object',additionalProperties:false,required:['amount','currency'],properties:{amount:{type:'string'},currency:{type:'string',pattern:'^[A-Z]{3}$'}}},
      objective:{type:'string',enum:['deflection','cost','net_yield','features','hardware','balanced']}}}
  for(const tool of list){
    const changes=tool.inputSchema.properties.changes
    if(!changes)continue
    changes.properties={...changes.properties,design_constraints:constraints,floor_contacts_mm:contacts,stability:{type:'object',
      additionalProperties:false,required:['source','mass_kg','center_of_mass_mm','gravity_m_s2','min_tipping_margin_mm','load_cases'],
      properties:{source:{type:'string',minLength:1,maxLength:240},mass_kg:scalar,center_of_mass_mm:xyz,gravity_m_s2:scalar,
        min_tipping_margin_mm:scalar,friction_coefficient:scalar,load_cases:{type:'array',minItems:1,maxItems:8,items:scenario},
        contact_options_mm:{type:'array',maxItems:8,items:contacts}},
      description:'Local whole-assembly case. Supply source, mass_kg, center_of_mass_mm [x,y,z], gravity_m_s2, min_tipping_margin_mm, load_cases [{id,point_loads:[{id,point_mm,force_N}]}], optional friction_coefficient and contact_options_mm. Applied loads are additional to the mass. Use sourced values only.'}}
  }
  const metrics=['deflection','net_yield','cost','parts','hardware','features','reserve_N']
  resume.inputSchema.properties.optimization={
    type:'object',additionalProperties:false,
    description:'Local panel study only. Use separately. Compare automatically, then draft only inside user-authorized choices with guide.resume and a new request_id. Never approves or exports.',
    properties:{
      mode:{type:'string',enum:['compare','draft'],default:'compare'},
      max_rounds:{type:'integer',minimum:1,maximum:4,default:1,description:'One grid or 2 to 4 block search rounds with explicit choices and at most 15 neighbors per round.'},
      min_gain:{type:'number',minimum:0,maximum:1000000000,default:0,description:'Minimum positive incremental gain in objective units or balanced points.'},
      reuse_experience:{type:'boolean',default:true,description:'Recheck compatible locally reviewed methods in automatic comparisons only.'},
      objective:{type:'string',enum:[...metrics,'balanced','stability_margin_mm','clearance_mm'],
        description:'Omit to follow the engineering diagnosis. Use stability_margin_mm separately for floor patterns or balanced for tradeoffs. Maximize yield, clearance, stability margin and minimum rated joint reserve, minimize other metrics.'},
      weights:{type:'object',additionalProperties:false,minProperties:2,
        description:'Only for balanced. Set 2 or more priorities. Cost requires complete prices and reserve_N requires declared ratings.',
        properties:Object.fromEntries(metrics.map(k=>[k,{type:'integer',minimum:1,maximum:100}]))},
      choices:{type:'object',additionalProperties:false,
        description:'Alternatives, including keeping each current value. Default grid at most 16 combinations. Omit for read-only diagnosis and automatic comparisons.',
        properties:{floor_contacts_mm:{type:'array',items:contacts,minItems:1,maxItems:15},width_mm:axis(10000),height_mm:axis(10000),depth_mm:axis(10000),thickness_mm:axis(150),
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
  resume.description=local+' Use reply "design plan" alone with a local project to see verification and failure history. '+resume.description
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
