import {localPaths,prepareWorkspace} from './local.mjs'
import {tools,project,engineeringCall} from './project.mjs'
export const pluginVersion='0.73.0-rc.1'
function tool(name,description,properties,required,readOnlyHint=true){
  return {name,description,inputSchema:{type:'object',additionalProperties:false,properties,required},
    annotations:{readOnlyHint,openWorldHint:false}}
}

export function engineeringTools(){
  const p=tools[1].inputSchema.properties
  const text={type:'string',minLength:1,maxLength:160}
  const object={type:'object',additionalProperties:true}
  const context={project_id:{type:'string',pattern:'^[0-9a-f]{32}$'},expected_revision:p.expected_revision,expected_revision_sha256:p.expected_revision_sha256}
  const method={method:text,inputs:object}
  const operations=[
    tool('i2p_discover','List local engineering methods or describe one method with input structure, units, assumptions and example. No project needed.',
      {query:text,industry:{type:'string',enum:['general','panel_furniture']},method:text},[]),
    tool('i2p_compute','Run one discovered engineering method, including panel.analyze. Conditional result only. No project, file writes or production approval.',method,['method','inputs']),
    tool('i2p_observe','Observe a saved model. Use view for paths, add render:true for an actual mesh projection, mesh for isolation and reference:true to include a pinned reference image if available. Check delivery and images before claiming visibility. Also supports summary, ray, measure, section, compare, selection or appearance (only an explicitly shared request). Reacquire picks after each edit.',
      {...context,observation:object},['project_id','expected_revision','observation']),
    tool('i2p_record','List/get evidence or save a recomputed result in a named slot. Save requires method, inputs, inputs_origin for every input and targets (model, part IDs or mesh IDs). Supply previous_id when replacing a slot. Keep method, targets, dependencies and geometry bindings for required checks. Optional geometry_inputs maps omitted mm inputs to {mesh,axis} or {picks:[two pinned ray picks]}. For a single span bind span_mm to {axis,from:{mesh,face:max},to:{mesh,face:min}}, ordered targets and divider_count 0. Use optional source_ref and an explicit criterion for geometry.even_openings. References to other slots are revision-bound.',
      {...context,...method,action:{type:'string',enum:['save','get','list']},slot:text,revision:{type:'integer',minimum:1},
       criterion:object,source_ref:text,use:{type:'string',enum:['operating','excluded_boundary']},exclusion:text,
       dependencies:{type:'array',items:{type:'object',additionalProperties:false,required:['type','id'],properties:{type:{enum:['slot','part','operation','feature','connection','parameter']},id:text}}},targets:{type:'array',items:text},previous_id:{type:'string',pattern:'^[a-f0-9]{64}$'},
       inputs_origin:{type:'object',additionalProperties:{type:'string',enum:['assumption','host_proposal','user_requirement','material_catalog','external_measurement']}},
       geometry_inputs:object},['action','project_id','expected_revision'],false),
  ]
  return operations
}

export async function createRuntime({env=process.env,probe=false}={}){
  const paths=localPaths(env,!probe)
  let storage
  async function call(name,args,signal){
    if(name==='i2p_discover'||name==='i2p_compute')return engineeringCall(env,null,name,args,signal)
    storage??=prepareWorkspace(paths).catch(error=>{storage=null;throw error})
    await storage
    if(name==='i2p_record'||name==='i2p_artifact')return engineeringCall(env,paths,name,args,signal)
    if(name==='i2p_observe'){
      if(!args?.observation||Object.keys(args).some(k=>!['project_id','expected_revision','expected_revision_sha256','observation'].includes(k)))
        return {ok:false,error:'OBSERVATION_ONLY'}
      return project(env,paths,'i2p_project_continue',args,signal)
    }
    return project(env,paths,name,args,signal)
  }
  return {paths,home:paths.home,runsRoot:paths.runs,call,version:pluginVersion}
}
