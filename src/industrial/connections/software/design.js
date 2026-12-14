// Only dispatch internal candidate handlers. Hosts cannot supply a worker, path or tool name.
import path from 'node:path'
import fs from 'node:fs/promises'
import {runConnector} from '../../python-domain.js'
import {bytes,sha,readRegular,digest} from '../../product/store.js'
import {structureCad} from './structure-cad.js'
import {componentCad} from './component-cad.js'
import {surfaceCad} from './surface-cad.js'
import {topologyCad} from './topology-cad.js'

const actions=new Map([
  ['structure',[structureCad,'preview_id','receipt_sha256',[]]],
  ['component',[componentCad,'component_id','component_sha256',['structure']]],
  ['surface',[surfaceCad,'surface_id','surface_sha256',['component']]],
  ['topology',[topologyCad,'topology_id','topology_sha256',['component','surface']]]
])

export const designStructures=context=>readDesign(context,'design_structures')
export const designSearch=context=>readDesign(context,'design_search')
export const designSelect=context=>readDesign(context,'design_select')
export const supplyCatalog=context=>readDesign(context,'supply_catalog')
export const supplySelect=context=>readDesign(context,'supply_select')
export const supplyBom=context=>withComponent(context,'supply_bom',context.args)
export const assemblyModel=context=>withComponent(context,'assembly_model',context.args.study?.bom)
export const assemblyDesign=context=>withComponent(context,'assembly_design',context.args.study?.bom)
export const assemblyCheck=context=>withComponent(context,'assembly_check',context.args.study?.bom)
export const mechanicsModel=context=>withComponent(context,'mechanics_model',context.args.study?.bom)
export const mechanicsCheck=context=>withComponent(context,'mechanics_check',context.args.study?.bom)
export const mechanicsFeedback=context=>withComponent(context,'mechanics_feedback',context.args.study?.bom)
async function contactStudy(context,operation){
  const {args,config,signal}=context
  const configuration={pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}
  const input={request:args,configuration}
  if(operation.startsWith('engineering_')&&(args.case_sha256!==undefined||args.remember===true)){
    if(operation==='engineering_select'&&args.remember===true)await fs.mkdir(context.runsRoot,{recursive:true})
    input.root=await fs.realpath(context.runsRoot)
  }
  if(args.checkpoint!==undefined){
    const checked=await componentCad({...context,check:true,args:args.checkpoint})
    const root=path.dirname(checked.receipt_file)
    const receipt=await readRegular(root,checked.receipt_file,32768)
    if(sha(receipt)!==args.checkpoint.component_sha256)throw Error('Changed component receipt')
    const data=await readRegular(root,checked.files['assembly.step'],1048576)
    const digest=sha(data)
    if(digest!==JSON.parse(receipt).files['assembly.step'])throw Error('Changed component STEP')
    input.verified_step={checkpoint:args.checkpoint,step_base64:data.toString('base64'),step_sha256:digest}
  }
  return runConnector(operation,input,{configured:config.pythonPath,signal})
}
export const engineeringPlan=context=>contactStudy(context,'engineering_plan')
export const engineeringSearch=context=>contactStudy(context,'engineering_search')
export const engineeringSelect=context=>contactStudy(context,'engineering_select')
export const verificationPlan=context=>contactStudy(context,'verification_plan')
export const verificationRefine=context=>contactStudy(context,'verification_refine')
export const verificationAssess=context=>contactStudy(context,'verification_assess')
export const dynamicsModes=context=>contactStudy(context,'dynamics_modes')
export const dynamicsResponse=context=>contactStudy(context,'dynamics_response')
export const dynamicsCompare=context=>contactStudy(context,'dynamics_compare')
export const contactMesh=context=>contactStudy(context,'contact_mesh')
export const contactSolve=context=>contactStudy(context,'contact_solve')
export const contactRefine=context=>contactStudy(context,'contact_refine')
export const simulationModel=context=>withComponent(context,'simulation_model',context.args.study?.bom)
export const simulationSolve=context=>withComponent(context,'simulation_solve',context.args.study?.bom)
export const simulationOptimize=context=>withComponent(context,'simulation_optimize',context.args.study?.bom)
export const processCatalog=context=>readDesign(context,'process_catalog')
export const processPlan=context=>withComponent(context,'process_plan',context.args.bom)
export const processCheck=context=>withComponent(context,'process_check',context.args.study?.bom)

