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

export const designPlan=context=>readDesign(context,'design_plan')
export const designOptimize=context=>readDesign(context,'design_optimize')

async function readDesign({args,config,store,signal},operation,extra={}){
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
    try{
      if(context.signal?.aborted)throw Error('Design run cancelled')
      const output=reused?resume:await handler({...context,args:request,check:false})
      const pair={[id]:output[id],[pin]:output[pin]}
      const checked=await handler({...context,check:true,args:{...scope,...pair}})
      const original=await readRegular(path.dirname(checked.receipt_file),checked.files['request.json'])
      if(!original.equals(bytes(request)))throw Error('Receipt inputs do not match this design and its parents')
      pairs.set(kind,pair)
      Object.assign(pins,pair)
      completed.push({kind,reused,...checked})
    }catch(error){
      return {...result,ok:false,status:'STOPPED',failed_step:kind,error:String(error.message||error)}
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
  const {args,store,config,runsRoot,signal}=context
  const {resume,...inputs}=args
  const {record,verification}=await readDesign({...context,args:inputs},'design_prepare')
  const receipts={}
  if(resume!==undefined){
    if(!verification)throw Error('No selected design to verify')
    const result=await dispatch({...context,args:{...verification,resume,
      reviewed_plan_sha256:record.plan_sha256}},true)
    if(!result.ok||result.status!=='CANDIDATES_VERIFIED'||!result.completed.every(row=>row.reused))
      throw Error(result.error??'Incomplete verification')
    for(const row of result.completed)receipts[row.kind]=row[actions.get(row.kind)[2]]
  }
  if(store&&sha(bytes(await store.source()))!==args.source_binding_sha256)throw Error('Source changed before capture')
  if(signal?.aborted)throw Error('Capture cancelled')
  await fs.mkdir(runsRoot,{recursive:true})
  return runConnector('design_remember',{root:await fs.realpath(runsRoot),record,receipts},
    {configured:config.pythonPath,signal})
}
