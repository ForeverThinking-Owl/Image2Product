// Extend the desktop project tool schemas with desktop-only project actions.
import {fileURLToPath} from 'node:url'
import {localPaths,prepareWorkspace,refresh,workspaceAccess,fieldTool,capture,observer} from './local.mjs'
import {tools,project,engineeringCall} from './project.mjs'
export const pluginVersion='0.73.0-rc.1'
export function pluginEnv(env=process.env){return {...env,I2P_PROJECT_ONLY:'1',I2P_PROJECT_GUIDED:'1'}}
function inputHelp(args){
  if(Object.keys(args).length!==2)return {ok:false,error:'INPUT_TOPIC_ONLY'}
  const topic=args.reply.slice(5).trim(),fields=desktopTools()[1].inputSchema.properties
  if(!topic)return {ok:true,topics:Object.keys(fields)}
  if(!Object.hasOwn(fields,topic))return {ok:false,error:'UNKNOWN_TOPIC'}
  return {ok:true,topic,schema:fields[topic]}
}

function tool(name,description,properties,required,readOnlyHint=true){
  return {name,description,inputSchema:{type:'object',additionalProperties:false,properties,required},
    annotations:{readOnlyHint,openWorldHint:false}}
}

export function desktopTools(){
  const [start,resume]=structuredClone(tools)
  const p=resume.inputSchema.properties
  const text={type:'string',minLength:1,maxLength:160}
  const object={type:'object',additionalProperties:true}
  const context={project_id:{type:'string',pattern:'^[0-9a-f]{32}$'},expected_revision:p.expected_revision,expected_revision_sha256:p.expected_revision_sha256}
  const method={method:text,inputs:object}
  const project={...context,project_id:{type:'string',pattern:'^(?:[0-9a-f]{32}|recent|environment|workspace)$'},
    handoff:{...object,description:'Use action verify or prepare with plan. Confirm through the workspace after preview.'},restore_revision:p.restore_revision,
    request_id:p.request_id,reply:{type:'string',maxLength:4000},design_result:p.design_result,rebuild:p.rebuild,observation:p.observation,
    search:{type:'string',maxLength:120}}
  resume.inputSchema.properties=project
  resume.description='Use workspace alone for local access, recent to find a project, or reply summary, resume or history with an ID. Read part ID, joint ID, revision N, requests N or chunk 1 with guide.resume. Use reply audit with guide.resume for a read-only snapshot digest check. Copy guide.resume including expected_revision_sha256. Use a fresh request_id to save design_result or rebuild, restore_revision or handoff. Old records are read-only.'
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
    tool('i2p_artifact','Verify exact captured panel or profile geometry. For drawing.pdf supply the recorded OPEN_CASEWORK or PROFILE_ASSEMBLY scope or a standalone plate or fixed dowel pair plan, revision, hash and request_id. Confirmation requires the local workspace.',
      {...context,request_id:p.request_id,method:{type:'string',enum:['panel.analyze','profile.design','drawing.pdf']},inputs:object},['project_id','expected_revision','method','inputs'],false)]
  return [start,resume,...operations,structuredClone(fieldTool)]
}

export async function createRuntime(options={}){
  const env=options.env??process.env
  const paths=localPaths(env,!options.probe||options.setup)
  const {dir,runs,home,config,knowledge}=paths
  const root=fileURLToPath(new URL('.',import.meta.url))
  const workspace=(open=false)=>refresh(paths,root,env.I2P_LOCAL_WEB,open)
  const list=()=>desktopTools().filter(t=>!options.softwareOnly||t.name!==fieldTool.name)
  // Registration and independent calculations do not open a workspace.
  const observe=observer(config,options.native||(options.stdio&&env.I2P_CONNECTOR))
  const ready=Promise.resolve()
  let opened=false,storage
  async function ensureStore(){
    storage??=prepareWorkspace(paths).catch(error=>{storage=null;throw error})
    await storage
  }
  const note=async stage=>{
    if(!observe)return
    try{await ready;await observe(stage)}catch{ /* Tool calls surface startup failures. */ }
  }
  async function call(name,args,signal){
    if(name==='i2p_discover'||name==='i2p_compute')return engineeringCall(env,null,name,args,signal)
    await ensureStore()
    if(name==='i2p_record'||name==='i2p_artifact'){
      const result=await engineeringCall(env,paths,name,args,signal)
      if(opened&&result.ok&&name==='i2p_record'&&args.action==='save'&&!options.probe)
        result.workspace=await workspace().catch(()=>({available:false}))
      return result
    }
    if(name==='i2p_observe'){
      if(!args?.observation||Object.keys(args).some(k=>!['project_id','expected_revision','expected_revision_sha256','observation'].includes(k)))
        return {ok:false,error:'OBSERVATION_ONLY'}
      return project(env,paths,'i2p_project_continue',args,signal)
    }
    if(!options.softwareOnly&&name==='i2p_project_continue'&&args?.project_id==='environment'&&
       typeof args.reply==='string'&&/^input( |$)/.test(args.reply))return inputHelp(args)
    if(name==='i2p_project_continue'&&args?.project_id==='workspace'){
      if(options.softwareOnly||Object.keys(args).length!==1)return {ok:false,error:'WORKSPACE_ONLY'}
      const view=await workspace()
      opened=true
      view.access=await workspaceAccess(view)
      await note('workspace')
      return {ok:true,execution:'local',version:pluginVersion,workspace:view}
    }
    const result=!options.softwareOnly&&name===fieldTool.name
      ?await capture(knowledge,args)
      :await project(env,paths,name,args,signal)
    // A committed operation must not look retryable if only the subsequent refresh failed.
    if(opened&&result.ok&&!options.probe)result.workspace=await workspace().catch(error=>({available:false,error:error.message}))
    if(!options.softwareOnly&&name==='i2p_project_continue'&&/^[a-f0-9]{32}$/.test(args?.project_id)&&args.reply!=='resume')
      result.recover={project_id:args.project_id,reply:'resume'}
    return result
  }
  return {paths,home,note,ready,desktop:!options.softwareOnly,runsRoot:runs,workspaceRoot:dir,workspace,list,call,version:pluginVersion,
    check:async()=>({...await call('i2p_project_continue',{project_id:'environment'}),tools:list().map(t=>t.name),version:pluginVersion})}
}