async function withComponent(context,operation,input){
  if(input?.checkpoint===undefined)return readDesign(context,operation)
  const {checkpoint,...bom}=input
  if(!bom.selection||!checkpoint||Object.keys(checkpoint).sort().join(',')!=='component_id,component_sha256')
    throw Error('Supply a G16 selection and one complete component checkpoint')
  const checked=await componentCad({...context,check:true,args:checkpoint})
  const root=path.dirname(checked.receipt_file)
  const receipt=await readRegular(root,checked.receipt_file,32768)
  if(sha(receipt)!==checkpoint.component_sha256)throw Error('Changed component receipt')
  const {files}=JSON.parse(receipt)
  async function pinned(name){
    const data=await readRegular(root,checked.files[name])
    if(sha(data)!==files[name])throw Error('Changed component file: '+name)
    return JSON.parse(data)
  }
  const verified={checkpoint,inputs:await pinned('request.json'),report:await pinned('report.json')}
  const args=operation==='supply_bom'?bom:operation==='process_plan'?{...context.args,bom}:
    {...context.args,study:{...context.args.study,bom}}
  return readDesign({...context,args},operation,{verified})
}
export const designRequirements=context=>readDesign(context,'design_requirements')
export const designStrategy=context=>readDesign(context,'design_strategy')
export const designCompare=context=>readDesign(context,'design_compare')
export const designPlan=context=>readDesign(context,'design_plan')
export const designOptimize=context=>readDesign(context,'design_optimize')

export async function readDesign({args,config,store,signal},operation,extra={}){
  const {run_id,source_binding_sha256,...request}=args
  const source=store?await store.discoverySource():null
  if(source?.source_binding_sha256!==source_binding_sha256)
    throw Error('Refresh the source binding for this run')
  const plan=await runConnector(operation,{request,source,...extra},{configured:config.pythonPath,signal})
  if(store&&sha(bytes(await store.source()))!==source_binding_sha256)throw Error('Source changed during planning')
  return plan
}

function checkpoint(steps,resume,stop){
  if(!resume||Array.isArray(resume)||typeof resume!=='object')throw Error('Expected a checkpoint object')
  const remaining=new Set(Object.keys(resume))
  let count=0
  for(const {kind} of steps){
    const [,id,pin]=actions.get(kind)
    if(!remaining.has(id))break
    if(typeof resume[id]!=='string'||!/^[a-f0-9]{32}$/.test(resume[id])||!digest(resume[pin]))
      throw Error('Incomplete design checkpoint')
    remaining.delete(id)
    remaining.delete(pin)
    count++
  }
  if(remaining.size)throw Error('Supply only a contiguous prefix of receipt pairs')
  const end=stop===undefined?steps.length:steps.findIndex(step=>step.kind===stop)+1
  if(!end||end<count)throw Error('Invalid stop_after for this plan')
  return end
}

export const designRun=context=>dispatch(context,false)

async function dispatch(context,verifyOnly){
  const {reviewed_plan_sha256,resume={},stop_after,...args}=context.args
  const plan=await designPlan({...context,args})
  if(plan.status!=='REVIEW_PLAN')throw Error('Plan is blocked: '+plan.status)
  if(!digest(reviewed_plan_sha256)||plan.plan_sha256!==reviewed_plan_sha256)
    throw Error('Design changed. Review a fresh plan before running.')
  const end=checkpoint(plan.steps,resume,stop_after)
  if(verifyOnly&&plan.steps.some(({kind})=>!Object.hasOwn(resume,actions.get(kind)[1])))
    throw Error('Experience requires a complete existing checkpoint')
  const scope=context.store?{run_id:args.run_id}:{}
  const completed=[],pins={},pairs=new Map()
  const result={schema_version:plan.schema_version,plan_sha256:plan.plan_sha256,target_id:plan.target_id,
    authority:plan.authority,manufacturing_status:'HOLD',production_release:'NONE',machine_execution:'DISABLED',
    warnings:plan.warnings,limitations:plan.limitations,completed,resume:pins}
  for(const {kind,inputs} of plan.steps.slice(0,end)){
    const [handler,id,pin,parents]=actions.get(kind)
    const request=Object.assign({},inputs,...parents.map(k=>pairs.get(k)))
    const reused=Object.hasOwn(resume,id)
    let phase=reused?'CHECKPOINT':'GENERATION'
    try{
      if(context.signal?.aborted)throw Error('Design run cancelled')
      const output=reused?resume:await handler({...context,args:request,check:false})
      const pair={[id]:output[id],[pin]:output[pin]}
      if(!reused)phase='READBACK'
      const checked=await handler({...context,check:true,args:{...scope,...pair}})
      phase='INPUT_BINDING'
      const original=await readRegular(path.dirname(checked.receipt_file),checked.files['request.json'])
      if(!original.equals(bytes(request)))throw Error('Receipt inputs do not match this design and its parents')
      pairs.set(kind,pair)
      Object.assign(pins,pair)
      completed.push({kind,reused,...checked})
    }catch(error){
      return {...result,ok:false,status:'STOPPED',failed_step:kind,failed_phase:phase,error:String(error.message||error)}
    }
  }
  const next=plan.steps[end]?.kind
  return {...result,ok:true,status:next?'PAUSED':'CANDIDATES_VERIFIED',next_step:next??null,
    rigid_handoff:pairs.has('structure')?{tool:'i2p_structure_workflow',
      arguments:{...scope,target_id:args.target_id,resume:pairs.get('structure')}}:null}
}

