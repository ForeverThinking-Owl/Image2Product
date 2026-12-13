// A study always points at one complete CAD candidate, never at mutable "latest" files.
import fs from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {runConnector} from '../../python-domain.js'
import {bytes,sha,digest,safeDir,readRegular} from '../../product/store.js'
import {scope,inspect} from './structure-cad.js'

const artifacts=['plan.json','report.json','members.csv','bands.csv','hardware.csv','holes.csv','drilled-cores.step']
const schema='i2p-structure-process/1.0'
const identifier=value=>typeof value==='string'&&/^[0-9a-f]{32}$/.test(value)
const limits={authority:'CONCEPT_ONLY',production_release:'NONE',machine_execution:'DISABLED'}

async function verify(folder,parent,id,pin){
  if(!digest(pin)||await fs.realpath(folder)!==folder)throw Error('Invalid study path or digest')
  const data=await readRegular(folder,path.join(folder,'receipt.json'),32768)
  if(sha(data)!==pin)throw Error('Study receipt mismatch')
  const r=JSON.parse(data)
  if(r.schema_version!==schema||r.study_id!==id||r.preview_id!==parent.preview_id||
    r.receipt_sha256!==parent.receipt_sha256||r.run_id!==parent.run_id||
    Object.entries(limits).some(([k,v])=>r[k]!==v)||Object.keys(r.files).length!==artifacts.length)
    throw Error('Unexpected study binding')
  const files={}
  for(const name of artifacts){
    const file=path.join(folder,name)
    if(sha(await readRegular(folder,file))!==r.files[name])throw Error('Study file mismatch: '+name)
    files[name]=file
  }
  return {ok:true,status:'STUDY_FILES_VERIFIED',...limits,...parent,study_id:id,study_sha256:pin,
    files,receipt_file:path.join(folder,'receipt.json')}
}

export async function structureProcess({args,check,config,store,runsRoot,signal}){
  const {preview_id,receipt_sha256,plan}=args
  if(!identifier(preview_id))throw Error('Invalid preview_id')
  const parent={preview_id,receipt_sha256,run_id:store?.runId??null}
  const folder=path.join(await scope(store,runsRoot,false),preview_id)
  const validate=()=>inspect(folder,preview_id,receipt_sha256,store)
  await validate()
  const root=path.dirname(path.dirname(folder)),base=path.join(root,'structure-studies')
  if(check){
    if(!identifier(args.study_id))throw Error('Invalid study_id')
    return verify(path.join(base,args.study_id),parent,args.study_id,args.study_sha256)
  }
  const execute=directory=>runConnector('structure_process',{folder,receipt_sha256,plan:plan??null,directory,
    configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
    {configured:config.pythonPath,signal})
  if(plan===undefined)return {...await execute(null),...parent}
  if(!plan||typeof plan!=='object'||Array.isArray(plan))throw Error('Invalid study plan')
  await safeDir(root,base)
  const id=randomUUID().replaceAll('-',''),pending=path.join(base,'.pending-'+id),target=path.join(base,id)
  await fs.mkdir(pending,{mode:0o700})
  try{
    const result=await execute(pending)
    if(result.status==='REVISE_PLAN')return {...result,...parent}
    if(result.status!=='READY_FOR_REVIEW')throw Error('Incomplete study')
    const receipt=bytes({schema_version:schema,...limits,...parent,study_id:id,
      created_at:new Date().toISOString(),files:result.files})
    await fs.writeFile(path.join(pending,'receipt.json'),receipt,{flag:'wx'})
    const checked=await verify(pending,parent,id,sha(receipt))
    await validate()
    if(signal?.aborted)throw Error('Study cancelled')
    await fs.rename(pending,target)
    return {...result,...checked,status:result.status,files:Object.fromEntries(artifacts.map(n=>[n,path.join(target,n)])),
      receipt_file:path.join(target,'receipt.json')}
  }finally{
    await fs.rm(pending,{recursive:true,force:true})
  }
}

export async function structureVerify(context){
  const {args,store,runsRoot,config,signal}=context
  const {preview_id,receipt_sha256,study_id,study_sha256,scenario}=args
  if(scenario===null)throw Error('Omit scenario to request a template')
  const validate=()=>structureProcess({...context,check:true})
  await validate()
  const folder=path.join(await scope(store,runsRoot,false),preview_id)
  const result=await runConnector('structure_verify',{folder,receipt_sha256,study_id,study_sha256,
    scenario:scenario??null,configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
    {configured:config.pythonPath,signal})
  await validate()
  return {...result,preview_id,receipt_sha256,study_id,study_sha256,run_id:store?.runId??null,
    scenario_sha256:scenario===undefined?null:sha(bytes(scenario))}
}
