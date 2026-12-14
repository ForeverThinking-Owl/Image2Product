// Bind one reviewed engineering record to the files the user actually sees.
import path from 'node:path'
import fs from 'node:fs/promises'
import {bytes,sha,digest,readRegular} from '../../product/store.js'
import {readDesign} from './design.js'
import {componentCad} from './component-cad.js'
import {scope,inspect,publish} from './structure-cad.js'
import {patternSheet,patternPage} from './industry-viewer.js'

export const industryPlan=context=>readDesign(context,'industry_plan')
const patternContract={
  schema:'i2p-pattern-candidate/1.0',
  artifacts:['request.json','report.json','patterns.svg','index.html'],
  async page(read){
    const {engineering}=JSON.parse(await read('report.json'))
    return patternPage(engineering,(await read('patterns.svg')).toString('base64'))
  }
}

export async function industryBuild(context){
  const {args,store,runsRoot,signal}=context
  const {reviewed_plan_sha256:pin,...request}=args
  const engineering=await industryPlan({...context,args:request})
  if(!digest(pin)||pin!==engineering.plan_sha256)throw Error('Changed design or engineering evidence. Review again.')
  const common={reviewed_plan_sha256:pin,industry_request:request}
  const binding=request.source_binding_sha256??null
  let result
  if(request.industry==='panel'){
    const component={...common,recipe:request.recipe,design_context:{schema_version:'i2p-design/1.0',
      target_id:request.target_id??null,plan_sha256:pin,source_binding_sha256:binding}}
    if(store)component.run_id=store.runId
    result=await componentCad({...context,args:component,engineering,check:false})
  }else{
    const parent=await scope(store,runsRoot,true,'pattern')
    const execute=async folder=>{
      const files={}
      for(const [name,data] of [['report.json',bytes({engineering})],['patterns.svg',Buffer.from(patternSheet(engineering))]]){
        await fs.writeFile(path.join(folder,name),data,{flag:'wx'})
        files[name]=sha(data)
      }
      return {files}
    }
    result=await publish({parent,execute,args:store?{...common,run_id:store.runId}:common,
      source_binding_sha256:binding,store,signal,layout:'flat_patterns',contract:patternContract})
  }
  return {...result,industry:request.industry,engineering_status:engineering.status,
    review_id:result.component_id??result.preview_id,review_sha256:result.component_sha256??result.receipt_sha256}
}

export async function industryCheck(context){
  const {args,store,runsRoot}=context
  const {industry,review_id:id,review_sha256:pin}=args
  if(!/^[a-f0-9]{32}$/.test(id)||!digest(pin))throw Error('Invalid review identity')
  const result=industry==='panel'
    ?await componentCad({...context,check:true,args:{run_id:args.run_id,component_id:id,component_sha256:pin}})
    :await inspect(path.join(await scope(store,runsRoot,false,'pattern'),id),id,pin,store,patternContract)
  const dir=path.dirname(result.receipt_file)
  const receipt=await readRegular(dir,result.receipt_file)
  if(sha(receipt)!==pin)throw Error('Changed receipt')
  const read=async name=>{
    const data=await readRegular(dir,result.files[name])
    if(sha(data)!==JSON.parse(receipt).files[name])throw Error('Changed review artifact')
    return JSON.parse(data)
  }
  const saved=await read('request.json')
  const request=saved.industry_request
  if(request?.industry!==industry||request.run_id!==args.run_id||
    (industry==='panel'&&!bytes(request.recipe).equals(bytes(saved.recipe))))throw Error('Review context mismatch')
  const replay=await industryPlan({...context,args:request})
  if(replay.plan_sha256!==saved.reviewed_plan_sha256||!bytes(replay).equals(bytes((await read('report.json')).engineering)))
    throw Error('Engineering evidence differs from current replay')
  return {...result,industry,review_id:id,review_sha256:pin,engineering_status:replay.status,engineering:replay}
}