// The host supplies no storage paths. A lookup never creates a missing runs root.
async function queryCases(context,operation){
  const root=await fs.realpath(context.runsRoot).catch(error=>{
    if(error.code==='ENOENT')return null
    throw error
  })
  return readDesign(context,operation,{root})
}

export const designKnowledge=context=>queryCases(context,'design_knowledge')
export const designReuse=context=>queryCases(context,'design_reuse')

export async function designRemember(context){
  const {resume,...inputs}=context.args
  const {record,verification}=await readDesign({...context,args:inputs},'design_prepare')
  let completed=[]
  if(resume!==undefined){
    if(!verification)throw Error('No selected design to verify')
    const result=await dispatch({...context,args:{...verification,resume,
      reviewed_plan_sha256:record.plan_sha256}},true)
    if(!result.ok||result.status!=='CANDIDATES_VERIFIED'||!result.completed.every(row=>row.reused))
      throw Error(result.error??'Incomplete verification')
    completed=result.completed
  }
  return publishCase(context,record,completed)
}

async function publishCase(context,record,completed){
  const {args,store,config,runsRoot,signal}=context
  const receipts={}
  for(const row of completed)receipts[row.kind]=row[actions.get(row.kind)[2]]
  if(store&&sha(bytes(await store.source()))!==args.source_binding_sha256)throw Error('Source changed before capture')
  if(signal?.aborted)throw Error('Capture cancelled')
  await fs.mkdir(runsRoot,{recursive:true})
  return runConnector('design_remember',{root:await fs.realpath(runsRoot),record,receipts},
    {configured:config.pythonPath,signal})
}

export const designFeedback=context=>readDesign(context,'design_feedback')

export async function designCorrect(context){
  const {reviewed_feedback_sha256,remember=false,resume,...args}=context.args
  if(typeof remember!=='boolean'||!digest(reviewed_feedback_sha256)||!args.search)
    throw Error('Supply the original search, a reviewed correction digest and an optional boolean remember')
  const {record,...report}=await readDesign({...context,args},'design_feedback',{capture:remember})
  if(report.status!=='REVIEW_CORRECTION'||report.feedback_sha256!==reviewed_feedback_sha256)
    throw Error('Blocked or changed correction. Review fresh design feedback before execution.')
  const cad=await dispatch({...context,args:{...report.corrected_plan.arguments,resume,
    reviewed_plan_sha256:report.plan_sha256}},false)
  const result={...report,next_call:null,cad,cad_status:cad.status,resume:cad.resume,
    capture_status:remember?'NOT_SAVED':'NOT_REQUESTED'}
  if(!cad.ok||cad.status!=='CANDIDATES_VERIFIED'){
    return {...result,ok:false,status:'CAD_STOPPED',failed_step:cad.failed_step,
      failed_phase:cad.failed_phase,error:cad.error}
  }
  if(remember){
    try{
      const saved=await publishCase(context,record,cad.completed)
      result.case_sha256=saved.case_sha256
      result.capture_status=saved.status
    }catch(error){
      return {...result,ok:false,status:'CAPTURE_FAILED',error:String(error.message||error)}
    }
  }
  return {...result,status:'CORRECTION_VERIFIED'}
}
