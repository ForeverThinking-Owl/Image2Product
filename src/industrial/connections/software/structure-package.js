// Publish complete, separately pinned review packages beside their parent studies.
import fs from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {runConnector} from '../../python-domain.js'
import {bytes,sha,digest,safeDir,readRegular} from '../../product/store.js'
import {scope} from './structure-cad.js'
import {structureProcess} from './structure-process.js'

const artifacts=['index.html','manifest.json','review.zip']
const schema='i2p-structure-package/1.0'
const limits={authority:'CONCEPT_ONLY',production_release:'NONE',machine_execution:'DISABLED',manufacturing_status:'HOLD'}

async function verify(folder,parent,id,pin){
  if(!digest(pin)||await fs.realpath(folder)!==folder)throw Error('Invalid package path or digest')
  const data=await readRegular(folder,path.join(folder,'receipt.json'),32768)
  if(sha(data)!==pin)throw Error('Package receipt mismatch')
  const r=JSON.parse(data)
  if(r.schema_version!==schema||r.package_id!==id||Object.keys(r.files).length!==artifacts.length||
     Object.entries({...limits,...parent}).some(([k,v])=>r[k]!==v))throw Error('Unexpected package binding')
  const files={}
  for(const name of artifacts){
    const file=path.join(folder,name)
    if(sha(await readRegular(folder,file))!==r.files[name])throw Error('Package file mismatch: '+name)
    files[name]=file
  }
  return {ok:true,status:'PACKAGE_FILES_VERIFIED',...limits,...parent,package_id:id,package_sha256:pin,
    files,receipt_file:path.join(folder,'receipt.json')}
}

export async function structurePackage(context){
  const {args,check,config,store,runsRoot,signal}=context
  const {preview_id,receipt_sha256,study_id,study_sha256,stock,scenario}=args
  const parent={preview_id,receipt_sha256,study_id,study_sha256,run_id:store?.runId??null}
  const validate=()=>structureProcess({...context,check:true})
  await validate()
  const candidates=await scope(store,runsRoot,false),root=path.dirname(candidates)
  const base=path.join(root,'structure-packages')
  if(check){
    const id=args.package_id
    if(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id))throw Error('Invalid package_id')
    return verify(path.join(base,id),parent,id,args.package_sha256)
  }
  const execute=directory=>runConnector('structure_package',{folder:path.join(candidates,preview_id),
    receipt_sha256,study_id,study_sha256,stock:stock??null,scenario:scenario??null,directory,
    configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
    {configured:config.pythonPath,signal})
  if(stock===undefined&&scenario===undefined)return {...await execute(null),...parent}
  if(!stock||!scenario)throw Error('Provide both stock and scenario or omit both for a template')
  await safeDir(root,base)
  const id=randomUUID().replaceAll('-',''),pending=path.join(base,'.pending-'+id),target=path.join(base,id)
  await fs.mkdir(pending,{mode:0o700})
  try{
    const result=await execute(pending)
    if(result.status==='REVISE_STOCK')return {...result,...parent}
    if(result.status!=='REVIEW_REQUIRED'||Object.entries(limits).some(([k,v])=>result[k]!==v))
      throw Error('Incomplete package')
    const receipt=bytes({schema_version:schema,...parent,...limits,package_id:id,
      created_at:new Date().toISOString(),files:result.files})
    await fs.writeFile(path.join(pending,'receipt.json'),receipt,{flag:'wx'})
    const checked=await verify(pending,parent,id,sha(receipt))
    await validate()
    if(signal?.aborted)throw Error('Package cancelled')
    await fs.rename(pending,target)
    return {...result,...checked,status:result.status,files:Object.fromEntries(artifacts.map(n=>[n,path.join(target,n)])),
      receipt_file:path.join(target,'receipt.json')}
  }finally{
    await fs.rm(pending,{recursive:true,force:true})
  }
}

export async function structurePreflight(context){
  const {args,store,runsRoot,signal,config}=context
  const {preview_id,receipt_sha256,study_id,study_sha256,package_id,package_sha256,profile,trial}=args
  const pins={receipt_sha256,study_id,study_sha256,package_id,package_sha256}
  const validate=()=>structurePackage({...context,check:true})
  await validate()
  const folder=path.join(await scope(store,runsRoot,false),preview_id)
  const result=await runConnector('structure_preflight',{folder,...pins,profile:profile??null,trial:trial??null},
    {configured:config.pythonPath,signal})
  await validate()
  return {...result,...pins,preview_id,run_id:store?.runId??null}
}
