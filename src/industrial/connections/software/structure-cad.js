// Local candidate snapshots are separate from the reviewed provider job tree.
import fs from 'node:fs/promises'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {runConnector} from '../../python-domain.js'
import {bytes,sha,digest,safeDir,readRegular} from '../../product/store.js'
import {loadViewerAssets} from '../../../web.js'
import {structurePage} from './structure-viewer.js'

const assetsDir=fileURLToPath(new URL('../../../../assets/three/',import.meta.url))
const artifacts=['request.json','draft.json','geometry.json','assembly.step','model.glb','exploded.svg','report.json','index.html']
const schema='i2p-structure-candidate/1.0'

export async function scope(store,runsRoot,create,kind="structure"){
  if(create&&!store)await fs.mkdir(runsRoot,{recursive:true})
  const root=store?.root??await fs.realpath(runsRoot)
  const parent=path.join(store?.dir??path.join(root,'.concepts'),kind+'-candidates')
  if(create)await safeDir(root,parent)
  if(await fs.realpath(parent)!==parent)throw Error('Unsafe candidate directory')
  return parent
}

async function current(store,binding){
  if((store?sha(bytes(await store.source())):null)!==binding)throw Error('Stale structure source binding')
}

export async function inspect(folder,id,pin,store,contract={schema,artifacts}){
  const {schema}=contract
  if(!digest(pin)||await fs.realpath(folder)!==folder)throw Error('Invalid candidate path or digest')
  const data=await readRegular(folder,path.join(folder,'receipt.json'),32768)
  if(sha(data)!==pin)throw Error('Candidate receipt mismatch')
  const r=JSON.parse(data)
  const artifacts=contract.inventory?.(r)??contract.artifacts
  if(r.schema_version!==schema||r.preview_id!==id||r.run_id!==(store?.runId??null)||
     r.authority!=='CONCEPT_ONLY'||r.production_release!=='NONE'||Object.keys(r.files).length!==artifacts.length)
    throw Error('Unexpected candidate receipt')
  const files={}
  let request,report
  for(const name of artifacts){
    const file=path.join(folder,name)
    const content=await readRegular(folder,file)
    if(sha(content)!==r.files[name])throw Error('Candidate file mismatch: '+name)
    if(name==='request.json'&&contract.verify)request=JSON.parse(content)
    if(name==='report.json'&&contract.summary)report=JSON.parse(content)
    files[name]=file
  }
  await current(store,r.source_binding_sha256)
  if(contract.verify)await contract.verify(r,request,store)
  return {...contract.summary?.(report),ok:true,status:'CANDIDATE_FILES_VERIFIED',authority:r.authority,production_release:'NONE',
    machine_execution:'DISABLED',preview_id:id,receipt_sha256:pin,files,receipt_file:path.join(folder,'receipt.json')}
}

export async function structureCad({args,check,config,store,runsRoot,signal}){
  const parent=await scope(store,runsRoot,!check)
  if(check){
    const id=args.preview_id
    if(typeof id!=='string'||!/^[0-9a-f]{32}$/.test(id))throw Error('Invalid preview_id')
    return inspect(path.join(parent,id),id,args.receipt_sha256,store)
  }
  const {run_id,source_binding_sha256,profiles={},...inputs}=args
  if(store){
    inputs.source=await store.discoverySource()
    if(inputs.source.source_binding_sha256!==source_binding_sha256)throw Error('Missing or stale structure binding')
  }else if(source_binding_sha256!==undefined)throw Error('Source binding requires run_id')
  const execute=directory=>runConnector('structure_cad',{directory,inputs,profiles,
      configuration_values:{pythonPath:config.pythonPath??'',cadPythonPath:config.cadPythonPath??''}},
      {configured:config.pythonPath,signal})
  return publish({parent,execute,args,source_binding_sha256,store,signal,layout:inputs.layout,
    contract:{schema,artifacts}})
}

export async function publish({parent,execute,args,source_binding_sha256,store,signal,layout,contract}){
  const {schema,artifacts}=contract
  const id=randomUUID().replaceAll('-',''),pending=path.join(parent,'.pending-'+id),folder=path.join(parent,id)
  await fs.mkdir(pending,{mode:0o700})
  try{
    const result=await execute(pending)
    const read=async name=>{
      const data=await readRegular(pending,path.join(pending,name))
      if(sha(data)!==result.files[name])throw Error('CAD artifact changed during preview generation')
      return data
    }
    const assets=await loadViewerAssets(assetsDir)
    const page=await (contract.page??defaultPage)(read,assets.files,layout)
    const save=async(name,data)=>{
      await fs.writeFile(path.join(pending,name),data,{flag:'wx'})
      result.files[name]=sha(data)
    }
    await save('index.html',Buffer.from(page))
    await save('request.json',bytes(args))
    const receipt=bytes({schema_version:schema,preview_id:id,run_id:args.run_id??null,
      source_binding_sha256:source_binding_sha256??null,authority:'CONCEPT_ONLY',production_release:'NONE',
      created_at:new Date().toISOString(),files:result.files})
    await fs.writeFile(path.join(pending,'receipt.json'),receipt,{flag:'wx'})
    const checked=await inspect(pending,id,sha(receipt),store,contract)
    if(signal?.aborted)throw Error('CAD candidate cancelled')
    await fs.rename(pending,folder)
    return {...checked,files:Object.fromEntries(artifacts.map(name=>[name,path.join(folder,name)])),
      receipt_file:path.join(folder,'receipt.json')}
  }finally{
    await fs.rm(pending,{recursive:true,force:true})
  }
}

async function defaultPage(read,assets,layout){
  const model=await read('model.glb'),geometry=JSON.parse(await read('geometry.json'))
  const svg=await read('exploded.svg')
  const {engineering}=JSON.parse(await read('report.json'))
  return structurePage({assets,engineering,model:model.toString('base64'),geometry,
    fallback:svg.toString('base64'),layout})
}
